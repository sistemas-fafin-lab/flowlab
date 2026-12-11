// api/_lib/faturamento/bdLab/lotesTitulos.ts
// O que os títulos leem dos lotes do apLIS: o recebido de cada lote (conferência
// das baixas), o recebido por data (baixas sugeridas), o líquido e o recebido
// (saldo por operadora), os dados que a sincronização copia e quem fechou o lote.

import mysql from 'mysql2/promise';
import { comConexao, dadoAte, dataIso, inteiroOuNulo, numero, texto } from './conexao.js';
import { BLOCO_RECEBIDOS, STLOT_LABELS } from './sql.js';

/** Recebido no apLIS de um lote — a conferência das baixas dos títulos. */
export interface RecebidoLoteAplis {
  /** `fatlote.Status` (STLOT). */
  status: number;
  statusLabel: string;
  /** SUM(fatrequisicaoprocedimento.ValorRecebido) das requisições do lote. */
  recebido: number;
  /** YYYY-MM-DD do primeiro/último `DtaRecebido` com valor; null sem recebimento. */
  primeiroRecebimento: string | null;
  ultimoRecebimento: string | null;
  /** YYYY-MM-DD de `fatlote.DtaFechamento` (o mais recente: o apLIS sobrescreve
   *  ao refechar); null com o lote aberto. */
  fechamento: string | null;
}

