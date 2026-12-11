// api/_lib/faturamento/bdLab.ts
// Fonte de dados da aba Faturamento → Faturas: o MySQL de backup do laboratório
// (mesmo banco de api/_lib/apoio/bdLab.ts, envs DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME).
//
// Por que não a API do apLIS: o comando `faturamentoLoteListar` devolve os
// procedimentos já AGREGADOS por lote, sem nenhum identificador de requisição, e o
// `requisicaoListar` ignora um filtro por lote. Não existe caminho na API que ligue
// lote → requisições. No banco esse elo é a coluna `requisicao.Lote`, o que permite
// a estrutura que a tela precisa: lote → requisições → procedimentos.
//
// Equivalência conferida contra a API real (lotes 6423 / 6427 / 6428): o `VlrLote` do
// apLIS é exatamente `SUM(fatrequisicaoprocedimento.ValorLiquido)` das requisições do
// lote — 9.320,79 / 3.729,91 / 3.588,65 nos dois lados. E `COUNT(fatlote)` de
// julho/2026 = 211, igual ao `registros` que a API devolvia.
//
// Peculiaridades do banco que motivam o código abaixo:
//   - DECIMAL volta como string ("9320.7900") no mysql2 → converter com Number();
//   - datas são DATETIME e o mysql2 as converte usando o fuso do processo; como o
//     Vercel roda em UTC e a máquina de dev em America/Sao_Paulo, o MESMO registro
//     viraria dias diferentes. Por isso todas as datas saem formatadas pelo próprio
//     MySQL (DATE_FORMAT → 'YYYY-MM-DD'), sem passar por Date;
//   - `ValorCobrado`/`ValorRecebido` são esparsos (só preenchem depois do retorno da
//     operadora); `ValorLiquido` é o que está sempre lá e é o que a API espelha;
//   - a NF/RPS mora em `fatrps`, ligada por `fatlote.IdRPS` (NÃO por `fatrps.IdLote`,
//     que veio nulo nos lotes conferidos). `IdPreFatura` está sempre nulo neste cliente;
//   - `fattabelaprocedimento` tem uma linha por (tabela de preço, código), então a
//     descrição do mesmo código varia conforme o convênio da requisição. A descrição
//     é lida pelo caminho do convênio, que é o que o apLIS também faz;
//   - o backup atrasa ~1 dia (maior DtaCriacao em 04/08 com hoje em 05/08), então
//     lotes abertos hoje ainda não aparecem. A tela avisa a data do dado mais recente.

import mysql from 'mysql2/promise';
import type { RequisicaoGlosaAplis } from './recursoGlosa.js';
import {
  comConexao,
  daCache,
  dadoAte,
  dataIso,
  doCache,
  inteiroOuNulo,
  numero,
  texto,
  type EntradaCache,
  type ParametroSql,
} from './bdLab/conexao.js';
import {
  chaveGlosaDemonstrativo,
  glosasDoDemonstrativo,
  type GlosaDemonstrativo,
} from './bdLab/glosa.js';
import type { LotesMeta } from './bdLab/lotes.js';
import {
  BLOCO_RECEBIDOS,
  escaparLike,
  like,
  MAX_BUSCA,
  SETOR_GLOSA_FATURAMENTO,
  SQL_JOIN_LOTE_RECURSO,
  SQL_REQUISICAO_GLOSADA,
  TAMANHO_PADRAO,
} from './bdLab/sql.js';

// O núcleo (conexão), o código da glosa, os pedaços de SQL compartilhados, o Status
// Faturamento e as consultas dos Comparativos, Indicadores, Pontuação do setor, Meta
// sugerida, Contas a Receber (recebidos, total das requisições e Pendências), lotes da
// aba Faturas, o que os títulos leem dos lotes e os lotes enviados no mês moram em ./bdLab/;
// reexportados aqui para que nenhum importador mude enquanto o arquivo é dividido
// (issues 17 a 21).
export { bdLabConfigurado, comConexao } from './bdLab/conexao.js';
export {
  calcularPendenciaProcedimento,
  glosasDasRequisicoes,
  procedimentoTemGlosa,
  resolverCodigoGlosa,
  type GlosaResolvida,
  type GlosasDasRequisicoesResultado,
} from './bdLab/glosa.js';
export {
  MAX_BUSCA,
  STATUS_ENVIADOS_PADRAO,
  STLOT_LABELS,
  TAMANHO_PADRAO,
} from './bdLab/sql.js';
export {
  type EventoFaturamento,
  listarEventosFaturamento,
  type StatusFaturamentoResumo,
} from './bdLab/statusFaturamento.js';
export {
  type ListarRecebidosMesParams,
  type ListarRecebidosMesResultado,
  listarRecebidosMes,
  type RecebidoLoteMes,
  type TotalRequisicoesPeriodo,
  type TotalRequisicoesResultado,
  totalRequisicoesDoPeriodo,
} from './bdLab/recebidos.js';
export {
  detalharLotePendencia,
  type DetalharLotePendenciaResultado,
  type ListarLotesPendentesParams,
  type ListarLotesPendentesResultado,
  listarLotesPendentes,
  type LotePendencia,
  type NaoFaturaveisResumo,
  type PendenciasMeta,
  type RequisicaoPendencia,
  STATUS_PENDENCIA,
} from './bdLab/pendencias.js';
export {
  type ListarParticularesPendentesParams,
  type ListarParticularesPendentesResultado,
  listarParticularesPendentes,
  type ParticularesPendentesMeta,
  type RequisicaoParticularPendencia,
} from './bdLab/pendenciasParticulares.js';
export {
  type ClinicaSemLoteResumo,
  type ListarRequisicoesSemLoteParams,
  type ListarRequisicoesSemLoteResultado,
  listarRequisicoesSemLote,
  type RequisicaoSemLotePendencia,
  type RequisicoesSemLoteMeta,
} from './bdLab/pendenciasSemLote.js';
export {
  type ConvenioEnvioResumo,
  listarEnviosPorConvenio,
  type ListarEnviosPorConvenioParams,
  type ListarEnviosPorConvenioResultado,
  listarGlosaPorMesSolicitacao,
  listarMarcosSla,
  type ListarMarcosSlaParams,
  type ListarMarcosSlaResultado,
  listarRequisicoesConversao,
  type ListarRequisicoesConversaoParams,
  type ListarRequisicoesConversaoResultado,
  listarVolumeEnvioMensal,
  type ListarVolumeEnvioMensalParams,
  type ListarVolumeEnvioMensalResultado,
} from './bdLab/comparativos.js';
export {
  type LinhasFaturadasResultado,
  listarLinhasFaturadas,
} from './bdLab/indicadores.js';
export {
  buscarUsuariosAplisAtivos,
  guiasSemLotePorConvenio,
  type GuiasSemLotePorConvenioResultado,
  recebidosComGlosaPorConvenio,
  type RecebidosComGlosaPorConvenioResultado,
  tarefasPendentesNoFimDoMes,
  type TarefasPendentesResultado,
  type UsuarioAplis,
  usuarioAplisAtivo,
  type UsuariosAplisResultado,
} from './bdLab/pontuacao.js';
export {
  type ElegiveisMensais,
  type ListarElegiveisParams,
  listarElegiveisPorMes,
  type ListarElegiveisResultado,
} from './bdLab/metaSugerida.js';
export {
  buscarLocaisOrigem,
  type BuscarLocaisOrigemResultado,
  type CobrancasTestesAplisResultado,
  detalharLote,
  type DetalharLoteResultado,
  detalharVariosLotes,
  type DetalharVariosResultado,
  type FontePagadora,
  type FontesPagadorasResultado,
  idLoteDaBusca,
  listarCobrancasTestesAplis,
  listarFontesPagadoras,
  listarLotes,
  listarLotesFechadosDesde,
  type ListarLotesFechadosResultado,
  type ListarLotesParams,
  type ListarLotesResultado,
  type LocalOrigemBusca,
  type LoteFaturamento,
  type LoteFechadoAplis,
  type LotesMeta,
  MAX_LOCAIS_ORIGEM,
  MAX_LOTES_TITULO,
  MAX_TAMANHO,
  type ProcedimentoRequisicao,
  protocoloEhData,
  type RequisicaoLote,
} from './bdLab/lotes.js';
export {
  dadosDosLotes,
  type DadosDosLotesResultado,
  type DadosLoteTitulo,
  type RecebidoLoteAplis,
  type RecebidoLoteNaData,
  recebidosDosLotes,
  type RecebidosDosLotesResultado,
  recebidosPorDataDosLotes,
  type RecebidosPorDataDosLotesResultado,
  responsaveisFechamento,
  type ResponsaveisFechamentoResultado,
  type SaldoLoteAplis,
  saldosAplisDosLotes,
  type SaldosAplisDosLotesResultado,
} from './bdLab/lotesTitulos.js';
export {
  listarLotesEnviadosDoMes,
  type ListarLotesEnviadosResultado,
  type LoteEnviadoAplis,
} from './bdLab/lotesEnviados.js';

