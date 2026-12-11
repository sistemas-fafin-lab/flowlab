// api/_lib/faturamento/bdLab/pendencias.ts
// Pendências do Contas a Receber: lotes sem NF/RPS e o que as três listas
// (lotes, Particulares e Sem lote) compartilham — a janela até hoje, o resumo
// das requisições não faturáveis e os contadores de tarefas. As três listas são
// um assunto só: pendenciasParticulares.ts e pendenciasSemLote.ts importam daqui.

import mysql from 'mysql2/promise';
import { EVENTOS_NAO_COBRAVEIS } from '../../../../src/modules/faturamento/utils/regrasCobranca.js';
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
import {
  filtroEventoFatur,
  sqlEventoCobravel,
  SQL_EVENTO_COBRAVEL,
  SQL_RESUMO_EVENTO_FATUR,
  STLOT_LABELS,
  TAMANHO_PADRAO,
  TIPOS_TAREFA_RECEBIDO_FATURAMENTO,
} from './sql.js';
import {
  eventosFaturamento,
  statusFaturamentoResumo,
  type StatusFaturamentoResumo,
} from './statusFaturamento.js';

// ============================================================================
// PENDÊNCIAS — lotes sem NF/RPS fora da janela normal (aba "Pendências")
// ============================================================================
// Regra decidida com o financeiro: lote em status ativo (1 Em Processamento, 2
// Conciliação, 3 Faturado, 6 Exportado TOTVS, 7 Recebido - parcial), sem NF/RPS
// vinculado (`fatlote.IdRPS` nulo), criado até o fim do mês passado (M-1) — o mês
// corrente ainda está no fluxo normal de fechamento e não é pendência. Cancelado
// (5) e Prejuízo (8) nunca entram: não vão gerar NF.
//
// NÃO inclui Recebido (4), mesmo sem IdRPS. Achado do levantamento (ago/2026, ver
// docs/plans/faturamento/pendencias-nao-faturadas-design.md): 3.188 lotes
// "Recebidos" sem IdRPS, distribuídos de forma constante desde dez/2020 até hoje —
// não é um lote de migração isolado. Lotes "Recebidos" COM IdRPS, ao contrário, só
// aparecem a partir de out/2025. A leitura é que a nota fiscal desses lotes mais
// antigos foi emitida FORA do apLIS e nunca foi religada ao lote: o pagamento já
// aconteceu, só falta o vínculo — não é uma pendência de cobrança.
//
// O cutoff (fim de M-1) é calculado no PRÓPRIO MySQL a partir de CURDATE(), pelo
// mesmo motivo do DATE_FORMAT no resto do arquivo: calcular em Date do Node
// puxaria o fuso do processo (UTC no Vercel, America/Sao_Paulo em dev), e um
// request na virada do mês poderia decidir um cutoff diferente dependendo de onde
// rodou.

export interface LotePendencia {
  idLote: number;
  status: number;
  statusLabel: string;
  dtaCriacao: string | null;
  valor: number;
  qtdRequisicoes: number;
  fontePagadora: { id: number | null; nome: string | null; razaoSocial: string | null };
  /** Resumo do "Status Faturamento" (`eventofatur`, por REQUISIÇÃO — não confundir
   *  com `status`/`statusLabel` acima, que é o STLOT do LOTE) das requisições do
   *  lote, mais frequente primeiro. Um lote pendente comumente mistura valores
   *  (ex.: a maioria "RECEBIDO" e algumas "GLOSA DEFINITIVA"), por isso é uma
   *  lista de contagens em vez de um valor único. */
  statusFaturamento: StatusFaturamentoResumo[];
}

export interface PendenciasMeta {
  pagina: number;
  tamanho: number;
  qtdPaginas: number;
  registros: number;
  /** Soma do valor de TODOS os lotes que casam o filtro, não só a página atual —
   *  é o número que o widget-resumo do Dashboard mostra. Só requisições
   *  faturáveis entram (ver `EVENTOS_NAO_COBRAVEIS`). */
  valorTotal: number;
  /** Fim de M-1 — data de corte da regra, calculada no MySQL a partir de CURDATE(). */
  cutoff: string;
  /** Requisições não faturáveis dentro desses lotes, fora de `valorTotal`. */
  naoFaturaveis: NaoFaturaveisResumo;
}

