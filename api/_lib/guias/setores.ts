// api/_lib/guias/setores.ts
// Setores de quem mexe nas guias:
//   - resolverSetores: guia vinda do backup do apLIS é do setor de quem admitiu (autusuariosetor:
//     2 = Admissão, 24 = Atendimento; com os dois ou nenhum, o cargo no FlowLab desempata);
//   - setorDoEnvio: o envio bipado na Situação das guias é da Admissão se quem bipa usa o sistema
//     de Admissão (aparece como autor de entradas nele), senão do Atendimento;
//   - compararSetores: lista da Configuração com o setor no apLIS e o cargo no FlowLab (pelo
//     login_aplis vinculado ou pelo nome), para conferir o cadastro.

import type { SupabaseClient } from '@supabase/supabase-js';
import type mysql from 'mysql2/promise';
import { semAcento, setorDoCargo, setorDoUsuario, type SetorGuia } from '../../../src/modules/guias/utils/dominio.js';
import { comConexao } from '../faturamento/bdLab.js';
import { bancoAdmissaoConfigurado, lerAutoresAdmissao } from './bancoAdmissao.js';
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

export interface UsuariosFlow {
  porLogin: Map<string, UsuarioFlow>;
  /** Pelo nome sem acento e caixa; null = nome repetido no FlowLab (não dá para escolher). */
  porNome: Map<string, UsuarioFlow | null>;
}

const normNome = (nome: string | null | undefined) => semAcento(nome).replace(/\s+/g, ' ').trim();

/** Usuários do FlowLab ativos, pelo login do apLIS vinculado e pelo nome. */
export async function lerUsuariosFlow(cliente: SupabaseClient): Promise<UsuariosFlow> {
  const { data, error } = await cliente.from('user_profiles').select('name, login_aplis, custom_roles(name)').is('deleted_at', null);
  if (error) throw new Error(`user_profiles: ${error.message}`);
  const porLogin = new Map<string, UsuarioFlow>();
  const porNome = new Map<string, UsuarioFlow | null>();
  for (const p of (data ?? []) as { name: string | null; login_aplis: string | null; custom_roles: { name?: string } | null }[]) {
    const u = { login: p.login_aplis ? norm(p.login_aplis) : '', nome: (p.name ?? '').trim(), cargo: p.custom_roles?.name ?? null };
    if (u.login) porLogin.set(u.login, u);
    const chave = normNome(u.nome);
    if (chave) porNome.set(chave, porNome.has(chave) ? null : u);
  }
  return { porLogin, porNome };
}

/** O perfil do FlowLab de quem tem este login no apLIS: pelo login vinculado, senão pelo nome. */
export function usuarioFlowDe(flow: UsuariosFlow, login: string, nomeAplis: string | null | undefined): UsuarioFlow | null {
  return flow.porLogin.get(login) ?? flow.porNome.get(normNome(nomeAplis)) ?? null;
}

const VALIDADE_MS = 60 * 60 * 1000;
const cacheSetores = new Map<string, { setor: SetorGuia | null; ate: number }>();

