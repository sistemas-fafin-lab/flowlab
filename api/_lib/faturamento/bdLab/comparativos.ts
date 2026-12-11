// api/_lib/faturamento/bdLab/comparativos.ts
// Consultas de envios e comparativos do Contas a Receber: envios por convênio (aba
// Envios) e, na aba Comparativos, volume de envio por mês, marcos do SLA, conversão
// de requisições e glosa por mês de solicitação (regra da DRE). Só leem e achatam; a
// regra de cada comparativo é de src/modules/faturamento/utils/.

import mysql from 'mysql2/promise';
import type { EnvioMensalConvenio } from '../../../../src/modules/faturamento/utils/comparativos.js';
import type { LinhaSlaRequisicao } from '../../../../src/modules/faturamento/utils/slaFaturamento.js';
import type { LinhaConversaoRequisicao } from '../../../../src/modules/faturamento/utils/conversaoRequisicoes.js';
import type { GlosaMensal } from '../../../../src/modules/faturamento/utils/glosaPorMes.js';
import { STATUS_LOTE_NAO_FATURADO } from '../../../../src/modules/faturamento/utils/regrasCobranca.js';
import {
  comConexao,
  daCache,
  dataIso,
  doCache,
  inteiroOuNulo,
  numero,
  texto,
  type EntradaCache,
  type ParametroSql,
} from './conexao.js';
import { SQL_EVENTO_COBRAVEL, TIPOS_TAREFA_RECEBIDO_FATURAMENTO } from './sql.js';

// ============================================================================
// ENVIOS POR CONVÊNIO — tabela agregada da aba "Envios" (issue 01)
// ============================================================================
// Uma linha por fonte pagadora com o total de lotes enviados a ela num período,
// sem paginar lote a lote: a escala de lotes no backup (dezenas de milhares) não
// permite somar na tela sobre páginas da listagem — a agregação roda no MySQL.

export interface ConvenioEnvioResumo {
  fontePagadoraId: number | null;
  nome: string | null;
  razaoSocial: string | null;
  qtdLotes: number;
  qtdRequisicoes: number;
  valorTotal: number;
  /** Soma de fatrequisicaoprocedimento.ValorRecebido (NULL/não retornado conta como 0). */
  valorRecebido: number;
  /** Soma de GREATEST(ValorLiquido - ValorRecebido, 0) por procedimento (mesma regra de
   *  calcularPendenciaProcedimento, aplicada por procedimento e depois somada — não é
   *  valorTotal - valorRecebido, que erra quando um procedimento é pago a mais e mascara
   *  a pendência de outro no mesmo convênio). */
  valorPendente: number;
}

export interface ListarEnviosPorConvenioParams {
  /** YYYY-MM-DD, sobre `fatlote.DtaCriacao` — mesmo campo que a aba Faturas filtra. */
  periodoIni: string;
  periodoFim: string;
  /** Códigos STLOT a incluir. Convênio sem nenhum lote nesses status/período
   *  simplesmente não aparece no resultado (não há linha "zerada" a filtrar). */
  statusLotes: number[];
  ignorarCache?: boolean;
}

export type ListarEnviosPorConvenioResultado =
  | { convenios: ConvenioEnvioResumo[] }
  | { erro: { status: number; mensagem: string } };

const cacheEnviosPorConvenio = new Map<string, EntradaCache<ListarEnviosPorConvenioResultado>>();

function chaveEnviosPorConvenio(params: ListarEnviosPorConvenioParams): string {
  return `enviosPorConvenio|${params.periodoIni}|${params.periodoFim}|${[...params.statusLotes].sort((a, b) => a - b).join(',')}`;
}

