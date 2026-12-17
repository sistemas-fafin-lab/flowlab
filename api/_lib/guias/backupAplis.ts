// api/_lib/guias/backupAplis.ts
// Rede de segurança da fila de guias: o backup MySQL do apLIS (bdlab, ~1 dia de atraso).
// Traz o que não passou pelo sistema de Admissão (design D3):
//   - admissão feita direto no apLIS: PRIMEIRO evento 1 "Admissão" da requisição
//     (`requisicaohistorico.CodEvento = 1`, com DtaEvento e IdUsuario) → origem 'aplis';
//   - pedido externo/portal, que nunca recebe o evento 1: primeiro evento 20
//     "Triagem de Amostra - Recebida" (conferido no backup em 07/12/2026: 2 > 1026 > 20)
//     → origem 'pedido_externo'.
// Só leitura. A gravação (guia_registrar_admissoes) insere apenas o que falta.
//
// DtaEvento é DATETIME no relógio de Brasília, sem fuso: sai formatada pelo MySQL e ganha
// "-03:00" aqui (o Brasil não tem horário de verão desde 2019).

import type mysql from 'mysql2/promise';
import { comConexao } from '../faturamento/bdLab/conexao.js';
import type { AdmissaoLida } from './registrarAdmissoes.js';

export const EVENTO_ADMISSAO = 1;
export const EVENTO_TRIAGEM_RECEBIDA = 20;
/** Sobreposição da reconciliação: o backup chega com ~1 dia de atraso. */
export const SOBREPOSICAO_DIAS = 2;

const COLUNAS = `
  r.IdRequisicao, r.CodRequisicao, r.IdFontePagadora, fp.NomFantasia AS NomFontePagadora,
  r.IdConvenio, c.NomConvenio, p.NomPaciente, NULLIF(r.IdLocalOrigem, 0) AS IdLocalOrigem, lo.NomFantasia AS NomLocalOrigem,
  DATE_FORMAT(h.DtaEvento, '%Y-%m-%d %H:%i:%s') AS DtaEvento, u.LoginUsuario, u.NomUsuario`;

const JUNCOES = `
  JOIN requisicaohistorico h ON h.IdRequisicao = pr.IdRequisicao AND h.CodEvento = pr.CodEvento AND h.DtaEvento = pr.Dta
  JOIN requisicao r ON r.IdRequisicao = pr.IdRequisicao
  LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
  LEFT JOIN fatconvenio c ON c.IdConvenio = r.IdConvenio
  LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
  LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
  LEFT JOIN autusuario u ON u.IdUsuario = h.IdUsuario`;

// Primeiro evento 1 caindo na janela, sem evento 1 anterior a ela.
const SQL_ADMISSOES = `
  SELECT ${COLUNAS}
    FROM (SELECT IdRequisicao, CodEvento, MIN(DtaEvento) AS Dta
            FROM requisicaohistorico
           WHERE CodEvento = ${EVENTO_ADMISSAO} AND DtaEvento >= ? AND DtaEvento < ?
           GROUP BY IdRequisicao, CodEvento) pr
    ${JUNCOES}
   WHERE NOT EXISTS (SELECT 1 FROM requisicaohistorico x
                      WHERE x.IdRequisicao = pr.IdRequisicao AND x.CodEvento = ${EVENTO_ADMISSAO} AND x.DtaEvento < ?)`;

// Primeiro evento 20 na janela, de requisição que nunca teve evento 1.
const SQL_PEDIDOS_EXTERNOS = `
  SELECT ${COLUNAS}
    FROM (SELECT IdRequisicao, CodEvento, MIN(DtaEvento) AS Dta
            FROM requisicaohistorico
           WHERE CodEvento = ${EVENTO_TRIAGEM_RECEBIDA} AND DtaEvento >= ? AND DtaEvento < ?
           GROUP BY IdRequisicao, CodEvento) pr
    ${JUNCOES}
   WHERE NOT EXISTS (SELECT 1 FROM requisicaohistorico x
                      WHERE x.IdRequisicao = pr.IdRequisicao AND x.CodEvento = ${EVENTO_ADMISSAO})
     AND NOT EXISTS (SELECT 1 FROM requisicaohistorico y
                      WHERE y.IdRequisicao = pr.IdRequisicao AND y.CodEvento = ${EVENTO_TRIAGEM_RECEBIDA} AND y.DtaEvento < ?)`;

function texto(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function inteiro(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

/** 'YYYY-MM-DD HH:MM:SS' no relógio de Brasília → ISO com fuso. */
export function dataDoBackupParaIso(valor: unknown): string | null {
  const s = texto(valor);
  if (!s || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return null;
  return new Date(`${s.replace(' ', 'T')}-03:00`).toISOString();
}

/** Instante → 'YYYY-MM-DD HH:MM:SS' no relógio de Brasília (parâmetro das consultas). */
export function isoParaDataDoBackup(data: Date): string {
  return new Date(data.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

export function mapearLinhaBackup(linha: Record<string, unknown>): AdmissaoLida | null {
  const cod = texto(linha.CodRequisicao);
  if (!cod) return null;
  return {
    codRequisicao: cod,
    idRequisicaoAplis: inteiro(linha.IdRequisicao),
    pacienteNome: texto(linha.NomPaciente),
    idFontePagadora: inteiro(linha.IdFontePagadora),
    fontePagadoraNome: texto(linha.NomFontePagadora),
    idConvenio: inteiro(linha.IdConvenio),
    convenioNome: texto(linha.NomConvenio),
    admitidaEm: dataDoBackupParaIso(linha.DtaEvento),
    admitidaPorLogin: texto(linha.LoginUsuario),
    admitidaPorNome: texto(linha.NomUsuario),
    clinicaId: inteiro(linha.IdLocalOrigem),
    clinicaNome: texto(linha.NomLocalOrigem),
  };
}

export type LeituraBackup =
  | { admissoes: AdmissaoLida[]; pedidosExternos: AdmissaoLida[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/** Admissões e pedidos externos com o marco em [desde, ate). */
export async function lerBackupAplis(desde: Date, ate: Date): Promise<LeituraBackup> {
  const de = isoParaDataDoBackup(desde);
  const a = isoParaDataDoBackup(ate);
  return comConexao('guias/lerBackupAplis', async (conn) => {
    const [adm] = await conn.query<mysql.RowDataPacket[]>(SQL_ADMISSOES, [de, a, de]);
    const [ext] = await conn.query<mysql.RowDataPacket[]>(SQL_PEDIDOS_EXTERNOS, [de, a, de]);
    const [mx] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT DATE_FORMAT(MAX(DtaEvento), '%Y-%m-%d %H:%i:%s') AS mx FROM requisicaohistorico WHERE DtaEvento >= ?`,
      [de],
    );
    const mapear = (linhas: mysql.RowDataPacket[]) =>
      linhas.map((l) => mapearLinhaBackup(l)).filter((x): x is AdmissaoLida => x !== null);
    return { admissoes: mapear(adm), pedidosExternos: mapear(ext), dadoAte: dataDoBackupParaIso(mx[0]?.mx) };
  });
}