// ============================================================================
// GLOSAS E RECURSOS — histórico do legado (aba "Histórico (apLIS)")
// ============================================================================
// Leitura ao vivo, mesmo padrão acima: nada é persistido no Supabase.
// Fonte da glosa: fatrequisicaoprocedimento.IdMotivoGlosa (não
// fatdemonstrativoguiaprocedimento — decisão registrada no design doc, a glosa
// lançada só na conciliação do demonstrativo de pagamento não aparece aqui).
// Ver docs/plans/faturamento/glosas-recursos-legado-design.md.
//
// `IdMotivoGlosa` sozinho NÃO basta: o catálogo `fatmotivoglosa` (motivos ANS)
// é reaproveitado pelo apLIS tanto pra glosa de fato (valor recusado pelo
// convênio) quanto pra estado de autorização ainda em análise (ex.
// "3051 DOCUMENTAÇÃO EM ANÁLISE" com DesMotivoGlosa "400 | Em Analise |
// Procedimento necessita analise PDMA" — feedback do setor, 24/08).
//
// Regra confirmada com o cliente (24/08, pós-feedback): só conta como glosa a
// requisição de um lote com `fatlote.Status` (STLOT) = 3 Faturado — literal,
// não os demais status "já enviado" (4 Recebido, 6 Exportado TOTVS, 7
// Recebido - parcial). Cogitado e descartado usar os 4 status de "já
// enviado" (manteria ~25 mil linhas em vez de ~2.699), mas o cliente foi
// explícito: só o 3.

export interface GlosaRequisicaoLegado {
  idRequisicaoProcedimento: number;
  idRequisicao: number;
  codRequisicao: string | null;
  numGuiaConvenio: string | null;
  paciente: string | null;
  dtaSolicitacao: string | null;
  procedimentoCodigo: string | null;
  procedimentoDescricao: string | null;
  valor: number;
  idMotivoGlosa: number | null;
  /** Código oficial do catálogo `fatmotivoglosa` (ex.: código ANS). */
  motivoCodigo: number | null;
  /** Descrição do catálogo — complementar a `desMotivoGlosa`, não redundante:
   *  ver achado da seção 2 do design doc. */
  motivoDescricao: string | null;
  /** Texto lançado na própria requisição, geralmente mais operacional/específico. */
  desMotivoGlosa: string | null;
  /** Código de glosa do demonstrativo de pagamento do convênio (`CodGlosa`) — o
   *  código que a operadora de fato devolveu; pode diferir do catálogo acima.
   *  Vários separados por vírgula quando reimportações divergem. */
  codigoDemonstrativo: string | null;
  /** Valor glosado segundo o demonstrativo do convênio; null sem demonstrativo
   *  (`valor` acima é o valor COBRADO do procedimento, não o glosado). */
  valorGlosado: number | null;
  fontePagadora: { id: number | null; nome: string | null };
}

export interface ListarGlosasLegadoParams {
  periodoIni: string;
  periodoFim: string;
  fontePagadoraId?: number;
  pagina?: number;
  tamanho?: number;
  busca?: string;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só glosas de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhuma. */
  fontesConsideradas?: number[];
}

export type ListarGlosasLegadoResultado =
  | { glosas: GlosaRequisicaoLegado[]; meta: LotesMeta }
  | { erro: { status: number; mensagem: string } };

const cacheGlosasLegado = new Map<string, EntradaCache<ListarGlosasLegadoResultado>>();