/**
 * Lotes do período/status agrupados por fonte pagadora, ordenado por valor total
 * decrescente.
 *
 * Duas agregações em camada: a subconsulta `lp` traz qtd. de requisições e valor
 * POR LOTE; a consulta externa soma isso por `IdFontePagadora`. Sem LIMIT — a tela
 * mostra todos os convênios com movimentação, não uma página.
 *
 * Diferente de `SQL_LISTA` (que usa subconsultas correlacionadas por lote, medidas
 * em 635ms para uma página de 200), aqui `rq` pré-agrega requisicao/
 * fatrequisicaoprocedimento por `Lote` numa ÚNICA consulta agrupada, restrita aos
 * lotes do período via `WHERE r.Lote IN (SELECT IdLote FROM fatlote WHERE ...)` —
 * sem isso, o custo de 2 subconsultas × N lotes do período (aqui sem paginação,
 * podendo ser milhares) escala mal o bastante para estourar o timeout da function
 * (era a causa provável do "Não foi possível consultar os envios por convênio.").
 * `COUNT(DISTINCT ... CASE ...)` reproduz a mesma regra de `SQL_LISTA`: só conta
 * requisição com ao menos uma linha em fatrequisicaoprocedimento.
 */
export async function listarEnviosPorConvenio(
  params: ListarEnviosPorConvenioParams,
): Promise<ListarEnviosPorConvenioResultado> {
  const chave = chaveEnviosPorConvenio(params);
  const cacheHit = params.ignorarCache ? null : daCache(cacheEnviosPorConvenio, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarEnviosPorConvenio', async (conn) => {
    const condicoes = [
      'l.DtaCriacao >= ?',
      'l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)',
      `l.Status IN (${params.statusLotes.map(() => '?').join(', ')})`,
    ];
    const valores: ParametroSql[] = [
      `${params.periodoIni} 00:00:00`,
      `${params.periodoFim} 00:00:00`,
      ...params.statusLotes,
    ];
    const where = condicoes.join(' AND ');
    // `where` aparece duas vezes no texto (filtro de `rq` e filtro externo de `l`) —
    // os valores entram na mesma ordem posicional dos `?` no SQL final.
    const valoresRepetidos = [...valores, ...valores];

    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT lp.IdFontePagadora AS IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              COUNT(*) AS QtdLotes,
              COALESCE(SUM(lp.QtdRequisicoes), 0) AS QtdRequisicoes,
              COALESCE(SUM(lp.ValorLote), 0) AS ValorTotal,
              COALESCE(SUM(lp.ValorRecebidoLote), 0) AS ValorRecebido,
              COALESCE(SUM(lp.ValorPendenteLote), 0) AS ValorPendente
         FROM (
           SELECT l.IdLote, l.IdFontePagadora,
                  COALESCE(rq.QtdRequisicoes, 0) AS QtdRequisicoes,
                  COALESCE(rq.ValorLote, 0) AS ValorLote,
                  COALESCE(rq.ValorRecebidoLote, 0) AS ValorRecebidoLote,
                  COALESCE(rq.ValorPendenteLote, 0) AS ValorPendenteLote
             FROM fatlote l
             LEFT JOIN (
               SELECT r.Lote,
                      COUNT(DISTINCT CASE WHEN frp.IdRequisicao IS NOT NULL THEN r.IdRequisicao END) AS QtdRequisicoes,
                      COALESCE(SUM(frp.ValorLiquido), 0) AS ValorLote,
                      COALESCE(SUM(frp.ValorRecebido), 0) AS ValorRecebidoLote,
                      COALESCE(SUM(GREATEST(frp.ValorLiquido - COALESCE(frp.ValorRecebido, 0), 0)), 0) AS ValorPendenteLote
                 FROM requisicao r
                 JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                WHERE r.Lote IN (SELECT IdLote FROM fatlote l WHERE ${where})
                GROUP BY r.Lote
             ) rq ON rq.Lote = l.IdLote
            WHERE ${where}
         ) lp
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = lp.IdFontePagadora
        GROUP BY lp.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial
        ORDER BY ValorTotal DESC`,
      valoresRepetidos,
    );

    return {
      convenios: linhas.map((linha) => {
        return {
          fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
          nome: texto(linha.NomFantasia),
          razaoSocial: texto(linha.RazaoSocial),
          qtdLotes: numero(linha.QtdLotes),
          qtdRequisicoes: numero(linha.QtdRequisicoes),
          valorTotal: numero(linha.ValorTotal),
          valorRecebido: numero(linha.ValorRecebido),
          valorPendente: numero(linha.ValorPendente),
        };
      }),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheEnviosPorConvenio, chave, resultado);
    return resultado;
  });
}

// ============================================================================
// VOLUME DE ENVIO POR CONVÊNIO E MÊS — aba Comparativos (faturamento-comparativos, issue 03)
// ============================================================================

export interface ListarVolumeEnvioMensalParams {
  /** YYYY-MM-DD, sobre `fatlote.DtaCriacao` — mesmo campo e mesmos status da aba Envios. */
  periodoIni: string;
  periodoFim: string;
  statusLotes: number[];
}

export type ListarVolumeEnvioMensalResultado =
  | { linhas: EnvioMensalConvenio[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Lotes, guias e valor por convênio e por mês de criação do lote, numa única consulta para
 * os 3 meses. Guia = número de guia do convênio distinto dentro do lote (`NumGuiaConvenio`
 * não vazio); lote sem guia preenchida conta como lote, com zero guias. Valor = soma do
 * `ValorLiquido` das requisições do lote, a mesma regra do `VlrLote` do apLIS (coluna
 * `Valor` de SQL_LISTA). Guias e valor são calculados por lote (subconsultas) e só depois
 * somados, para o JOIN das guias não multiplicar o valor. Sem cache: a tela tem "Tentar
 * novamente" e o mês de referência padrão já está fechado (issue 09).
 */
export async function listarVolumeEnvioMensal(
  params: ListarVolumeEnvioMensalParams,
): Promise<ListarVolumeEnvioMensalResultado> {
  return comConexao('listarVolumeEnvioMensal', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT t.Mes, t.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              COUNT(*) AS QtdLotes,
              SUM(t.QtdGuias) AS QtdGuias,
              SUM(t.Valor) AS Valor
         FROM (
           SELECT DATE_FORMAT(l.DtaCriacao, '%Y-%m') AS Mes, l.IdFontePagadora,
                  (SELECT COUNT(DISTINCT r.NumGuiaConvenio)
                     FROM requisicao r
                    WHERE r.Lote = l.IdLote AND COALESCE(r.NumGuiaConvenio, '') <> '') AS QtdGuias,
                  (SELECT COALESCE(SUM(frp.ValorLiquido), 0)
                     FROM requisicao r
                     JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                    WHERE r.Lote = l.IdLote) AS Valor
             FROM fatlote l
            WHERE l.DtaCriacao >= ?
              AND l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)
              AND l.Status IN (${params.statusLotes.map(() => '?').join(', ')})
         ) t
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = t.IdFontePagadora
        GROUP BY t.Mes, t.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial`,
      [`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`, ...params.statusLotes],
    );

    return {
      linhas: linhas.map((linha) => ({
        mes: String(linha.Mes),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        qtdLotes: numero(linha.QtdLotes),
        qtdGuias: numero(linha.QtdGuias),
        valor: numero(linha.Valor),
      })),
    };
  });
}