export type RecebidosDosLotesResultado =
  | { porLote: Record<number, RecebidoLoteAplis>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Recebido no apLIS por lote: `SUM(ValorRecebido)` e a faixa de `DtaRecebido`
 * dos procedimentos das requisições do lote (`requisicao.Lote`). É o mesmo dado
 * da tela de Baixa do apLIS (`listarBaixa`, conferido no lote 6329: R$ 2.034,81
 * em 22/09/2026). `fatrps.DataRecebido` não serve: vem vazio na maioria dos lotes.
 *
 * A data ignora procedimento com ValorRecebido 0 (glosa total): o operador usa
 * a data para achar o depósito. Lote que não existe no MySQL fica fora do mapa.
 * Sem cache: o operador quer o estado logo depois de lançar a baixa.
 */
export async function recebidosDosLotes(idsLote: number[]): Promise<RecebidosDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {}, dadoAte: null };

  return comConexao('recebidosDosLotes', async (conn) => {
    const porLote: Record<number, RecebidoLoteAplis> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote, l.Status,
                DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d') AS Fechamento,
                SUM(p.ValorRecebido) AS Recebido,
                DATE_FORMAT(MIN(CASE WHEN p.ValorRecebido > 0 THEN p.DtaRecebido END), '%Y-%m-%d') AS Primeiro,
                DATE_FORMAT(MAX(CASE WHEN p.ValorRecebido > 0 THEN p.DtaRecebido END), '%Y-%m-%d') AS Ultimo
           FROM fatlote l
           LEFT JOIN requisicao r ON r.Lote = l.IdLote
           LEFT JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})
          GROUP BY l.IdLote, l.Status, l.DtaFechamento`,
        bloco,
      );
      for (const linha of linhas) {
        const status = numero(linha.Status);
        porLote[numero(linha.IdLote)] = {
          status,
          statusLabel: STLOT_LABELS[status] ?? `Status ${status}`,
          recebido: numero(linha.Recebido),
          primeiroRecebimento: dataIso(linha.Primeiro),
          ultimoRecebimento: dataIso(linha.Ultimo),
          fechamento: dataIso(linha.Fechamento),
        };
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** Totais de um lote no apLIS para o saldo por operadora. */
export interface SaldoLoteAplis {
  /** SUM(fatrequisicaoprocedimento.ValorLiquido) das requisições do lote. */
  liquido: number;
  /** SUM(fatrequisicaoprocedimento.ValorRecebido) das requisições do lote. */
  recebido: number;
}

export type SaldosAplisDosLotesResultado =
  | { porLote: Record<number, SaldoLoteAplis>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Líquido e recebido no apLIS por lote — o saldo do lote é líquido − recebido.
 * Mesma origem de `recebidosDosLotes` (procedimentos das requisições do lote);
 * lote que não existe no MySQL fica fora do mapa. Sem cache.
 */
export async function saldosAplisDosLotes(idsLote: number[]): Promise<SaldosAplisDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {}, dadoAte: null };

  return comConexao('saldosAplisDosLotes', async (conn) => {
    const porLote: Record<number, SaldoLoteAplis> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote,
                SUM(p.ValorLiquido) AS Liquido,
                SUM(p.ValorRecebido) AS Recebido
           FROM fatlote l
           LEFT JOIN requisicao r ON r.Lote = l.IdLote
           LEFT JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})
          GROUP BY l.IdLote`,
        bloco,
      );
      for (const linha of linhas) {
        porLote[numero(linha.IdLote)] = { liquido: numero(linha.Liquido), recebido: numero(linha.Recebido) };
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** O que a sincronização dos títulos copia de cada lote do apLIS. */
export interface DadosLoteTitulo {
  /** `fatlote.Status` (STLOT). */
  status: number;
  /** YYYY-MM-DD; null com o lote não enviado. */
  dtaEnvio: string | null;
  /** YYYY-MM-DD do fechamento mais recente (o apLIS sobrescreve ao refechar). */
  dtaFechamento: string | null;
  protocolo: string | null;
  nfeNumero: string | null;
  numeroRps: number | null;
  /** Quem fechou o lote (ver `responsaveisFechamento`); null sem o evento. */
  responsavelFechamento: string | null;
}

export type DadosDosLotesResultado =
  | { porLote: Map<number, DadosLoteTitulo>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Dados de hoje de cada lote informado — a sincronização dos títulos com o
 * apLIS (sincronizarTitulosAplis.ts). Lote que não existe no MySQL fica fora do
 * mapa. Blocos de 1.000 lotes, como `recebidosDosLotes`. Sem cache.
 */
export async function dadosDosLotes(idsLote: number[]): Promise<DadosDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: new Map(), dadoAte: null };

  return comConexao('dadosDosLotes', async (conn) => {
    const porLote = new Map<number, DadosLoteTitulo>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote, l.Status,
                DATE_FORMAT(l.DtaEnvio, '%Y-%m-%d') AS DtaEnvio,
                DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d') AS DtaFechamento,
                l.Protocolo, rps.NumeroRPS, rps.NFeNumero
           FROM fatlote l
           LEFT JOIN fatrps rps ON rps.IdRPS = l.IdRPS
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})`,
        bloco,
      );
      const responsaveis = await responsaveisNaConexao(conn, bloco);
      for (const linha of linhas) {
        const idLote = numero(linha.IdLote);
        porLote.set(idLote, {
          status: numero(linha.Status),
          dtaEnvio: dataIso(linha.DtaEnvio),
          dtaFechamento: dataIso(linha.DtaFechamento),
          protocolo: texto(linha.Protocolo),
          nfeNumero: texto(linha.NFeNumero),
          numeroRps: inteiroOuNulo(linha.NumeroRPS),
          responsavelFechamento: responsaveis[idLote] ?? null,
        });
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** Recebido no apLIS de um lote numa data — as baixas sugeridas dos títulos. */
export interface RecebidoLoteNaData {
  /** YYYY-MM-DD (`DATE(DtaRecebido)`). */
  data: string;
  valor: number;
}

export type RecebidosPorDataDosLotesResultado =
  | { porLote: Record<number, RecebidoLoteNaData[]> }
  | { erro: { status: number; mensagem: string } };

/**
 * Recebido no apLIS por lote e por data: `SUM(ValorRecebido)` dos procedimentos
 * das requisições do lote agrupado por `DATE(DtaRecebido)`, só com
 * `ValorRecebido > 0` (glosa total não é depósito). Cada data vira uma baixa
 * sugerida (.scratch/faturamento-baixas-automaticas-aplis/spec.md). Lote sem
 * recebimento fica fora do mapa. Blocos de 1.000 lotes, como `recebidosDosLotes`.
 *
 * O GROUP BY repete o DATE_FORMAT do SELECT: a réplica roda com
 * `only_full_group_by` e recusa `GROUP BY DATE(...)` com o SELECT formatado.
 */
export async function recebidosPorDataDosLotes(idsLote: number[]): Promise<RecebidosPorDataDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {} };

  return comConexao('recebidosPorDataDosLotes', async (conn) => {
    const porLote: Record<number, RecebidoLoteNaData[]> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT r.Lote AS IdLote,
                DATE_FORMAT(p.DtaRecebido, '%Y-%m-%d') AS Data,
                SUM(p.ValorRecebido) AS Valor
           FROM requisicao r
           JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE r.Lote IN (${bloco.map(() => '?').join(', ')})
            AND p.ValorRecebido > 0
            AND p.DtaRecebido IS NOT NULL
          GROUP BY r.Lote, DATE_FORMAT(p.DtaRecebido, '%Y-%m-%d')
          ORDER BY r.Lote, Data`,
        bloco,
      );
      for (const linha of linhas) {
        const data = dataIso(linha.Data);
        if (!data) continue;
        const idLote = numero(linha.IdLote);
        (porLote[idLote] ??= []).push({ data, valor: numero(linha.Valor) });
      }
    }
    return { porLote };
  });
}