function chaveGlosasLegado(params: ListarGlosasLegadoParams): string {
  return `glosasLegado|${params.periodoIni}|${params.periodoFim}|${params.fontePagadoraId ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

/** Mesmo raciocínio de `filtroLotes`: sem EXISTS aqui porque paciente/fonte pagadora
 *  já entram por LEFT JOIN 1:1 (um CodPaciente/IdFontePagadora só casa uma linha),
 *  diferente de fatlote onde a busca precisa varrer requisições por fora. */
function filtroGlosasLegado(
  params: ListarGlosasLegadoParams,
): { where: string; valores: ParametroSql[] } {
  const condicoes: string[] = [
    'frp.IdMotivoGlosa IS NOT NULL',
    // Só lotes no status Faturado contam como glosa. Ver comentário no topo
    // da seção.
    'fl.Status = 3',
  ];
  const valores: ParametroSql[] = [];

  condicoes.push('r.DtaSolicitacao >= ?');
  valores.push(`${params.periodoIni} 00:00:00`);
  condicoes.push('r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)');
  valores.push(`${params.periodoFim} 00:00:00`);

  if (params.fontePagadoraId !== undefined) {
    condicoes.push('r.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }
  if (params.fontesConsideradas !== undefined) {
    if (params.fontesConsideradas.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
      valores.push(...params.fontesConsideradas);
    }
  }
  if (params.busca !== undefined && params.busca.trim() !== '') {
    const termo = escaparLike(params.busca.trim().slice(0, MAX_BUSCA));
    // Mesmas colunas exibidas na tabela do Histórico — fonte pagadora, procedimento e
    // motivo entram aqui porque cp/tp/fmg/fi já são LEFT JOIN 1:1 (ver comentário acima
    // da função), tanto na listagem quanto na contagem.
    const likeBusca = [
      like('p.NomPaciente'),
      like('r.CodRequisicao'),
      like('r.NumGuiaConvenio'),
      like('fi.NomFantasia'),
      like('fi.RazaoSocial'),
      like('tp.Codigo'),
      like('tp.Descricao'),
      like('fmg.Descricao'),
      like('frp.DesMotivoGlosa'),
    ];
    valores.push(...likeBusca.map(() => termo));
    condicoes.push(`(${likeBusca.join(' OR ')})`);
  }

  return { where: condicoes.join(' AND '), valores };
}

const SQL_LISTA_GLOSAS_LEGADO = `
  SELECT frp.IdRequisicaoProcedimento, r.IdRequisicao, r.CodRequisicao,
         r.NumGuiaConvenio, p.NomPaciente,
         DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
         tp.Codigo AS ProcCodigo, tp.Descricao AS ProcDescricao,
         frp.ValorLiquido,
         frp.IdMotivoGlosa, frp.DesMotivoGlosa,
         fmg.Codigo AS MotivoCodigo, fmg.Descricao AS MotivoDescricao,
         r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial
    FROM requisicao r
    JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
    JOIN fatlote fl ON fl.IdLote = r.Lote
    LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
   WHERE %WHERE%
   ORDER BY r.DtaSolicitacao DESC, frp.IdRequisicaoProcedimento DESC
   LIMIT %LIMIT% OFFSET %OFFSET%`;

function normalizarGlosaLegado(
  linha: mysql.RowDataPacket,
  demonstrativo: Map<string, GlosaDemonstrativo>,
): GlosaRequisicaoLegado {
  return {
    idRequisicaoProcedimento: numero(linha.IdRequisicaoProcedimento),
    idRequisicao: numero(linha.IdRequisicao),
    codRequisicao: texto(linha.CodRequisicao),
    numGuiaConvenio: texto(linha.NumGuiaConvenio),
    paciente: texto(linha.NomPaciente),
    dtaSolicitacao: dataIso(linha.DtaSolicitacao),
    procedimentoCodigo: texto(linha.ProcCodigo),
    procedimentoDescricao: texto(linha.ProcDescricao),
    valor: numero(linha.ValorLiquido),
    idMotivoGlosa: inteiroOuNulo(linha.IdMotivoGlosa),
    motivoCodigo: inteiroOuNulo(linha.MotivoCodigo),
    motivoDescricao: texto(linha.MotivoDescricao),
    desMotivoGlosa: texto(linha.DesMotivoGlosa),
    ...(() => {
      const glosa = demonstrativo.get(chaveGlosaDemonstrativo(numero(linha.IdRequisicao), texto(linha.ProcCodigo)));
      return { codigoDemonstrativo: glosa?.codigos ?? null, valorGlosado: glosa?.valor ?? null };
    })(),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
    },
  };
}

/**
 * Glosas do legado (fatrequisicaoprocedimento com IdMotivoGlosa preenchido),
 * paginadas por período. Período obrigatório: sem ele a consulta varreria as
 * 23 mil linhas com motivo de glosa preenchido (ver risco 3 do design doc).
 */
export async function listarGlosasLegado(
  params: ListarGlosasLegadoParams,
): Promise<ListarGlosasLegadoResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;
  const { where, valores } = filtroGlosasLegado(params);

  const chave = chaveGlosasLegado(params);
  const temBusca = Boolean(params.busca?.trim());
  const cacheHit = params.ignorarCache ? null : daCache(cacheGlosasLegado, chave, temBusca);
  if (cacheHit) return cacheHit;

  return comConexao('listarGlosasLegado', async (conn) => {
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n
         FROM requisicao r
         JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
         JOIN fatlote fl ON fl.IdLote = r.Lote
         LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
         LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
         LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
         LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
         LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
        WHERE ${where}`,
      valores,
    );
    const registros = numero(contagem[0]?.n);

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA_GLOSAS_LEGADO
        .replace('%WHERE%', where)
        .replace('%LIMIT%', String(limite))
        .replace('%OFFSET%', String(deslocamento)),
      valores,
    );

    const demonstrativo = await glosasDoDemonstrativo(
      conn,
      linhas.map((linha) => numero(linha.IdRequisicao)),
    );


    return {
      glosas: linhas.map((linha) => normalizarGlosaLegado(linha, demonstrativo)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao'),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheGlosasLegado, chave, resultado);
    return resultado;
  });
}

// --- Lotes de recurso (fatloterecurso) — seção própria, sem período obrigatório ---

export interface ProcedimentoRecursoLegado {
  idProcedimento: number;
  idRequisicao: number;
  numGuia: string | null;
  valorRecurso: number;
  idMotivoGlosa: number | null;
  motivoDescricao: string | null;
  justificativa: string | null;
}

/**
 * `statusLabel` não deriva do código cru: não há tabela de label conhecida para
 * `fatloterecurso.Status` (risco 1 do design doc). Deriva das colunas de data.
 */
function statusLabelRecurso(linha: mysql.RowDataPacket): string {
  if (texto(linha.DtaCancelamento)) return 'Cancelado';
  if (texto(linha.DtaFinalizacao)) return 'Finalizado';
  if (texto(linha.DtaEnvio)) return 'Enviado';
  return 'Criado';
}

export interface LoteRecursoLegado {
  idLoteRecurso: number;
  status: number;
  statusLabel: string;
  dtaCriacao: string | null;
  dtaEnvio: string | null;
  dtaFinalizacao: string | null;
  dtaCancelamento: string | null;
  protocolo: string | null;
  protocoloRecursado: string | null;
  fontePagadora: { id: number | null; nome: string | null };
  valorTotal: number;
  qtdProcedimentos: number;
}

export interface ListarRecursosLegadoParams {
  status?: number;
  fontePagadoraId?: number;
  busca?: string;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só recursos de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhum. */
  fontesConsideradas?: number[];
}