export interface ListarLotesPendentesParams {
  /** YYYY-MM-DD — limite inferior opcional. */
  desde?: string;
  /** YYYY-MM-DD — limite superior opcional; nunca ESTENDE o cutoff de M-1, só pode
   *  encurtar a janela (ver `ateEfetivo` em `listarLotesPendentes`). */
  ate?: string;
  /** YYYY-MM — mês de SOLICITAÇÃO das requisições (card do Dashboard). Diferente
   *  de `desde`/`ate`, que recortam pela criação do lote: aqui só entram — na
   *  lista, no valor e no resumo de não faturáveis — as requisições solicitadas
   *  nesse mês, e só os lotes que têm alguma delas. Um lote criado em setembro
   *  costuma trazer requisições de agosto, e somá-lo inteiro inflava o mês. */
  mesSolicitacao?: string;
  operadoraId?: number;
  /** Código STLOT — precisa estar em STATUS_PENDENCIA; validado no handler. */
  status?: number;
  /** "Status Faturamento" (`eventofatur.CodEvento`) — mesmo filtro de
   *  `ListarLotesParams.codEventoFatur`. */
  codEventoFatur?: number;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só lotes de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhum lote. */
  fontesConsideradas?: number[];
}

export type ListarLotesPendentesResultado =
  | { lotes: LotePendencia[]; meta: PendenciasMeta }
  | { erro: { status: number; mensagem: string } };

// Códigos STLOT que ainda podem virar uma NF — ver a nota da regra acima.
export const STATUS_PENDENCIA = [1, 2, 3, 6, 7];

/** Fim de M-1, calculado no MySQL a partir de CURDATE(), e o `ate` efetivo pra
 *  janela de lotes pendentes: o `ate` do cliente só pode ENCURTAR a janela, nunca
 *  estendê-la além do cutoff. Só `listarLotesPendentes` usa — Particulares e Sem
 *  lote vão até hoje (`limiteEAteEfetivoHoje`). */
async function cutoffEAteEfetivoM1(
  conn: mysql.Connection,
  ate: string | undefined,
): Promise<{ cutoff: string; ateEfetivo: string }> {
  const [cutoffLinhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT DATE_FORMAT(LAST_DAY(CURDATE() - INTERVAL 1 MONTH), '%Y-%m-%d') AS cutoff`,
    [],
  );
  const cutoff = String(cutoffLinhas[0]?.cutoff);
  const ateEfetivo = ate && ate < cutoff ? ate : cutoff;
  return { cutoff, ateEfetivo };
}

/** Hoje, calculado no MySQL a partir de CURDATE() (mesmo motivo do cutoff de M-1
 *  acima: não depender do fuso do processo Node), e o `ate` efetivo pras
 *  pendências por requisição (Particulares e Sem lote): o operador acompanha o
 *  mês corrente, e o `ate` do cliente continua só podendo ENCURTAR a janela. */
export async function limiteEAteEfetivoHoje(
  conn: mysql.Connection,
  ate: string | undefined,
): Promise<{ limite: string; ateEfetivo: string }> {
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS limite`,
    [],
  );
  const limite = String(linhas[0]?.limite);
  const ateEfetivo = ate && ate < limite ? ate : limite;
  return { limite, ateEfetivo };
}
const SQL_EVENTO_NAO_COBRAVEL = `r.CodEvento IN (${EVENTOS_NAO_COBRAVEIS.join(', ')})`;

// Lote cujas requisições são TODAS não faturáveis não é pendência — só aparece no
// resumo `naoFaturaveis`. Lote sem requisição nenhuma continua (é o comportamento
// de antes; não é o caso que o corte quer pegar).
const SQL_LOTE_COM_REQUISICAO_COBRAVEL = `(EXISTS (SELECT 1 FROM requisicao rc
     WHERE rc.Lote = l.IdLote AND ${sqlEventoCobravel('rc')}
       AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao))
   OR NOT EXISTS (SELECT 1 FROM requisicao rc
     WHERE rc.Lote = l.IdLote
       AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao)))`;

/** Requisições que ficaram FORA do total de uma lista de Pendências por estarem
 *  num status não faturável (`EVENTOS_NAO_COBRAVEIS`) — a "observação" do widget
 *  do Dashboard. Mesmo recorte (período, operadora, etc.) da lista. */
export interface NaoFaturaveisResumo {
  qtdRequisicoes: number;
  valor: number;
  /** Por `requisicao.CodEvento`, maior valor primeiro. */
  porEvento: { codigo: number; label: string; qtd: number; valor: number }[];
}

