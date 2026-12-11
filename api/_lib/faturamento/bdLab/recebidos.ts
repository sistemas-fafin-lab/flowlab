// api/_lib/faturamento/bdLab/recebidos.ts
// Consultas dos widgets do Dashboard do Contas a Receber: recebido no mês e
// total das requisições do período.

import mysql from 'mysql2/promise';
import {
  comConexao,
  daCache,
  dadoAte,
  doCache,
  inteiroOuNulo,
  numero,
  texto,
  type EntradaCache,
} from './conexao.js';
import { SQL_EVENTO_COBRAVEL } from './sql.js';

// ============================================================================
// RECEBIDOS NO MÊS — widget "Recebido no mês" do Dashboard de Contas a Receber
// ============================================================================
// Fonte: `fatrequisicaostatus.DtaRecebido`/`VlrRecebido` — as colunas "Data Rec.
// / Valor Rec." da tela de recebimento do apLIS, por requisição. É o recebimento
// MAIS NOVO de cada requisição: `DtaRecebido` é a data da última baixa e
// `VlrRecebido` o total recebido até ela (conferido 30/09 no lote 6053: bate
// linha a linha com a tela, inclusive a guia glosada que recebeu 383,93 de
// 818,77). `fathistorico` NÃO serve para isso: é log de evento e repete o valor
// acumulado a cada mudança de status.
//
// Consequência de usar o mais novo: uma requisição paga em duas vezes (ex.:
// recurso de glosa pago depois) entra inteira no mês da última baixa — é a
// regra pedida pelo setor, igual ao que a tela do apLIS mostra.
//
// Fonte pagadora pela REQUISIÇÃO (`requisicao.IdFontePagadora`), não pelo lote:
// assim particular/sem lote também aparece, e o cliente decide pela whitelist.
// Nas requisições com lote, as duas batem (3 divergências em 2026 inteiro).
// Agregado por (fonte, lote, competência) — sem nome de paciente, nada de PII
// sai daqui.
//
// Competência (pedido do financeiro, 29/10/2026): o recebido continua no mês em
// que o dinheiro entrou, mas cada linha diz a que mês ela se refere — um lote de
// setembro pago em outubro conta em outubro, marcado como "referente a 09". É o
// mês de criação do lote; requisição sem lote usa o mês da solicitação.

export interface RecebidoLoteMes {
  /** `fatinstituicao.IdInstituicao` — casa com `operadoras.aplis_id`. */
  fontePagadoraId: number | null;
  fontePagadoraNome: string | null;
  /** `fatlote.IdLote`; null para requisições sem lote (particular etc.). */
  idLote: number | null;
  qtdRequisicoes: number;
  valorRecebido: number;
  /** YYYY-MM-DD da baixa mais recente entre as requisições do grupo. */
  ultimoRecebimento: string | null;
  /** YYYY-MM a que o recebimento se refere: criação do lote, ou solicitação da
   *  requisição quando ela não tem lote. */
  competencia: string | null;
}

export interface ListarRecebidosMesParams {
  /** YYYY-MM-DD, primeiro e último dia do recorte sobre `DtaRecebido`. */
  desde: string;
  ate: string;
  ignorarCache?: boolean;
}

export type ListarRecebidosMesResultado =
  | { lotes: RecebidoLoteMes[] }
  | { erro: { status: number; mensagem: string } };

const cacheRecebidosMes = new Map<string, EntradaCache<ListarRecebidosMesResultado>>();