export type ListarRecursosLegadoResultado =
  | { recursos: LoteRecursoLegado[]; meta: LotesMeta }
  | { erro: { status: number; mensagem: string } };

export type DetalharRecursoLegadoResultado =
  | { procedimentos: ProcedimentoRecursoLegado[] }
  | { erro: { status: number; mensagem: string } };

const cacheRecursosLegado = new Map<string, EntradaCache<ListarRecursosLegadoResultado>>();
const cacheDetalheRecurso = new Map<string, EntradaCache<DetalharRecursoLegadoResultado>>();

function chaveRecursosLegado(params: ListarRecursosLegadoParams): string {
  return `recursosLegado|${params.status ?? ''}|${params.fontePagadoraId ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

function filtroRecursosLegado(
  params: ListarRecursosLegadoParams,
): { where: string; valores: ParametroSql[] } {
  const condicoes: string[] = ['1=1'];
  const valores: ParametroSql[] = [];

  if (params.status !== undefined) {
    condicoes.push('lr.Status = ?');
    valores.push(params.status);
  }
  if (params.fontePagadoraId !== undefined) {
    condicoes.push('lr.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }
  if (params.fontesConsideradas !== undefined) {
    if (params.fontesConsideradas.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`lr.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
      valores.push(...params.fontesConsideradas);
    }
  }
  if (params.busca !== undefined && params.busca.trim() !== '') {
    const termo = escaparLike(params.busca.trim().slice(0, MAX_BUSCA));
    const likeBusca: string[] = [];
    const adiciona = (sql: string): void => {
      likeBusca.push(sql);
      valores.push(termo);
    };
    adiciona(like('CAST(lr.IdLoteRecurso AS CHAR)'));
    adiciona(like('lr.Protocolo'));
    adiciona(like('lr.ProtocoloRecursado'));
    adiciona(like('fi.NomFantasia'));
    adiciona(like('fi.RazaoSocial'));
    adiciona(`EXISTS (SELECT 1 FROM fatloterecursoprocedimento lrpb
                       WHERE lrpb.IdLoteRecurso = lr.IdLoteRecurso AND ${like('lrpb.NumGuia')})`);
    condicoes.push(`(${likeBusca.join(' OR ')})`);
  }

  return { where: condicoes.join(' AND '), valores };
}

const SQL_LISTA_RECURSOS_LEGADO = `
  SELECT lr.IdLoteRecurso, lr.Status,
         DATE_FORMAT(lr.DtaCriacao,      '%Y-%m-%d') AS DtaCriacao,
         DATE_FORMAT(lr.DtaEnvio,        '%Y-%m-%d') AS DtaEnvio,
         DATE_FORMAT(lr.DtaFinalizacao,  '%Y-%m-%d') AS DtaFinalizacao,
         DATE_FORMAT(lr.DtaCancelamento, '%Y-%m-%d') AS DtaCancelamento,
         lr.Protocolo, lr.ProtocoloRecursado,
         lr.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial,
         (SELECT COUNT(*) FROM fatloterecursoprocedimento lrp
           WHERE lrp.IdLoteRecurso = lr.IdLoteRecurso) AS QtdProcedimentos,
         (SELECT COALESCE(SUM(lrp.VlrRecurso), 0) FROM fatloterecursoprocedimento lrp
           WHERE lrp.IdLoteRecurso = lr.IdLoteRecurso) AS ValorTotal
    FROM fatloterecurso lr
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
   WHERE %WHERE%
   ORDER BY lr.DtaCriacao DESC, lr.IdLoteRecurso DESC
   LIMIT %LIMIT% OFFSET %OFFSET%`;

function normalizarRecursoLegado(linha: mysql.RowDataPacket): LoteRecursoLegado {
  const status = inteiroOuNulo(linha.Status) ?? 0;
  return {
    idLoteRecurso: numero(linha.IdLoteRecurso),
    status,
    statusLabel: statusLabelRecurso(linha),
    dtaCriacao: dataIso(linha.DtaCriacao),
    dtaEnvio: dataIso(linha.DtaEnvio),
    dtaFinalizacao: dataIso(linha.DtaFinalizacao),
    dtaCancelamento: dataIso(linha.DtaCancelamento),
    protocolo: texto(linha.Protocolo),
    protocoloRecursado: texto(linha.ProtocoloRecursado),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
    },
    valorTotal: numero(linha.ValorTotal),
    qtdProcedimentos: numero(linha.QtdProcedimentos),
  };
}

/**
 * Lotes de recurso (fatloterecurso). Só 425 linhas no total (levantamento do
 * design doc) — não precisa de período obrigatório como as glosas.
 */