// ============================================================================
// SLA POR CONVÊNIO — aba Comparativos (faturamento-comparativos, issue 06)
// ============================================================================

// Marcos do SLA no apLIS (conferidos no banco em 12/11/2026):
//   evento 1 "Admissão" de `requisicaohistorico` (96% das requisições de ago–out/2026);
//   tarefa 34 "Envio de autorização" = envio da guia ao Faturamento: quem recebe a 34 cria
//   a 37 em 99,3% dos pares, e a 37 vem depois em 99,9% (set–nov/2026, 7.963 pares);
//   tarefas 37/44 "Recebido no Faturamento" (TIPOS_TAREFA_RECEBIDO_FATURAMENTO).
const COD_EVENTO_ADMISSAO = 1;
const TIPO_TAREFA_ENVIO_FATURAMENTO = 34;
// Lote cancelado (5) e em prejuízo (8) não conta como faturado (STATUS_LOTE_NAO_FATURADO,
// a mesma regra da conversão).

export interface ListarMarcosSlaParams {
  /** YYYY-MM-DD, sobre a data de faturado (fechamento do lote; sem ele, criação). */
  periodoIni: string;
  periodoFim: string;
}

export type ListarMarcosSlaResultado =
  | { linhas: LinhaSlaRequisicao[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Uma linha por requisição em lote faturado no período (fora cancelado, prejuízo e fonte
 * Particular), com os marcos do SLA. A regra (médias, fallbacks, descartes) é de
 * `montarSlaFaturamento`. Ago–out/2026: ~12 mil requisições em ~4 s; as subconsultas usam
 * os índices de `requisicaohistorico.IdRequisicao` e `tarefa.IdRequisicao`. Sem cache: a
 * tela tem "Tentar novamente".
 */
export async function listarMarcosSla(params: ListarMarcosSlaParams): Promise<ListarMarcosSlaResultado> {
  return comConexao('listarMarcosSla', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, l.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              (SELECT DATE_FORMAT(MIN(h.DtaEvento), '%Y-%m-%d %H:%i') FROM requisicaohistorico h
                WHERE h.IdRequisicao = r.IdRequisicao AND h.CodEvento = ?) AS Admissao,
              DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d %H:%i') AS DtaSolicitacao,
              (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
                WHERE t.IdRequisicao = r.IdRequisicao AND t.CodTarefaTipo = ?) AS EnvioFaturamento,
              (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
                WHERE t.IdRequisicao = r.IdRequisicao
                  AND t.CodTarefaTipo IN (${TIPOS_TAREFA_RECEBIDO_FATURAMENTO.join(', ')})) AS RecebidoFaturamento,
              DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d %H:%i') AS DtaFechamento,
              DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d %H:%i') AS DtaCriacao,
              DATE_FORMAT(s.DtaRecebido, '%Y-%m-%d') AS DtaRecebido, s.VlrRecebido
         FROM fatlote l
         JOIN requisicao r ON r.Lote = l.IdLote
         JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora AND fp.Particular = 0
         LEFT JOIN fatrequisicaostatus s ON s.IdRequisicao = r.IdRequisicao
        WHERE l.Status NOT IN (${STATUS_LOTE_NAO_FATURADO.map(() => '?').join(', ')})
          AND COALESCE(l.DtaFechamento, l.DtaCriacao) >= ?
          AND COALESCE(l.DtaFechamento, l.DtaCriacao) < DATE_ADD(?, INTERVAL 1 DAY)`,
      [
        COD_EVENTO_ADMISSAO,
        TIPO_TAREFA_ENVIO_FATURAMENTO,
        ...STATUS_LOTE_NAO_FATURADO,
        `${params.periodoIni} 00:00:00`,
        `${params.periodoFim} 00:00:00`,
      ],
    );

    return {
      linhas: linhas.map((linha) => ({
        idRequisicao: numero(linha.IdRequisicao),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        admissao: texto(linha.Admissao),
        solicitacao: texto(linha.DtaSolicitacao),
        envioFaturamento: texto(linha.EnvioFaturamento),
        recebidoFaturamento: texto(linha.RecebidoFaturamento),
        fechamentoLote: texto(linha.DtaFechamento),
        criacaoLote: texto(linha.DtaCriacao),
        recebimento: dataIso(linha.DtaRecebido),
        // DECIMAL vem como string do driver.
        valorRecebido: linha.VlrRecebido === null ? null : numero(linha.VlrRecebido),
      })),
    };
  });
}

// ============================================================================
// CONVERSÃO DE REQUISIÇÕES — aba Comparativos (faturamento-comparativos, issue 07)
// ============================================================================

export interface ListarRequisicoesConversaoParams {
  /** YYYY-MM-DD, sobre a data de solicitação (o recorte das Pendências). */
  periodoIni: string;
  periodoFim: string;
  /** Mesma whitelist da sub-aba "Sem lote"; lista vazia não qualifica nenhuma fonte. */
  fontesConsideradas: number[];
}

export type ListarRequisicoesConversaoResultado =
  | { linhas: LinhaConversaoRequisicao[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Uma linha por requisição solicitada no período, com o que decide se ela é apta e se foi
 * faturada. A regra é de `montarConversaoRequisicoes`, por isso o SQL só recorta data e
 * whitelist. Ago–out/2026: ~12,8 mil requisições. Sem cache: a tela tem "Tentar novamente".
 */
export async function listarRequisicoesConversao(
  params: ListarRequisicoesConversaoParams,
): Promise<ListarRequisicoesConversaoResultado> {
  if (params.fontesConsideradas.length === 0) return { linhas: [] };

  return comConexao('listarRequisicoesConversao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, DATE_FORMAT(r.DtaSolicitacao, '%Y-%m') AS Mes,
              r.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial, r.CodEvento,
              EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao) AS TemProcedimento,
              r.Lote IS NOT NULL AS TemLote, l.Status AS StatusLote,
              EXISTS (SELECT 1 FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
                       WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL) AS TemRpsAtivo
         FROM requisicao r
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
         LEFT JOIN fatlote l ON l.IdLote = r.Lote
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`,
      [`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`, ...params.fontesConsideradas],
    );

    return {
      linhas: linhas.map((linha) => ({
        idRequisicao: numero(linha.IdRequisicao),
        mes: texto(linha.Mes) ?? '',
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        codEvento: inteiroOuNulo(linha.CodEvento),
        temProcedimento: numero(linha.TemProcedimento) === 1,
        temLote: numero(linha.TemLote) === 1,
        statusLote: inteiroOuNulo(linha.StatusLote),
        temRpsAtivo: numero(linha.TemRpsAtivo) === 1,
      })),
    };
  });
}