/** Monta o resumo a partir de linhas `CodEvento, DesEvento, Qtd, Valor`. */
export function resumoNaoFaturaveis(linhas: mysql.RowDataPacket[]): NaoFaturaveisResumo {
  const porEvento = linhas.map((linha) => {
    const codigo = numero(linha.CodEvento);
    return {
      codigo,
      label: texto(linha.DesEvento) ?? `Evento ${codigo}`,
      qtd: numero(linha.Qtd),
      valor: numero(linha.Valor),
    };
  });
  return {
    qtdRequisicoes: porEvento.reduce((s, e) => s + e.qtd, 0),
    valor: porEvento.reduce((s, e) => s + e.valor, 0),
    porEvento,
  };
}

// Contadores do ícone de tarefas das três listas de Pendências: tarefas do apLIS
// da requisição, de qualquer setor ou destinatário — todas e as ainda não
// concluídas. Mesma regra do modal (`listarTarefasRequisicao`): só
// `Concluido = 1` é concluída. Usa o índice de `tarefa.IdRequisicao`.
export const SQL_QTD_TAREFAS = `(SELECT COUNT(*) FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao) AS QtdTarefas,
   (SELECT COUNT(*) FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao AND (t.Concluido IS NULL OR t.Concluido <> 1)) AS QtdTarefasAbertas,
   (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao
       AND t.CodTarefaTipo IN (${TIPOS_TAREFA_RECEBIDO_FATURAMENTO.join(', ')})) AS DtaRecebidoFaturamento`;

const cachePendencias = new Map<string, EntradaCache<ListarLotesPendentesResultado>>();