export type ResponsaveisFechamentoResultado =
  | { porLote: Record<number, string> }
  | { erro: { status: number; mensagem: string } };

/**
 * Quem fechou cada lote: o usuário do ÚLTIMO evento de mudança para Faturado
 * (fathistorico Tipo 54, StatusLote 3; os eventos do lote têm IdRequisicao
 * NULL). Não é `fatlote.IdLogin` — esse é quem criou o lote, e difere de quem
 * fechou em ~12% dos lotes de 2026.
 *
 * Lote sem esse evento (ainda aberto, ou fechado antes de o apLIS registrar
 * histórico) fica fora do mapa. O índice de fathistorico começa por
 * DtaHistorico, então a consulta filtra pelo de IdRequisicao (~140 mil linhas
 * de eventos de lote): ~2 s pelo túnel, uma vez por criação de título.
 */
export async function responsaveisFechamento(idsLote: number[]): Promise<ResponsaveisFechamentoResultado> {
  const ids = idsLote.map((n) => Math.trunc(n));
  if (ids.length === 0) return { porLote: {} };

  return comConexao('responsaveisFechamento', async (conn) => ({ porLote: await responsaveisNaConexao(conn, ids) }));
}

/** `responsaveisFechamento` numa conexão já aberta (também usado por `dadosDosLotes`). */
async function responsaveisNaConexao(conn: mysql.Connection, ids: number[]): Promise<Record<number, string>> {
  if (ids.length === 0) return {};
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT h.IdLote, u.NomUsuario
       FROM fathistorico h
       JOIN (SELECT IdLote, MAX(IdHistorico) AS IdHistorico
               FROM fathistorico
              WHERE Tipo = 54 AND StatusLote = 3 AND IdRequisicao IS NULL
                AND IdLote IN (${ids.map(() => '?').join(', ')})
              GROUP BY IdLote) ultimo ON ultimo.IdHistorico = h.IdHistorico
       JOIN autusuario u ON u.IdUsuario = h.IdUsuario`,
    ids,
  );

  const porLote: Record<number, string> = {};
  for (const linha of linhas) {
    const nome = texto(linha.NomUsuario);
    if (nome) porLote[numero(linha.IdLote)] = nome;
  }
  return porLote;
}
