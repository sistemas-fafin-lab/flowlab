// api/_lib/faturamento/bdLab/indicadores.ts
// Consulta da página Faturamento → Indicadores.

import mysql from 'mysql2/promise';
import type { LinhaFaturada } from '../indicadoresFaturamento.js';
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
import { STATUS_LOTE_CANCELADO } from './sql.js';

// ============================================================================
// INDICADORES — página Faturamento → Indicadores (.scratch/faturamento-indicadores/)
// ============================================================================
// Só lê e achata: lote × requisição × procedimento dos lotes criados no período,
// sem os cancelados. A regra (janelas, cards, rankings) é de
// faturamento/indicadoresFaturamento.ts.
//
// Conferido em 26/10/2026: lotes criados em set/2026 → 9.832 linhas, R$ 1.380.054,78.

export type LinhasFaturadasResultado =
  | { linhas: LinhaFaturada[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

const cacheLinhasFaturadas = new Map<string, EntradaCache<LinhasFaturadasResultado>>();

const SQL_LINHAS_FATURADAS = `
  SELECT l.IdLote, DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d') AS DtaLote,
         r.IdRequisicao, tp.Codigo, tp.Descricao,
         frp.Quantidade, frp.ValorLiquido,
         l.IdFontePagadora, fp.NomFantasia AS NomFontePagadora,
         r.IdLocalOrigem, lo.NomFantasia AS NomLocalOrigem,
         l.IdLogin, u.NomUsuario
    FROM fatlote l
    JOIN requisicao r ON r.Lote = l.IdLote
    JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora
    LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
    -- autusuario tem Senha, CPF, TokenGPT: daqui só sai o nome.
    LEFT JOIN autusuario u ON u.IdUsuario = l.IdLogin
   WHERE l.DtaCriacao >= ?
     AND l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)
     AND l.Status <> ${STATUS_LOTE_CANCELADO}`;

/** Linhas dos lotes criados entre `desde` e `ate` (YYYY-MM-DD, inclusivos), e
 *  a data/hora do lote mais recente do backup ('YYYY-MM-DD HH:MM'). */
export async function listarLinhasFaturadas(params: {
  desde: string;
  ate: string;
  ignorarCache?: boolean;
}): Promise<LinhasFaturadasResultado> {
  const chave = `linhasFaturadas|${params.desde}|${params.ate}`;
  const cacheHit = params.ignorarCache ? null : daCache(cacheLinhasFaturadas, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarLinhasFaturadas', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_LINHAS_FATURADAS, [
      `${params.desde} 00:00:00`,
      `${params.ate} 00:00:00`,
    ]);
    return {
      linhas: linhas.map((linha) => ({
        idLote: numero(linha.IdLote),
        dataLote: String(linha.DtaLote),
        idRequisicao: numero(linha.IdRequisicao),
        codigo: texto(linha.Codigo),
        descricao: texto(linha.Descricao),
        quantidade: numero(linha.Quantidade),
        valorLiquido: numero(linha.ValorLiquido),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        fontePagadoraNome: texto(linha.NomFontePagadora),
        localOrigemId: inteiroOuNulo(linha.IdLocalOrigem),
        localOrigemNome: texto(linha.NomLocalOrigem),
        faturistaId: inteiroOuNulo(linha.IdLogin),
        faturistaNome: texto(linha.NomUsuario),
      })),
      dadoAte: await dadoAte(conn, 'fatlote', 'DtaCriacao', true),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheLinhasFaturadas, chave, resultado);
    return resultado;
  });
}
