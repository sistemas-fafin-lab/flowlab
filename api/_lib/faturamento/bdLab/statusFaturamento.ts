// api/_lib/faturamento/bdLab/statusFaturamento.ts
// "Status Faturamento" do apLIS (`eventofatur`, por requisição): os rótulos, as
// opções do filtro da tela e o resumo por lote. Usado pelas abas Faturas e Pendências.

import mysql from 'mysql2/promise';
import { comConexao, inteiroOuNulo, numero, texto, TTL_PADRAO } from './conexao.js';

/** Um dos valores de `requisicao.CodEventoFatur` ("Status Faturamento" do apLIS,
 *  campo `autStatusFat` na tela de lá) presentes nas requisições do lote, com
 *  quantas requisições têm esse valor — ver `statusFaturamento` em `LotePendencia`
 *  (bdLab/pendencias.ts). */
export interface StatusFaturamentoResumo {
  codigo: number;
  label: string;
  qtd: number;
}

// Rótulos de `eventofatur` — "Status Faturamento" do apLIS (`autStatusFat`),
// POR REQUISIÇÃO. Não confundir com STLOT_LABELS (bdLab/sql.ts), que é `fatlote.Status`
// (por lote). Tabela pequena (~44 linhas, ativas + inativas — só as ativas
// aparecem no <select> da tela de lá, mas um evento antigo pode ter sido
// gravado antes de virar inativo, então não filtra Inativo aqui); cacheada com
// o mesmo TTL do resto do módulo em vez de hardcoded feito STLOT_LABELS, porque
// é config editável pelo cliente no apLIS, não um enum fixo do sistema.
/** Um valor de `eventofatur` — opção do filtro "Status Faturamento". */
export interface EventoFaturamento {
  codigo: number;
  label: string;
  /** `eventofatur.Inativo`: o apLIS esconde do <select>, mas requisições antigas
   *  podem continuar com ele gravado. */
  inativo: boolean;
}

let cacheEventosFatur: { lista: EventoFaturamento[]; ts: number } | null = null;

async function listaEventosFaturamento(
  conn: mysql.Connection,
  ignorarCache: boolean,
): Promise<EventoFaturamento[]> {
  if (!ignorarCache && cacheEventosFatur && Date.now() - cacheEventosFatur.ts <= TTL_PADRAO) {
    return cacheEventosFatur.lista;
  }
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    'SELECT CodEvento, DesEvento, Inativo FROM eventofatur ORDER BY DesEvento',
    [],
  );
  const lista: EventoFaturamento[] = [];
  for (const linha of linhas) {
    const codigo = inteiroOuNulo(linha.CodEvento);
    const label = texto(linha.DesEvento);
    if (codigo !== null && label) lista.push({ codigo, label, inativo: numero(linha.Inativo) === 1 });
  }
  cacheEventosFatur = { lista, ts: Date.now() };
  return lista;
}

export async function eventosFaturamento(
  conn: mysql.Connection,
  ignorarCache: boolean,
): Promise<Map<number, string>> {
  const lista = await listaEventosFaturamento(conn, ignorarCache);
  return new Map(lista.map((e) => [e.codigo, e.label]));
}

/** Todos os valores de `eventofatur` (ativos e inativos), em ordem alfabética —
 *  opções do filtro "Status Faturamento" das abas Faturas e Pendências. */
export async function listarEventosFaturamento(
  ignorarCache = false,
): Promise<{ eventos: EventoFaturamento[] } | { erro: { status: number; mensagem: string } }> {
  return comConexao('listarEventosFaturamento', async (conn) => ({
    eventos: await listaEventosFaturamento(conn, ignorarCache),
  }));
}

/** Decodifica o `GROUP_CONCAT('codigo:qtd')` de `StatusFaturamentoResumoBruto` em
 *  `StatusFaturamentoResumo[]`, mais frequente primeiro (o SQL já ordena por
 *  Qtd DESC, então só precisa preservar a ordem de chegada). */
export function statusFaturamentoResumo(
  bruto: unknown,
  rotulos: Map<number, string>,
): StatusFaturamentoResumo[] {
  const bruta = String(bruto ?? '').trim();
  if (!bruta) return [];
  return bruta.split(',').map((par) => {
    const [codigoBruto, qtdBruto] = par.split(':');
    const codigo = Number(codigoBruto);
    return {
      codigo,
      label: codigo === 0 ? 'Sem status faturamento' : (rotulos.get(codigo) ?? `Status ${codigo}`),
      qtd: Number(qtdBruto) || 0,
    };
  });
}