export async function listarRecebidosMes(params: ListarRecebidosMesParams): Promise<ListarRecebidosMesResultado> {
  const chave = `recebidosMes|${params.desde}|${params.ate}`;
  const cacheHit = params.ignorarCache ? null : daCache(cacheRecebidosMes, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarRecebidosMes', async (conn) => {
    // Medido 30/09 (setembro/2026, ~2.300 requisições): ~1,7 s pelo túnel.
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdFontePagadora, fp.NomFantasia,
              NULLIF(r.Lote, 0) AS IdLote,
              DATE_FORMAT(COALESCE(l.DtaCriacao, r.DtaSolicitacao), '%Y-%m') AS Competencia,
              COUNT(*) AS QtdRequisicoes,
              SUM(s.VlrRecebido) AS ValorRecebido,
              DATE_FORMAT(MAX(s.DtaRecebido), '%Y-%m-%d') AS UltimoRecebimento
         FROM fatrequisicaostatus s
         JOIN requisicao r ON r.IdRequisicao = s.IdRequisicao
         LEFT JOIN fatlote l ON l.IdLote = NULLIF(r.Lote, 0)
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
        WHERE s.DtaRecebido >= ?
          AND s.DtaRecebido < DATE_ADD(?, INTERVAL 1 DAY)
          AND s.VlrRecebido > 0
        GROUP BY r.IdFontePagadora, fp.NomFantasia, NULLIF(r.Lote, 0), Competencia
        ORDER BY ValorRecebido DESC`,
      [`${params.desde} 00:00:00`, `${params.ate} 00:00:00`],
    );

    return {
      lotes: linhas.map((linha) => ({
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        fontePagadoraNome: texto(linha.NomFantasia),
        idLote: inteiroOuNulo(linha.IdLote),
        qtdRequisicoes: numero(linha.QtdRequisicoes),
        valorRecebido: numero(linha.ValorRecebido),
        ultimoRecebimento: texto(linha.UltimoRecebimento),
        competencia: texto(linha.Competencia),
      })),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheRecebidosMes, chave, resultado);
    return resultado;
  });
}

// ============================================================================
// Card "Total das requisições" do Dashboard do Contas a Receber
// ============================================================================

export interface TotalRequisicoesPeriodo {
  /** SUM(ValorLiquido) de todas as requisições do período, com ou sem lote e NF. */
  valor: number;
  /** Parte do `valor` que já está em lote de faturamento (`requisicao.Lote` preenchido). */
  valorEmLote: number;
  qtdRequisicoes: number;
  dadoAte: string | null;
}

export type TotalRequisicoesResultado = TotalRequisicoesPeriodo | { erro: { status: number; mensagem: string } };

/**
 * Valor de todas as requisições solicitadas no período (`DtaSolicitacao`), pela soma de
 * `ValorLiquido` dos procedimentos — a base de valor do sistema do financeiro, e não o
 * `valor_total` do título. Entram requisições com e sem lote, com e sem NF, de qualquer
 * fonte pagadora, fora dos `EVENTOS_NAO_COBRAVEIS` (mesma regra dos Elegíveis, sem o
 * recorte das fontes da meta). `fontes` nulo = todas; lista vazia = nenhuma (`1 = 0`).
 */
export async function totalRequisicoesDoPeriodo(params: {
  desde: string;
  ate: string;
  fontes: number[] | null;
}): Promise<TotalRequisicoesResultado> {
  const filtroFontes = params.fontes === null
    ? '1 = 1'
    : params.fontes.length === 0
      ? '1 = 0'
      : `r.IdFontePagadora IN (${params.fontes.map(() => '?').join(', ')})`;

  return comConexao('totalRequisicoesDoPeriodo', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COALESCE(SUM(p.ValorLiquido), 0) AS Valor,
              COALESCE(SUM(CASE WHEN r.Lote IS NOT NULL THEN p.ValorLiquido ELSE 0 END), 0) AS ValorEmLote,
              COUNT(DISTINCT r.IdRequisicao) AS Qtd
         FROM fatrequisicaoprocedimento p
         JOIN requisicao r ON r.IdRequisicao = p.IdRequisicao
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND ${filtroFontes}
          AND ${SQL_EVENTO_COBRAVEL}`,
      [`${params.desde} 00:00:00`, `${params.ate} 00:00:00`, ...(params.fontes ?? [])],
    );
    const linha = linhas[0] ?? {};
    return {
      valor: numero(linha.Valor),
      valorEmLote: numero(linha.ValorEmLote),
      qtdRequisicoes: numero(linha.Qtd),
      dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao'),
    };
  });
}