export async function listarRecursosLegado(
  params: ListarRecursosLegadoParams,
): Promise<ListarRecursosLegadoResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;
  const { where, valores } = filtroRecursosLegado(params);

  const chave = chaveRecursosLegado(params);
  const temBusca = Boolean(params.busca?.trim());
  const cacheHit = params.ignorarCache ? null : daCache(cacheRecursosLegado, chave, temBusca);
  if (cacheHit) return cacheHit;

  return comConexao('listarRecursosLegado', async (conn) => {
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n
         FROM fatloterecurso lr
         LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
        WHERE ${where}`,
      valores,
    );
    const registros = numero(contagem[0]?.n);

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA_RECURSOS_LEGADO
        .replace('%WHERE%', where)
        .replace('%LIMIT%', String(limite))
        .replace('%OFFSET%', String(deslocamento)),
      valores,
    );


    return {
      recursos: linhas.map(normalizarRecursoLegado),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        dadoAte: await dadoAte(conn, 'fatloterecurso', 'DtaCriacao'),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheRecursosLegado, chave, resultado);
    return resultado;
  });
}

const SQL_DETALHE_RECURSO = `
  SELECT lrp.IdProcedimento, lrp.IdRequisicao, lrp.NumGuia, lrp.VlrRecurso,
         lrp.IdMotivoGlosa, fmg.Descricao AS MotivoDescricao, lrp.Justificativa
    FROM fatloterecursoprocedimento lrp
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = lrp.IdMotivoGlosa
   WHERE lrp.IdLoteRecurso = ?
   ORDER BY lrp.IdProcedimento`;

/** Procedimentos de um lote de recurso, sob demanda ao expandir a linha —
 *  mesmo padrão de `detalharLote`. */
export async function detalharRecursoLegado(
  idLoteRecurso: number,
  ignorarCache = false,
): Promise<DetalharRecursoLegadoResultado> {
  const chave = `detalheRecurso|${idLoteRecurso}`;
  const cacheHit = ignorarCache ? null : daCache(cacheDetalheRecurso, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('detalharRecursoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_DETALHE_RECURSO, [idLoteRecurso]);

    const procedimentos: ProcedimentoRecursoLegado[] = linhas.map((linha) => ({
      idProcedimento: numero(linha.IdProcedimento),
      idRequisicao: numero(linha.IdRequisicao),
      numGuia: texto(linha.NumGuia),
      valorRecurso: numero(linha.VlrRecurso),
      idMotivoGlosa: inteiroOuNulo(linha.IdMotivoGlosa),
      motivoDescricao: texto(linha.MotivoDescricao),
      justificativa: texto(linha.Justificativa),
    }));

    return { procedimentos };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheDetalheRecurso, chave, resultado);
    return resultado;
  });
}

// --- Foto de glosas e recursos (.scratch/glosas-recursos-dashboard/spec.md) ---
// A sincronização da tela Glosas e Recursos lê aqui as requisições glosadas ou
// recursadas de um mês de faturamento e os lotes de recurso delas. Regra de
// negócio (glosa fixada etc.) fica em recursoGlosa.ts.

/** Requisição glosada ou recursada, como entra na foto do FlowLab. */
export interface RequisicaoGlosaRecursoAplis extends RequisicaoGlosaAplis {
  idRequisicao: number;
  codRequisicao: string | null;
  numGuia: string | null;
  paciente: string | null;
  /** Lote de faturamento original (`requisicao.Lote`). */
  idLoteFaturamento: number;
  /** `fatlote.Protocolo` do lote de faturamento original. */
  protocoloLoteFaturamento: string | null;
  /** YYYY-MM do fechamento (`fatlote.DtaFechamento`; sem ele, `DtaCriacao`) do lote de faturamento original. */
  competencia: string;
  fontePagadora: { id: number | null; nome: string | null };
  /** Lote de recurso mais recente da requisição; null fora de lote. */
  idLoteRecurso: number | null;
  /** YYYY-MM-DD do último `DtaRecebido` dos procedimentos: a data da glosa; null sem retorno. */
  dataRecebimento: string | null;
  /** Procedimentos glosados ('código descrição'), sem repetição. */
  procedimentos: string[];
  /** Motivos de glosa do catálogo `fatmotivoglosa` ('código descrição'), sem repetição. */
  motivos: string[];
}

/** Lote de recurso (`fatloterecurso`) de alguma requisição da foto. */
export interface LoteRecursoAplis {
  idLoteRecurso: number;
  status: number;
  statusLabel: string;
  /** `fatloterecurso.Protocolo`: protocolo do recurso na operadora. */
  protocolo: string | null;
  /** `fatloterecurso.ProtocoloRecursado`: protocolo do faturamento recorrido. */
  protocoloFaturamento: string | null;
  fontePagadora: { id: number | null; nome: string | null };
  dtaCriacao: string | null;
  dtaEnvio: string | null;
  dtaFinalizacao: string | null;
  dtaCancelamento: string | null;
}

export interface GlosasRecursosDoPeriodoParams {
  /** YYYY-MM do lote de faturamento original. */
  competencia: string;
  fontePagadoraId?: number;
}

export type GlosasRecursosDoPeriodoResultado =
  | { requisicoes: RequisicaoGlosaRecursoAplis[]; lotesRecurso: LoteRecursoAplis[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

// Mês de faturamento da foto: o fechamento do lote, como a emissão do título
// (lote criado em 31/12/2025 e fechado em 12/01/2026 — 4799 — é de janeiro e
// cai nos meses que a rotina diária sincroniza). Lote sem fechamento fica na criação.
const SQL_MES_FATURAMENTO = 'COALESCE(l.DtaFechamento, l.DtaCriacao)';

const SQL_REQUISICOES_GLOSA_RECURSO = `
  SELECT r.IdRequisicao, r.CodRequisicao, r.NumGuiaConvenio, pa.NomPaciente,
         r.Lote, l.Protocolo AS ProtocoloLote, DATE_FORMAT(${SQL_MES_FATURAMENTO}, '%Y-%m') AS Competencia,
         r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial, r.CodEventoFatur,
         SUM(p.ValorLiquido) AS Liquido, SUM(COALESCE(p.ValorRecebido, 0)) AS Recebido,
         DATE_FORMAT(MAX(p.DtaRecebido), '%Y-%m-%d') AS DtaRecebido
    FROM requisicao r
    JOIN fatlote l ON l.IdLote = r.Lote
    JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao${SQL_JOIN_LOTE_RECURSO}
    LEFT JOIN paciente pa ON pa.CodPaciente = r.CodPaciente
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
   WHERE %WHERE%
   GROUP BY r.IdRequisicao, r.CodRequisicao, r.NumGuiaConvenio, pa.NomPaciente, r.Lote, l.Protocolo,
            l.DtaCriacao, l.DtaFechamento, r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial, r.CodEventoFatur`;

// Procedimento glosado: com motivo de glosa ou recebido abaixo do líquido
// (o recurso pago sobrescreve o recebido, mas o motivo fica).
const SQL_PROCEDIMENTOS_GLOSADOS = `
  SELECT DISTINCT p.IdRequisicao, tp.Codigo AS ProcCodigo, tp.Descricao AS ProcDescricao,
         fmg.Codigo AS MotivoCodigo, fmg.Descricao AS MotivoDescricao
    FROM fatrequisicaoprocedimento p
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = p.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = p.IdMotivoGlosa
   WHERE p.IdRequisicao IN (%IDS%)
     AND (p.IdMotivoGlosa IS NOT NULL OR COALESCE(p.ValorRecebido, 0) < p.ValorLiquido)
   ORDER BY p.IdRequisicao, tp.Codigo`;

/** 'código descrição', sem as partes vazias; null se nenhuma. */
function codigoEDescricao(codigo: unknown, descricao: unknown): string | null {
  const partes = [texto(codigo), texto(descricao)].filter((p): p is string => p !== null);
  return partes.length > 0 ? partes.join(' ') : null;
}

/**
 * Requisições do mês de faturamento (fechamento do lote original — SQL_MES_FATURAMENTO)
 * nos status de glosa/recurso, ou presentes em algum lote de recurso criado a
 * partir do lote de faturamento atual, e os
 * lotes de recurso delas. Requisição em mais de um lote de recurso (32 em
 * 23/10/2026: 1º e 2º recurso) fica com o mais recente, e o recursado é o
 * desse lote. Sem cache: o "Atualizar" quer o estado da réplica agora.
 */
export async function glosasRecursosDoPeriodo(
  params: GlosasRecursosDoPeriodoParams,
): Promise<GlosasRecursosDoPeriodoResultado> {
  const condicoes = [
    `${SQL_MES_FATURAMENTO} >= ?`,
    `${SQL_MES_FATURAMENTO} < DATE_ADD(?, INTERVAL 1 MONTH)`,
    SQL_REQUISICAO_GLOSADA,
  ];
  const inicio = `${params.competencia}-01 00:00:00`;
  const valores: ParametroSql[] = [inicio, inicio];
  if (params.fontePagadoraId !== undefined) {
    condicoes.push('r.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }

  return comConexao('glosasRecursosDoPeriodo', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_REQUISICOES_GLOSA_RECURSO.replace('%WHERE%', condicoes.join(' AND ')),
      valores,
    );
    const ids = linhas.map((linha) => numero(linha.IdRequisicao));

    // Recursado por requisição × lote de recurso; fica o lote mais recente. Só
    // conta lote de recurso do faturamento atual (ver SQL_REQUISICOES_GLOSA_RECURSO).
    const recurso = new Map<number, { idLoteRecurso: number; recursado: number }>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT lrp.IdRequisicao, lrp.IdLoteRecurso, SUM(COALESCE(lrp.VlrRecurso, 0)) AS Recursado
           FROM fatloterecursoprocedimento lrp
           JOIN fatloterecurso lrc ON lrc.IdLoteRecurso = lrp.IdLoteRecurso
           JOIN requisicao r ON r.IdRequisicao = lrp.IdRequisicao
           JOIN fatlote l ON l.IdLote = r.Lote
          WHERE lrp.IdRequisicao IN (${bloco.map(() => '?').join(', ')})
            AND lrc.DtaCriacao >= DATE(l.DtaCriacao)
          GROUP BY lrp.IdRequisicao, lrp.IdLoteRecurso`,
        bloco,
      );
      for (const item of itens) {
        const idRequisicao = numero(item.IdRequisicao);
        const idLoteRecurso = numero(item.IdLoteRecurso);
        const atual = recurso.get(idRequisicao);
        if (!atual || idLoteRecurso > atual.idLoteRecurso) {
          recurso.set(idRequisicao, { idLoteRecurso, recursado: numero(item.Recursado) });
        }
      }
    }

    const glosados = new Map<number, { procedimentos: Set<string>; motivos: Set<string> }>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        SQL_PROCEDIMENTOS_GLOSADOS.replace('%IDS%', bloco.map(() => '?').join(', ')),
        bloco,
      );
      for (const item of itens) {
        const idRequisicao = numero(item.IdRequisicao);
        const daRequisicao = glosados.get(idRequisicao) ?? { procedimentos: new Set<string>(), motivos: new Set<string>() };
        const procedimento = codigoEDescricao(item.ProcCodigo, item.ProcDescricao);
        const motivo = codigoEDescricao(item.MotivoCodigo, item.MotivoDescricao);
        if (procedimento) daRequisicao.procedimentos.add(procedimento);
        if (motivo) daRequisicao.motivos.add(motivo);
        glosados.set(idRequisicao, daRequisicao);
      }
    }

    const idsLoteRecurso = [...new Set([...recurso.values()].map((r) => r.idLoteRecurso))];
    const lotesRecurso: LoteRecursoAplis[] = [];
    for (let i = 0; i < idsLoteRecurso.length; i += BLOCO_RECEBIDOS) {
      const bloco = idsLoteRecurso.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT lr.IdLoteRecurso, lr.Status, lr.Protocolo, lr.ProtocoloRecursado,
                lr.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial,
                DATE_FORMAT(lr.DtaCriacao,      '%Y-%m-%d') AS DtaCriacao,
                DATE_FORMAT(lr.DtaEnvio,        '%Y-%m-%d') AS DtaEnvio,
                DATE_FORMAT(lr.DtaFinalizacao,  '%Y-%m-%d') AS DtaFinalizacao,
                DATE_FORMAT(lr.DtaCancelamento, '%Y-%m-%d') AS DtaCancelamento
           FROM fatloterecurso lr
           LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
          WHERE lr.IdLoteRecurso IN (${bloco.map(() => '?').join(', ')})`,
        bloco,
      );
      for (const item of itens) {
        lotesRecurso.push({
          idLoteRecurso: numero(item.IdLoteRecurso),
          status: inteiroOuNulo(item.Status) ?? 0,
          statusLabel: statusLabelRecurso(item),
          protocolo: texto(item.Protocolo),
          protocoloFaturamento: texto(item.ProtocoloRecursado),
          fontePagadora: {
            id: inteiroOuNulo(item.IdFontePagadora),
            nome: texto(item.NomFantasia) ?? texto(item.RazaoSocial),
          },
          dtaCriacao: dataIso(item.DtaCriacao),
          dtaEnvio: dataIso(item.DtaEnvio),
          dtaFinalizacao: dataIso(item.DtaFinalizacao),
          dtaCancelamento: dataIso(item.DtaCancelamento),
        });
      }
    }

    // Lote de recurso apontado mas ausente em fatloterecurso: a requisição fica
    // fora de lote, senão a foto quebraria a chave estrangeira.
    const lotesLidos = new Set(lotesRecurso.map((l) => l.idLoteRecurso));
    const requisicoes: RequisicaoGlosaRecursoAplis[] = linhas.map((linha) => {
      const idRequisicao = numero(linha.IdRequisicao);
      const candidato = recurso.get(idRequisicao);
      const doRecurso = candidato && lotesLidos.has(candidato.idLoteRecurso) ? candidato : undefined;
      return {
        idRequisicao,
        codRequisicao: texto(linha.CodRequisicao),
        numGuia: texto(linha.NumGuiaConvenio),
        paciente: texto(linha.NomPaciente),
        idLoteFaturamento: numero(linha.Lote),
        protocoloLoteFaturamento: texto(linha.ProtocoloLote),
        competencia: texto(linha.Competencia) ?? params.competencia,
        fontePagadora: {
          id: inteiroOuNulo(linha.IdFontePagadora),
          nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        },
        status: inteiroOuNulo(linha.CodEventoFatur),
        liquido: numero(linha.Liquido),
        recebido: numero(linha.Recebido),
        idLoteRecurso: doRecurso?.idLoteRecurso ?? null,
        recursado: doRecurso?.recursado ?? null,
        dataRecebimento: dataIso(linha.DtaRecebido),
        procedimentos: [...(glosados.get(idRequisicao)?.procedimentos ?? [])],
        motivos: [...(glosados.get(idRequisicao)?.motivos ?? [])],
      };
    });

    return { requisicoes, lotesRecurso, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/**
 * Das requisições pedidas, as que ainda são glosadas no apLIS em QUALQUER mês
 * (mesma regra da foto, SQL_REQUISICAO_GLOSADA, sem o filtro de período). A
 * sincronização usa para separar a requisição que saiu da glosa (some da foto)
 * da que só mudou de mês (fica, com a glosa fixada, até o mês novo sincronizar).
 */
export async function requisicoesAindaGlosadas(
  ids: number[],
): Promise<Set<number> | { erro: { status: number; mensagem: string } }> {
  if (ids.length === 0) return new Set();
  return comConexao('requisicoesAindaGlosadas', async (conn) => {
    const glosadas = new Set<number>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT r.IdRequisicao
           FROM requisicao r
           JOIN fatlote l ON l.IdLote = r.Lote${SQL_JOIN_LOTE_RECURSO}
          WHERE r.IdRequisicao IN (${bloco.map(() => '?').join(', ')})
            AND ${SQL_REQUISICAO_GLOSADA}`,
        bloco,
      );
      for (const linha of linhas) glosadas.add(numero(linha.IdRequisicao));
    }
    return glosadas;
  });
}