function chavePendencias(params: ListarLotesPendentesParams): string {
  return `pendencias|${params.desde ?? ''}|${params.ate ?? ''}|${params.mesSolicitacao ?? ''}|${params.operadoraId ?? ''}|${params.status ?? ''}|${params.codEventoFatur ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

function normalizarLotePendencia(
  linha: mysql.RowDataPacket,
  rotulosEventoFatur: Map<number, string>,
): LotePendencia {
  const status = inteiroOuNulo(linha.Status) ?? 0;
  return {
    idLote: numero(linha.IdLote),
    status,
    statusLabel: STLOT_LABELS[status] ?? `Status ${status}`,
    dtaCriacao: dataIso(linha.DtaCriacao),
    valor: numero(linha.Valor),
    qtdRequisicoes: numero(linha.QtdRequisicoes),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia),
      razaoSocial: texto(linha.RazaoSocial),
    },
    statusFaturamento: statusFaturamentoResumo(linha.StatusFaturamentoResumoBruto, rotulosEventoFatur),
  };
}

/** Lotes pendentes (sem NF/RPS, fora da janela normal), paginados. Mais antigo
 *  primeiro — é o que o financeiro precisa resolver com mais urgência. */
export async function listarLotesPendentes(
  params: ListarLotesPendentesParams,
): Promise<ListarLotesPendentesResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;

  const chave = chavePendencias(params);
  const cacheHit = params.ignorarCache ? null : daCache(cachePendencias, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarLotesPendentes', async (conn) => {
    const { cutoff, ateEfetivo } = await cutoffEAteEfetivoM1(conn, params.ate);
    const rotulosEventoFatur = await eventosFaturamento(conn, Boolean(params.ignorarCache));

    const condicoes = [
      'l.IdRPS IS NULL',
      `l.Status IN (${STATUS_PENDENCIA.join(', ')})`,
      'l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)',
    ];
    const valores: ParametroSql[] = [ateEfetivo];
    if (params.desde) {
      condicoes.push('l.DtaCriacao >= ?');
      valores.push(`${params.desde} 00:00:00`);
    }
    if (params.operadoraId !== undefined) {
      condicoes.push('l.IdFontePagadora = ?');
      valores.push(params.operadoraId);
    }
    if (params.status !== undefined) {
      condicoes.push('l.Status = ?');
      valores.push(params.status);
    }
    if (params.codEventoFatur !== undefined) {
      condicoes.push(filtroEventoFatur());
      valores.push(params.codEventoFatur);
    }
    if (params.fontesConsideradas !== undefined) {
      if (params.fontesConsideradas.length === 0) {
        condicoes.push('1 = 0');
      } else {
        condicoes.push(`l.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
        valores.push(...params.fontesConsideradas);
      }
    }
    // Com `mesSolicitacao`, toda junção com `requisicao` ganha o recorte do mês
    // (`mesReq`), e o lote só entra se tiver requisição cobrável daquele mês. Os
    // `?` do recorte aparecem antes dos do WHERE nas consultas que o usam no JOIN
    // ou no SELECT — daí os arrays de valores montados por consulta, abaixo.
    const mesReq = (alias: string) => (params.mesSolicitacao
      ? ` AND ${alias}.DtaSolicitacao >= ? AND ${alias}.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 MONTH)`
      : '');
    const valoresMes: ParametroSql[] = params.mesSolicitacao
      ? [`${params.mesSolicitacao}-01 00:00:00`, `${params.mesSolicitacao}-01 00:00:00`]
      : [];

    // Recorte sem o corte de lote 100% não faturável: é o universo do resumo
    // `naoFaturaveis`, que precisa contar justamente esses lotes também.
    const whereRecorte = condicoes.join(' AND ');
    const where = params.mesSolicitacao
      ? `${whereRecorte} AND EXISTS (SELECT 1 FROM requisicao rc
           WHERE rc.Lote = l.IdLote AND ${sqlEventoCobravel('rc')}${mesReq('rc')}
             AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao))`
      : `${whereRecorte} AND ${SQL_LOTE_COM_REQUISICAO_COBRAVEL}`;
    const valoresWhere = [...valores, ...valoresMes];

    // O total (sem LIMIT — o widget-resumo do Dashboard precisa da pendência
    // inteira, não só da página exibida na tabela) soma por LEFT JOIN + GROUP BY
    // num único passe, em vez de uma subconsulta correlacionada reexecutada por
    // lote: com milhares de lotes pendentes essa é a diferença entre uma consulta
    // e milhares delas a cada carregamento do Dashboard. A requisição não
    // faturável fica fora do JOIN, então não soma no valor do lote.
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.ValorLote), 0) AS ValorTotal
         FROM (
           SELECT l.IdLote, COALESCE(SUM(frp.ValorLiquido), 0) AS ValorLote
             FROM fatlote l
             LEFT JOIN requisicao r ON r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}
             LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
            WHERE ${where}
            GROUP BY l.IdLote
         ) t`,
      [...valoresMes, ...valoresWhere],
    );
    const registros = numero(contagem[0]?.n);
    const valorTotal = numero(contagem[0]?.ValorTotal);

    const [linhasNaoFaturaveis] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.CodEvento, ev.DesEvento,
              COUNT(DISTINCT r.IdRequisicao) AS Qtd, COALESCE(SUM(frp.ValorLiquido), 0) AS Valor
         FROM fatlote l
         JOIN requisicao r ON r.Lote = l.IdLote AND ${SQL_EVENTO_NAO_COBRAVEL}${mesReq('r')}
         JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
         LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
        WHERE ${whereRecorte}
        GROUP BY r.CodEvento, ev.DesEvento
        ORDER BY Valor DESC`,
      [...valoresMes, ...valores],
    );

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT l.IdLote, l.Status, l.IdFontePagadora,
              DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d') AS DtaCriacao,
              fp.NomFantasia, fp.RazaoSocial,
              (SELECT COUNT(*) FROM requisicao r
                WHERE r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}
                  AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)) AS QtdRequisicoes,
              (SELECT COALESCE(SUM(frp.ValorLiquido), 0)
                 FROM requisicao r
                 JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                WHERE r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}) AS Valor,
              ${SQL_RESUMO_EVENTO_FATUR} AS StatusFaturamentoResumoBruto
         FROM fatlote l
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora
        WHERE ${where}
        ORDER BY l.DtaCriacao ASC, l.IdLote ASC
        LIMIT ${limite} OFFSET ${deslocamento}`,
      [...valoresMes, ...valoresMes, ...valoresWhere],
    );

    return {
      lotes: linhas.map((linha) => normalizarLotePendencia(linha, rotulosEventoFatur)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        valorTotal,
        cutoff,
        naoFaturaveis: resumoNaoFaturaveis(linhasNaoFaturaveis),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cachePendencias, chave, resultado);
    return resultado;
  });
}

export interface RequisicaoPendencia {
  idRequisicao: number;
  codRequisicao: string | null;
  dtaSolicitacao: string | null;
  dtaFinalizacao: string | null;
  numGuiaConvenio: string | null;
  paciente: string | null;
  valor: number;
  /** Só preenchido no raro caso (~1,6% dos lotes pendentes, ver design doc) em que
   *  a requisição já tem RPS/NF individual lançado em fatrpsrequisicao/fatrps,
   *  mesmo o LOTE não tendo (fatlote.IdRPS nulo) — sinal pro operador conferir
   *  antes de cobrar de novo. */
  numeroRPS: number | null;
  nfeNumero: string | null;
  /** `requisicao.CodEventoFatur` — "Status Faturamento" do apLIS (`autStatusFat`),
   *  por REQUISIÇÃO. Ver `LotePendencia.statusFaturamento` para o resumo agregado
   *  por lote. */
  codEventoFatur: number | null;
  eventoFaturLabel: string | null;
  /** `requisicao.CodEvento` — status da requisição no fluxo do laboratório. */
  codEvento: number | null;
  eventoLabel: string | null;
  qtdTarefas: number;
  qtdTarefasAbertas: number;
  /** 'YYYY-MM-DD HH:MM' da primeira tarefa "Recebido no Faturamento"; nulo sem ela. */
  recebidoFaturamento: string | null;
}

export type DetalharLotePendenciaResultado =
  | { requisicoes: RequisicaoPendencia[] }
  | { erro: { status: number; mensagem: string } };

const cacheDetalhePendencia = new Map<string, EntradaCache<DetalharLotePendenciaResultado>>();

// `r.Lote = ? AND EXISTS (...)` repete o filtro de QtdRequisicoes em
// listarLotesPendentes de propósito: sem ele, uma requisição sem nenhuma linha em
// fatrequisicaoprocedimento apareceria aqui mas não entraria na contagem da
// listagem, e o número da coluna "Requisições" divergiria do que a expansão
// mostra — o mesmo cuidado que o comentário de SQL_LISTA (bdLab/lotes.ts) já documenta
// para a aba Faturas.
//
// `rps.DataCancelamento IS NULL` nas duas subconsultas de NF/RPS: um RPS
// cancelado não pode virar sinal de "já foi cobrado" — mostraria a badge verde
// numa requisição que ainda precisa ser faturada.
const SQL_DETALHE_PENDENCIA = `
  SELECT r.IdRequisicao, r.CodRequisicao,
         DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
         DATE_FORMAT(r.DtaFinalizacao, '%Y-%m-%d') AS DtaFinalizacao,
         r.NumGuiaConvenio, p.NomPaciente,
         COALESCE((SELECT SUM(frp.ValorLiquido) FROM fatrequisicaoprocedimento frp
                    WHERE frp.IdRequisicao = r.IdRequisicao), 0) AS Valor,
         (SELECT rps.NumeroRPS FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
           WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
           ORDER BY rps.DataEmissao DESC LIMIT 1) AS NumeroRPS,
         (SELECT rps.NFeNumero FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
           WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
           ORDER BY rps.DataEmissao DESC LIMIT 1) AS NFeNumero,
         r.CodEventoFatur, ef.DesEvento AS DesEventoFatur,
         r.CodEvento, ev.DesEvento, ${SQL_QTD_TAREFAS}
    FROM requisicao r
    LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
    LEFT JOIN eventofatur ef ON ef.CodEvento = r.CodEventoFatur
    LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
   WHERE r.Lote = ?
     AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)
   ORDER BY r.CodRequisicao`;

/** Requisições de um lote pendente, com a situação de NF individual quando existe
 *  (ver `RequisicaoPendencia.numeroRPS`/`nfeNumero`). Rota própria, separada de
 *  `detalharLote`: essa consulta não precisa dos procedimentos por requisição
 *  (só o total), e evita colocar 2 subconsultas novas na rota de Faturas, que já é
 *  usada por outras telas e tem seu tempo medido. */
export async function detalharLotePendencia(
  idLote: number,
  ignorarCache = false,
): Promise<DetalharLotePendenciaResultado> {
  const chave = `detalhePendencia|${idLote}`;
  const cacheHit = ignorarCache ? null : daCache(cacheDetalhePendencia, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('detalharLotePendencia', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_DETALHE_PENDENCIA, [idLote]);
    const requisicoes: RequisicaoPendencia[] = linhas.map((linha) => ({
      idRequisicao: numero(linha.IdRequisicao),
      codRequisicao: texto(linha.CodRequisicao),
      dtaSolicitacao: dataIso(linha.DtaSolicitacao),
      dtaFinalizacao: dataIso(linha.DtaFinalizacao),
      numGuiaConvenio: texto(linha.NumGuiaConvenio),
      paciente: texto(linha.NomPaciente),
      valor: numero(linha.Valor),
      numeroRPS: inteiroOuNulo(linha.NumeroRPS),
      nfeNumero: texto(linha.NFeNumero),
      codEventoFatur: inteiroOuNulo(linha.CodEventoFatur),
      eventoFaturLabel: texto(linha.DesEventoFatur),
      codEvento: inteiroOuNulo(linha.CodEvento),
      eventoLabel: texto(linha.DesEvento),
      qtdTarefas: numero(linha.QtdTarefas),
      qtdTarefasAbertas: numero(linha.QtdTarefasAbertas),
      recebidoFaturamento: texto(linha.DtaRecebidoFaturamento),
    }));
    return { requisicoes };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheDetalhePendencia, chave, resultado);
    return resultado;
  });
}
