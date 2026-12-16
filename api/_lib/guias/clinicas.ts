// api/_lib/guias/clinicas.ts
// Completa a Clínica (Local de Origem do apLIS) das guias que estão sem nome: o sistema de
// Admissão só traz o id, e as guias anteriores à coluna não têm nada. O nome sai do backup do
// apLIS: pelo id quando a guia já tem (a clínica é cadastro antigo, está no backup mesmo no dia),
// senão pela requisição (quando ela já chegou ao backup, ~1 dia).

import type { SupabaseClient } from '@supabase/supabase-js';
import type mysql from 'mysql2/promise';
import { comConexao } from '../faturamento/bdLab/conexao.js';

const LOTE = 500;

interface GuiaSemClinica {
  id: string;
  cod_requisicao: string;
  clinica_id: number | null;
}

export interface Clinica {
  id: number;
  nome: string;
}

export interface FonteClinicas {
  /** Nome de cada clínica pelo id. */
  porId(ids: number[]): Promise<Map<number, string>>;
  /** Clínica de cada requisição (cod de 13 dígitos). */
  porRequisicao(cods: string[]): Promise<Map<string, Clinica>>;
}

/** Decide a clínica de cada guia sem nome; as que o apLIS não conhece ficam de fora. */
export function resolverClinicas(
  guias: GuiaSemClinica[],
  nomes: Map<number, string>,
  porReq: Map<string, Clinica>,
): Map<string, Clinica> {
  const r = new Map<string, Clinica>();
  for (const g of guias) {
    const c = g.clinica_id && nomes.has(g.clinica_id) ? { id: g.clinica_id, nome: nomes.get(g.clinica_id)! } : porReq.get(g.cod_requisicao);
    if (c) r.set(g.id, c);
  }
  return r;
}

export const fonteBackup: FonteClinicas = {
  async porId(ids) {
    if (!ids.length) return new Map();
    const r = await comConexao('guias/clinicasPorId', async (conn) => {
      const [linhas] = await conn.query<mysql.RowDataPacket[]>('SELECT IdInstituicao, NomFantasia FROM fatinstituicao WHERE IdInstituicao IN (?)', [ids]);
      return linhas;
    });
    if ('erro' in r) throw new Error(r.erro.mensagem);
    return new Map(r.filter((l) => l.NomFantasia).map((l) => [Number(l.IdInstituicao), String(l.NomFantasia).trim()]));
  },
  async porRequisicao(cods) {
    if (!cods.length) return new Map();
    const r = await comConexao('guias/clinicasPorRequisicao', async (conn) => {
      const [linhas] = await conn.query<mysql.RowDataPacket[]>(
        `SELECT r.CodRequisicao, r.IdLocalOrigem, lo.NomFantasia
           FROM requisicao r JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
          WHERE r.CodRequisicao IN (?) AND r.IdLocalOrigem > 0`,
        [cods],
      );
      return linhas;
    });
    if ('erro' in r) throw new Error(r.erro.mensagem);
    return new Map(r.filter((l) => l.NomFantasia).map((l) => [String(l.CodRequisicao), { id: Number(l.IdLocalOrigem), nome: String(l.NomFantasia).trim() }]));
  },
};

/** Preenche até LOTE guias sem clínica; devolve quantas foram preenchidas. */
// shortcut: guia cujo apLIS não tem Local de Origem é relida a cada sincronização; marcar "sem clínica" se passarem de LOTE.
export async function completarClinicas(cliente: SupabaseClient, fonte: FonteClinicas = fonteBackup): Promise<number> {
  const { data, error } = await cliente
    .from('guias')
    .select('id, cod_requisicao, clinica_id')
    .is('clinica_nome', null)
    .order('data_referencia', { ascending: false })
    .limit(LOTE);
  if (error) throw new Error(`guias sem clínica: ${error.message}`);
  const guias = (data ?? []) as GuiaSemClinica[];
  if (!guias.length) return 0;

  const ids = [...new Set(guias.map((g) => g.clinica_id).filter((x): x is number => Boolean(x)))];
  const nomes = await fonte.porId(ids);
  const semId = guias.filter((g) => !g.clinica_id || !nomes.has(g.clinica_id)).map((g) => g.cod_requisicao);
  const resolvidas = resolverClinicas(guias, nomes, await fonte.porRequisicao(semId));

  // Uma atualização por clínica, só onde o nome ainda está vazio.
  const porClinica = new Map<number, { nome: string; ids: string[] }>();
  for (const [id, c] of resolvidas) {
    const grupo = porClinica.get(c.id) ?? { nome: c.nome, ids: [] };
    grupo.ids.push(id);
    porClinica.set(c.id, grupo);
  }
  let total = 0;
  for (const [clinicaId, { nome, ids: guiaIds }] of porClinica) {
    const { error: e } = await cliente.from('guias').update({ clinica_id: clinicaId, clinica_nome: nome }).in('id', guiaIds).is('clinica_nome', null);
    if (e) throw new Error(`guias clínica: ${e.message}`);
    total += guiaIds.length;
  }
  return total;
}