/** Procedimento da requisição no lote de recurso, com o que foi argumentado. */
export interface JustificativaRecursoAplis {
  idProcedimento: number;
  /** Código + descrição do procedimento na tabela do convênio. */
  procedimento: string | null;
  valorRecurso: number;
  motivoGlosa: string | null;
  justificativa: string | null;
}

/** Tarefa do apLIS da requisição direcionada ao setor GLOSA - FATURAMENTO. */
export interface ObservacaoRecursoAplis {
  codTarefa: number;
  /** 'YYYY-MM-DD HH:MM' no horário do laboratório. */
  data: string | null;
  tipo: string | null;
  remetente: string | null;
  mensagem: string | null;
  concluida: boolean;
  obsConclusao: string | null;
}

export type DetalheRecursoRequisicaoResultado =
  | { justificativas: JustificativaRecursoAplis[]; observacoes: ObservacaoRecursoAplis[] }
  | { erro: { status: number; mensagem: string } };

const SQL_JUSTIFICATIVAS_RECURSO = `
  SELECT lrp.IdProcedimento, lrp.VlrRecurso, lrp.Justificativa,
         tp.Codigo, tp.Descricao, fmg.Descricao AS MotivoDescricao
    FROM fatloterecursoprocedimento lrp
    LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicaoProcedimento = lrp.IdRequisicaoProcedimento
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = lrp.IdMotivoGlosa
   WHERE lrp.IdLoteRecurso = ? AND lrp.IdRequisicao = ?
   ORDER BY lrp.IdProcedimento`;