/** Setor de cada login do apLIS (sem caixa); fica 1 h em memória. Backup fora do ar: só o cargo do FlowLab, sem cache. */
export async function resolverSetores(
  logins: string[],
  cliente: SupabaseClient = getSupabaseAdminClient(),
  agora = Date.now(),
): Promise<Map<string, SetorGuia | null>> {
  const saida = new Map<string, SetorGuia | null>();
  const faltam = [...new Set(logins.map(norm).filter(Boolean))].filter((l) => {
    const c = cacheSetores.get(l);
    if (c && c.ate > agora) saida.set(l, c.setor);
    return !(c && c.ate > agora);
  });
  if (!faltam.length) return saida;
  const [aplis, flow] = await Promise.all([lerUsuariosAplis(faltam), lerUsuariosFlow(cliente)]);
  for (const l of faltam) {
    const a = aplis?.get(l);
    const setor = setorDoUsuario(a?.setores.map((s) => s.id) ?? [], usuarioFlowDe(flow, l, a?.nome)?.cargo);
    saida.set(l, setor);
    if (aplis) cacheSetores.set(l, { setor, ate: agora + VALIDADE_MS });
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
  const logins = [...new Set([...((data ?? []) as { admitida_por_login: string }[]).map((g) => norm(g.admitida_por_login)), ...flow.porLogin.keys()])];
  const aplis = await lerUsuariosAplis(logins);
  const usuarios = logins
    .map((login): ComparacaoSetor => {
      const a = aplis?.get(login);
      const f = usuarioFlowDe(flow, login, a?.nome);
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

// ─── Setor de quem bipa o envio na Situação das guias ────────────────────────────────────────
// Quem usa o sistema de Admissão é do setor de Admissão: se quem envia aparece como autor de
// entradas no sistema de Admissão (pelo login do apLIS ou pelo nome), o envio é da Admissão;
// senão, do Atendimento.

export interface AutorAdmissao {
  nome: string | null;
  login: string | null;
}

/** A pessoa (login do apLIS vinculado e nome no FlowLab) está entre os autores do sistema de Admissão? */
export function ehAutorDaAdmissao(pessoa: { nome: string | null; login: string | null }, autores: AutorAdmissao[]): boolean {
  const login = pessoa.login ? norm(pessoa.login) : '';
  const nome = normNome(pessoa.nome);
  return autores.some((a) => (login && a.login && norm(a.login) === login) || (nome && normNome(a.nome) === nome));
}

let autoresCache: { autores: AutorAdmissao[]; ate: number } | null = null;

/**
 * Autores do sistema de Admissão: o banco da Admissão (todas as entradas) somado ao que já está
 * na fila com origem admissao (vale também com o banco fora do ar). Fica 1 h em memória.
 */
async function autoresAdmissao(cliente: SupabaseClient, lerDoBanco: () => Promise<AutorAdmissao[]>, agora: number): Promise<AutorAdmissao[]> {
  if (autoresCache && autoresCache.ate > agora) return autoresCache.autores;
  const { data, error } = await cliente.from('guias').select('admitida_por_nome, admitida_por_login').eq('origem', 'admissao').limit(10000);
  if (error) throw new Error(`guias: ${error.message}`);
  const daFila = ((data ?? []) as { admitida_por_nome: string | null; admitida_por_login: string | null }[]).map((g) => ({ nome: g.admitida_por_nome, login: g.admitida_por_login }));
  let doBanco: AutorAdmissao[] = [];
  try {
    doBanco = await lerDoBanco();
  } catch (e) {
    console.error('[guias/autoresAdmissao]', e instanceof Error ? e.message : e);
    return [...daFila]; // sem cache: a próxima tenta o banco de novo
  }
  autoresCache = { autores: [...doBanco, ...daFila], ate: agora + VALIDADE_MS };
  return autoresCache.autores;
}

/** Setor do envio bipado por este usuário do FlowLab. */
export async function setorDoEnvio(
  usuarioId: string,
  cliente: SupabaseClient = getSupabaseAdminClient(),
  lerDoBanco: () => Promise<AutorAdmissao[]> = lerAutoresAdmissao,
  agora = Date.now(),
): Promise<SetorGuia> {
  const { data, error } = await cliente.from('user_profiles').select('name, login_aplis').eq('id', usuarioId).single();
  if (error) throw new Error(`user_profiles: ${error.message}`);
  const p = data as { name: string | null; login_aplis: string | null };
  // Banco da Admissão desligado: vale o setor no apLIS de quem bipa (sem login vinculado, Atendimento).
  if (!bancoAdmissaoConfigurado()) {
    const login = p.login_aplis ? norm(p.login_aplis) : '';
    return login && (await resolverSetores([login], cliente)).get(login) === 'admissao' ? 'admissao' : 'atendimento';
  }
  const autores = await autoresAdmissao(cliente, lerDoBanco, agora);
  return ehAutorDaAdmissao({ nome: p.name, login: p.login_aplis }, autores) ? 'admissao' : 'atendimento';
}
