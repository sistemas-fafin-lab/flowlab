// api/_lib/guias/bancoAdmissao.ts
// Leitura das admissões no banco do sistema de Admissão (Supabase/Postgres de outro projeto),
// SOMENTE LEITURA, pela view de contrato flowlab.guias_admitidas
// (openspec/changes/situacao-de-guias/admissao-contrato.sql) com o role flowlab_leitura.
//
// Conexão pelo transaction pooler (Supavisor, porta 6543): um Client por leitura, fechado em
// seguida; nada de consulta nomeada (prepared statement nomeado quebra no modo transaction).
// A transação é aberta como READ ONLY por garantia, além do default_transaction_read_only do
// role. Env: ADMISSAO_DB_URL.
//
// Leitura incremental por `salva_em` (marca d'água), com sobreposição de 10 min: a mesma
// requisição pode voltar e a gravação é idempotente. A view só traz o que a Admissão confirmou
// como enviado ao Faturamento (`requisicao.enviada_faturamento`, booleano, sem data): como a
// confirmação pode vir depois do `salva_em`, cada leitura relê também os últimos 3 dias.

import pg from 'pg';
import type { AdmissaoLida } from './registrarAdmissoes.js';

const CONEXAO_MS = 8_000;
const CONSULTA_MS = 15_000;
export const SOBREPOSICAO_MS = 10 * 60 * 1000;
/** Confirmação de envio feita até 3 dias depois do cadastro ainda é lida. */
export const JANELA_CONFIRMACAO_MS = 3 * 24 * 60 * 60 * 1000;
export const MAX_LINHAS = 5_000;

/**
 * Leitura do banco da Admissão ligada? Desligada em 14/12/2026: a fila voltou a vir só do apLIS
 * (backupAplis.ts). O código fica para voltar ao padrão da Admissão: basta trocar para true.
 */
export const ADMISSAO_ATIVA = false;

export function bancoAdmissaoConfigurado(): boolean {
  return ADMISSAO_ATIVA && Boolean((process.env.ADMISSAO_DB_URL ?? '').trim());
}

/** Nome do banco na URL de conexão, ou '' quando ela termina em "/" ou sem caminho. */
export function nomeDoBanco(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

/**
 * URL do pooler copiada sem o banco no fim ("…:6543/"): o pg usaria o nome do usuário
 * ("flowlab_leitura.<ref>") como banco. No Supabase o banco é sempre "postgres".
 */
export function comBancoPadrao(url: string): string {
  if (nomeDoBanco(url)) return url;
  try {
    const u = new URL(url);
    u.pathname = '/postgres';
    return u.toString();
  } catch {
    return url;
  }
}

export interface AdmissaoDoBanco extends AdmissaoLida {
  /** Marca d'água (salva_em), ISO. */
  salvaEm: string;
}

const SQL = `
  SELECT cod_requisicao, admitida_em, salva_em, admitida_por_nome, admitida_por_login_aplis,
         paciente_nome, id_fonte_pagadora, fonte_pagadora, id_convenio, convenio_nome, id_local_origem
    FROM flowlab.guias_admitidas
   WHERE salva_em > $1 AND salva_em <= $2
   ORDER BY salva_em
   LIMIT ${MAX_LINHAS}`;

function iso(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function inteiro(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function texto(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** Uma linha da view → admissão. Linha sem nº de requisição ou sem salva_em volta null. */
export function mapearLinhaAdmissao(linha: Record<string, unknown>): AdmissaoDoBanco | null {
  const cod = texto(linha.cod_requisicao);
  const salvaEm = iso(linha.salva_em);
  if (!cod || !salvaEm) return null;
  return {
    codRequisicao: cod,
    idRequisicaoAplis: null,
    pacienteNome: texto(linha.paciente_nome),
    idFontePagadora: inteiro(linha.id_fonte_pagadora),
    fontePagadoraNome: texto(linha.fonte_pagadora),
    idConvenio: inteiro(linha.id_convenio),
    convenioNome: texto(linha.convenio_nome),
    admitidaEm: iso(linha.admitida_em) ?? salvaEm,
    admitidaPorLogin: texto(linha.admitida_por_login_aplis),
    admitidaPorNome: texto(linha.admitida_por_nome),
    clinicaId: inteiro(linha.id_local_origem) || null,
    salvaEm,
  };
}

/** Início da leitura: a marca d'água menos a sobreposição, e no máximo 3 dias atrás (confirmações tardias). */
export function inicioDaLeitura(marcaDagua: string | null, padrao: Date, agora: Date = new Date()): Date {
  if (!marcaDagua) return padrao;
  const t = Date.parse(marcaDagua);
  if (Number.isNaN(t)) return padrao;
  return new Date(Math.min(t - SOBREPOSICAO_MS, agora.getTime() - JANELA_CONFIRMACAO_MS));
}

export interface LeituraAdmissao {
  admissoes: AdmissaoDoBanco[];
  /** Maior salva_em lido; null se nada veio. */
  novaMarca: string | null;
  /** Veio o máximo de linhas: há mais para ler na próxima. */
  truncado: boolean;
}

/** Uma consulta só de leitura no banco da Admissão; conexão aberta e fechada aqui. */
async function consultar(sql: string, params: unknown[]): Promise<pg.QueryResult> {
  const url = (process.env.ADMISSAO_DB_URL ?? '').trim();
  if (!url) throw new Error('ADMISSAO_DB_URL não configurada no servidor.');
  const cliente = new pg.Client({
    connectionString: comBancoPadrao(url),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: CONEXAO_MS,
    statement_timeout: CONSULTA_MS,
    query_timeout: CONSULTA_MS,
    application_name: 'flowlab-situacao-guias',
  });
  await cliente.connect();
  try {
    await cliente.query('BEGIN READ ONLY');
    const r = await cliente.query(sql, params);
    await cliente.query('COMMIT');
    return r;
  } finally {
    await cliente.end().catch(() => undefined);
  }
}

/** Admissões com salva_em em (desde, ate]. Lança em falha de conexão ou consulta. */
export async function lerAdmissoes(desde: Date, ate: Date = new Date()): Promise<LeituraAdmissao> {
  const r = await consultar(SQL, [desde.toISOString(), ate.toISOString()]);
  const admissoes = r.rows.map(mapearLinhaAdmissao).filter((a): a is AdmissaoDoBanco => a !== null);
  const novaMarca = admissoes.reduce<string | null>((mx, a) => (!mx || a.salvaEm > mx ? a.salvaEm : mx), null);
  return { admissoes, novaMarca, truncado: r.rows.length >= MAX_LINHAS };
}

/** Quem já teve entrada no sistema de Admissão (nome e login do apLIS). Lança em falha. */
export async function lerAutoresAdmissao(): Promise<{ nome: string | null; login: string | null }[]> {
  if (!bancoAdmissaoConfigurado()) return [];
  const r = await consultar('SELECT DISTINCT admitida_por_nome, admitida_por_login_aplis FROM flowlab.guias_admitidas', []);
  return r.rows.map((l) => ({ nome: texto(l.admitida_por_nome), login: texto(l.admitida_por_login_aplis) }));
}