// ============================================================================
// ============================================================================
// GLOSA POR MÊS DE SOLICITAÇÃO — aba Comparativos, regra da DRE do financeiro
// ============================================================================

/**
 * Glosa em aberto por mês de solicitação, entre `desde` e `ate` ('YYYY-MM-DD'), pela regra
 * que o financeiro usa na DRE sobre a Análise de Faturamento do apLIS: por cobrança
 * (`fatrequisicaoprocedimento`), glosa = líquido − recebido, só com motivo de glosa
 * preenchido e saldo positivo, de requisições cobráveis (fora `EVENTOS_NAO_COBRAVEIS`).
 * Conferido ao centavo contra a planilha da DRE de jan–set/2026 em 09/11/2026 (o relatório
 * do apLIS tira os eventos com `StatusExame = 2`; nesse período dá o mesmo valor).
 * É um saldo: cai conforme os recursos são pagos.
 */
export async function listarGlosaPorMesSolicitacao(
  desde: string,
  ate: string,
): Promise<{ linhas: GlosaMensal[] } | { erro: { status: number; mensagem: string } }> {
  return comConexao('listarGlosaPorMesSolicitacao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT DATE_FORMAT(r.DtaSolicitacao, '%Y-%m') AS Mes,
              SUM(p.ValorLiquido - COALESCE(p.ValorRecebido, 0)) AS Valor,
              COUNT(*) AS QtdCobrancas
         FROM fatrequisicaoprocedimento p
         JOIN requisicao r ON r.IdRequisicao = p.IdRequisicao
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND p.IdMotivoGlosa IS NOT NULL
          AND p.ValorLiquido - COALESCE(p.ValorRecebido, 0) > 0
          AND ${SQL_EVENTO_COBRAVEL}
        GROUP BY Mes`,
      [`${desde} 00:00:00`, `${ate} 00:00:00`],
    );
    return {
      linhas: linhas.map((linha) => ({
        mes: String(linha.Mes),
        valor: numero(linha.Valor),
        qtdCobrancas: numero(linha.QtdCobrancas),
      })),
    };
  });
}
