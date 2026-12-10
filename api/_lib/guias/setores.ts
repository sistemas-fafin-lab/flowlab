// api/_lib/guias/setores.ts
// Setor de quem admitiu a requisição (Admissão ou Atendimento): os setores do usuário no apLIS
// (backup MySQL, autusuariosetor: 2 = Admissão, 24 = Atendimento) comparados com o cargo do
// FlowLab (user_profiles.login_aplis → custom_roles.name). A regra está em
// src/modules/guias/utils/dominio.ts (setorDoUsuario). O backup atrasa ~1 dia: usuário criado
// hoje no apLIS só tem setor amanhã (até lá vale o cargo do FlowLab).

import type { SupabaseClient } from '@supabase/supabase-js';
import type mysql from 'mysql2/promise';
import { setorDoCargo, setorDoUsuario, type SetorGuia } from '../../../src/modules/guias/utils/dominio.js';
import { comConexao } from '../faturamento/bdLab.js';
import { getSupabaseAdminClient } from '../supabase.js';

export interface UsuarioAplis {
  login: string;
  nome: string;
  setores: { id: number; nome: string }[];
}

export interface UsuarioFlow {
  login: string;
  nome: string;
  cargo: string | null;
}

const norm = (login: string) => login.trim().toLowerCase();

/** Usuários do apLIS pelos logins (sem caixa). null = backup indisponível. */
export async function lerUsuariosAplis(logins: string[]): Promise<Map<string, UsuarioAplis> | null> {
  const lista = [...new Set(logins.map(norm).filter(Boolean))];
  const saida = new Map<string, UsuarioAplis>();
  if (!lista.length) return saida;
  const r = await comConexao('guias/lerUsuariosAplis', async (conn) => {
    const [linhas] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT u.LoginUsuario, u.NomUsuario, s.CodSetor, s.NomSetor
         FROM autusuario u
         LEFT JOIN autusuariosetor us ON us.IdUsuario = u.IdUsuario
         LEFT JOIN setor s ON s.CodSetor = us.IdSetor
        WHERE LOWER(u.LoginUsuario) IN (?)`,
      [lista],
    );
    return linhas;
  });
  if ('erro' in r) return null;
  for (const l of r) {
    const login = norm(String(l.LoginUsuario ?? ''));
    const u = saida.get(login) ?? { login, nome: String(l.NomUsuario ?? '').trim(), setores: [] };
    if (l.CodSetor !== null && l.CodSetor !== undefined) u.setores.push({ id: Number(l.CodSetor), nome: String(l.NomSetor ?? '').trim() });
    saida.set(login, u);
  }
  return saida;
}

/** Usuários do FlowLab com login do apLIS vinculado, pelo login (minúsculo). */
export async function lerUsuariosFlow(cliente: SupabaseClient): Promise<Map<string, UsuarioFlow>> {
  const { data, error } = await cliente
    .from('user_profiles')
    .select('name, login_aplis, custom_roles(name)')
    .not('login_aplis', 'is', null)
    .is('deleted_at', null);
  if (error) throw new Error(`user_profiles: ${error.message}`);
  const saida = new Map<string, UsuarioFlow>();
  for (const p of (data ?? []) as { name: string | null; login_aplis: string; custom_roles: { name?: string } | null }[]) {
    const login = norm(p.login_aplis);
    saida.set(login, { login, nome: (p.name ?? '').trim(), cargo: p.custom_roles?.name ?? null });
  }
  return saida;
}

const VALIDADE_MS = 60 * 60 * 1000;
const cache = new Map<string, { setor: SetorGuia | null; ate: number }>();

/**
 * Setor de cada login. Fica em memória 1 h por instância; com o backup fora do ar vale só o
 * cargo do FlowLab e nada é guardado (a próxima leitura tenta de novo).
 */
export async function resolverSetores(
  logins: string[],
  cliente: SupabaseClient = getSupabaseAdminClient(),
  agora = Date.now(),
): Promise<Map<string, SetorGuia | null>> {
  const lista = [...new Set(logins.map(norm).filter(Boolean))];
  const saida = new Map<string, SetorGuia | null>();
  const faltam = lista.filter((l) => {
    const c = cache.get(l);
    if (c && c.ate > agora) saida.set(l, c.setor);
    return !(c && c.ate > agora);
  });
  if (!faltam.length) return saida;
  const [aplis, flow] = await Promise.all([lerUsuariosAplis(faltam), lerUsuariosFlow(cliente)]);
  for (const l of faltam) {
    const setor = setorDoUsuario(aplis?.get(l)?.setores.map((s) => s.id) ?? [], flow.get(l)?.cargo);
    saida.set(l, setor);
    if (aplis) cache.set(l, { setor, ate: agora + VALIDADE_MS });
  }
  return saida;
}

export interface ComparacaoSetor {
  login: string;
  nomeAplis: string | null;
  setoresAplis: string[];
  nomeFlow: string | null;
  cargoFlow: string | null;
  /** Setor pelo apLIS sozinho (null com nenhum ou com os dois). */
  setorAplis: SetorGuia | null;
  /** Setor pelo cargo do FlowLab sozinho. */
  setorFlow: SetorGuia | null;
  /** O que vale para as guias. */
  setor: SetorGuia | null;
  diverge: boolean;
}

/**
 * Lista "Setores dos usuários" da Configuração: quem admitiu guias nos últimos 30 dias e quem tem
 * login do apLIS no FlowLab, com o setor de cada lado e o que vale.
 */
export async function compararSetores(cliente: SupabaseClient = getSupabaseAdminClient()): Promise<{ usuarios: ComparacaoSetor[]; aplisDisponivel: boolean }> {
  const desde = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await cliente.from('guias').select('admitida_por_login').gte('data_referencia', desde).not('admitida_por_login', 'is', null).limit(10000);
  if (error) throw new Error(`guias: ${error.message}`);
  const flow = await lerUsuariosFlow(cliente);
  const logins = [...new Set([...((data ?? []) as { admitida_por_login: string }[]).map((g) => norm(g.admitida_por_login)), ...flow.keys()])];
  const aplis = await lerUsuariosAplis(logins);
  const usuarios = logins
    .map((login): ComparacaoSetor => {
      const a = aplis?.get(login);
      const f = flow.get(login);
      const ids = a?.setores.map((s) => s.id) ?? [];
      const setorAplis = setorDoUsuario(ids, null);
      const setorFlow = setorDoCargo(f?.cargo);
      return {
        login,
        nomeAplis: a?.nome ?? null,
        setoresAplis: a?.setores.map((s) => s.nome) ?? [],
        nomeFlow: f?.nome ?? null,
        cargoFlow: f?.cargo ?? null,
        setorAplis,
        setorFlow,
        setor: setorDoUsuario(ids, f?.cargo),
        diverge: Boolean(setorAplis && setorFlow && setorAplis !== setorFlow),
      };
    })
    .sort((x, y) => Number(y.diverge) - Number(x.diverge) || (x.nomeFlow ?? x.nomeAplis ?? x.login).localeCompare(y.nomeFlow ?? y.nomeAplis ?? y.login, 'pt-BR'));
  return { usuarios, aplisDisponivel: aplis !== null };
}