const SQL_OBSERVACOES_RECURSO = `
  SELECT t.CodTarefa, DATE_FORMAT(t.DtaInclusao, '%Y-%m-%d %H:%i') AS DtaInclusao,
         tt.DesTarefaTipo, u.NomUsuario, t.MsgTarefa, t.Concluido, t.ObsConclusao
    FROM tarefa t
    LEFT JOIN tarefatipo tt ON tt.CodTarefaTipo = t.CodTarefaTipo
    LEFT JOIN autusuario u ON u.IdUsuario = t.IdRemetente
   WHERE t.IdRequisicao = ? AND t.CodSetor = ?
   ORDER BY t.DtaInclusao DESC, t.CodTarefa DESC`;

/**
 * Justificativa (procedimentos da requisição no lote de recurso) e
 * observações (tarefas do setor GLOSA - FATURAMENTO) do card "Detalhes do
 * recurso". Sem lote de recurso, a justificativa vem vazia. Sem cache: são
 * poucas linhas por requisição.
 */
export async function detalheRecursoRequisicao(
  idRequisicao: number,
  idLoteRecurso: number | null,
): Promise<DetalheRecursoRequisicaoResultado> {
  return comConexao('detalheRecursoRequisicao', async (conn) => {
    const [linhasJustificativa] = idLoteRecurso === null
      ? [[] as mysql.RowDataPacket[]]
      : await conn.execute<mysql.RowDataPacket[]>(SQL_JUSTIFICATIVAS_RECURSO, [idLoteRecurso, idRequisicao]);
    const [linhasTarefa] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_OBSERVACOES_RECURSO,
      [idRequisicao, SETOR_GLOSA_FATURAMENTO],
    );

    return {
      justificativas: linhasJustificativa.map((linha) => {
        const codigo = texto(linha.Codigo);
        const descricao = texto(linha.Descricao);
        return {
          idProcedimento: numero(linha.IdProcedimento),
          procedimento: [codigo, descricao].filter(Boolean).join(' – ') || null,
          valorRecurso: numero(linha.VlrRecurso),
          motivoGlosa: texto(linha.MotivoDescricao),
          justificativa: texto(linha.Justificativa),
        };
      }),
      observacoes: linhasTarefa.map((linha) => ({
        codTarefa: numero(linha.CodTarefa),
        data: texto(linha.DtaInclusao),
        tipo: texto(linha.DesTarefaTipo),
        remetente: texto(linha.NomUsuario),
        mensagem: textoDaMensagemTarefa(texto(linha.MsgTarefa)),
        concluida: numero(linha.Concluido) === 1,
        obsConclusao: textoDaMensagemTarefa(texto(linha.ObsConclusao)),
      })),
    };
  });
}

// --- Tarefas da requisição (modal do ícone de tarefas da aba Pendências) ---
// Todas as tarefas do apLIS da requisição, de qualquer setor. A maioria vai
// para um USUÁRIO (`IdDestinatario`), não para um setor (`CodSetor` vem nulo em
// ~99,8% das linhas, conferido em 27/10/2026), por isso o "Para" cai no setor
// e, sem ele, no usuário destinatário.

/** Tarefa do apLIS de uma requisição, em texto puro. */
export interface TarefaRequisicaoAplis {
  codTarefa: number;
  /** 'YYYY-MM-DD HH:MM' no horário do laboratório. */
  data: string | null;
  tipo: string | null;
  remetente: string | null;
  /** Setor de destino ou, sem setor, o usuário destinatário. */
  destino: string | null;
  mensagem: string | null;
  concluida: boolean;
  /** 'YYYY-MM-DD HH:MM'. */
  dataConclusao: string | null;
  obsConclusao: string | null;
}

export type ListarTarefasRequisicaoResultado =
  | { tarefas: TarefaRequisicaoAplis[] }
  | { erro: { status: number; mensagem: string } };

const ENTIDADES_HTML: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

// Só tags HTML conhecidas: a mensagem também é texto livre do operador, e um
// "valor < 50 e glosa > 10" não pode perder o trecho entre os sinais.
const TAG_HTML = /<\/?(?:a|b|i|u|p|br|hr|div|span|font|strong|em|small|center|img|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6])\b[^<>]*>/gi;

/** Código numérico de entidade (`&#233;`, `&#x27;`) → caractere; inválido fica como veio. */
function caractereDaEntidade(entidade: string, codigo: string): string {
  const n = codigo[1] === 'x' || codigo[1] === 'X' ? parseInt(codigo.slice(2), 16) : Number(codigo.slice(1));
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entidade;
}

/** A mensagem da tarefa às vezes traz HTML do próprio apLIS (ex.: link
 *  "Clique <a onclick=…>aqui</a>"). O modal e o card do recurso mostram texto
 *  puro: quebra de linha vira `\n`, as tags conhecidas somem e as entidades
 *  comuns são decodificadas. */
export function textoDaMensagemTarefa(html: string | null): string | null {
  if (html === null) return null;
  const limpo = html
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(TAG_HTML, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entidade, nome: string) => {
      if (nome.startsWith('#')) return caractereDaEntidade(entidade, nome);
      return ENTIDADES_HTML[nome.toLowerCase()] ?? entidade;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return limpo || null;
}

const SQL_TAREFAS_REQUISICAO = `
  SELECT t.CodTarefa, DATE_FORMAT(t.DtaInclusao, '%Y-%m-%d %H:%i') AS DtaInclusao,
         tt.DesTarefaTipo, ur.NomUsuario AS NomRemetente,
         COALESCE(s.NomSetor, ud.NomUsuario) AS Destino,
         t.MsgTarefa, t.Concluido,
         DATE_FORMAT(t.DtaConclusao, '%Y-%m-%d %H:%i') AS DtaConclusao, t.ObsConclusao
    FROM tarefa t
    LEFT JOIN tarefatipo tt ON tt.CodTarefaTipo = t.CodTarefaTipo
    LEFT JOIN autusuario ur ON ur.IdUsuario = t.IdRemetente
    LEFT JOIN autusuario ud ON ud.IdUsuario = t.IdDestinatario
    LEFT JOIN setor s ON s.CodSetor = t.CodSetor
   WHERE t.IdRequisicao = ?
   ORDER BY t.DtaInclusao DESC, t.CodTarefa DESC`;

/** Tarefas da requisição, da mais recente para a mais antiga. Sem cache: são
 *  poucas linhas por requisição e o modal abre sob demanda. */
export async function listarTarefasRequisicao(
  idRequisicao: number,
): Promise<ListarTarefasRequisicaoResultado> {
  return comConexao('listarTarefasRequisicao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_TAREFAS_REQUISICAO, [idRequisicao]);
    return {
      tarefas: linhas.map((linha) => ({
        codTarefa: numero(linha.CodTarefa),
        data: texto(linha.DtaInclusao),
        tipo: texto(linha.DesTarefaTipo),
        remetente: texto(linha.NomRemetente),
        destino: texto(linha.Destino),
        mensagem: textoDaMensagemTarefa(texto(linha.MsgTarefa)),
        concluida: numero(linha.Concluido) === 1,
        dataConclusao: texto(linha.DtaConclusao),
        obsConclusao: textoDaMensagemTarefa(texto(linha.ObsConclusao)),
      })),
    };
  });
}

// --- Imagens da requisição (requisicaoimagem) — usado pelo botão "Ver imagens" dos
// antigos históricos de glosas e recursos (glosas tem IdRequisicao na própria linha; recursos só no
// procedimento, ao expandir). Levantamento no banco (26/10/2026): ~1,2M linhas, mas a
// réplica só traz o blob (`Img`) e o `DtaImg` das fotos do tipo 10 (~24 mil); pedido,
// frasco, guia, CPF etc. ficam só no S3 do apLIS (../faturamento/s3Aplis.ts), de onde
// a rota do arquivo os busca. `disponivel` aqui diz só se a réplica tem o blob.

export interface ImagemRequisicaoLegado {
  id: number;
  nomeArquivo: string;
  extensao: string | null;
  tipo: number | null;
  /** Data em que o arquivo foi digitalizado/anexado — a réplica só a tem para o tipo 10. */
  data: string | null;
  disponivel: boolean;
}

export type ListarImagensRequisicaoLegadoResultado =
  | { imagens: ImagemRequisicaoLegado[] }
  | { erro: { status: number; mensagem: string } };

const SQL_LISTA_IMAGENS_REQUISICAO = `
  SELECT IdRequisicaoImagem, NomArquivo, ExtArquivo, Tipo,
         DATE_FORMAT(DtaImg, '%Y-%m-%d') AS DtaImg,
         (Img IS NOT NULL) AS Disponivel
    FROM requisicaoimagem
   WHERE IdRequisicao = ? AND Inativo = 0
   ORDER BY IdRequisicaoImagem`;

/** Só metadados — sem o blob, que pode ser grande e só é buscado ao abrir a imagem. */
export async function listarImagensRequisicaoLegado(
  idRequisicao: number,
): Promise<ListarImagensRequisicaoLegadoResultado> {
  return comConexao('listarImagensRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_LISTA_IMAGENS_REQUISICAO, [idRequisicao]);
    const imagens: ImagemRequisicaoLegado[] = linhas.map((linha) => ({
      id: numero(linha.IdRequisicaoImagem),
      nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${numero(linha.IdRequisicaoImagem)}`,
      extensao: texto(linha.ExtArquivo),
      tipo: inteiroOuNulo(linha.Tipo),
      data: dataIso(linha.DtaImg),
      disponivel: Boolean(linha.Disponivel),
    }));
    return { imagens };
  });
}

export interface ArquivoImagemRequisicaoLegado {
  /** null quando a réplica não tem o blob — o arquivo pode estar no S3 do apLIS. */
  bytes: Buffer | null;
  extensao: string | null;
  nomeArquivo: string;
  /** Requisição dona da imagem: a rota confere se ela está na foto de glosas (S-12). */
  idRequisicao: number;
}

export type BuscarImagemRequisicaoLegadoResultado =
  | { arquivo: ArquivoImagemRequisicaoLegado | null }
  | { erro: { status: number; mensagem: string } };

const SQL_ARQUIVO_IMAGEM_REQUISICAO = `
  SELECT Img, ExtArquivo, NomArquivo, IdRequisicao
    FROM requisicaoimagem
   WHERE IdRequisicaoImagem = ? AND Inativo = 0`;

/** `arquivo: null` quando o id não existe/está inativo; `bytes: null` quando a
 *  réplica não tem o blob (só o tipo 10 vem com ele). */
export async function buscarImagemRequisicaoLegado(
  idRequisicaoImagem: number,
): Promise<BuscarImagemRequisicaoLegadoResultado> {
  return comConexao('buscarImagemRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_ARQUIVO_IMAGEM_REQUISICAO, [
      idRequisicaoImagem,
    ]);
    const linha = linhas[0];
    if (!linha) return { arquivo: null };
    return {
      arquivo: {
        bytes: (linha.Img as Buffer | null) ?? null,
        extensao: texto(linha.ExtArquivo),
        nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${idRequisicaoImagem}`,
        idRequisicao: numero(linha.IdRequisicao),
      },
    };
  });
}
