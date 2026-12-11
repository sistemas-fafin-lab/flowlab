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
// Peculiaridades do banco que motivam o código de ./bdLab/:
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

// Todo o código mora em ./bdLab/: o núcleo (conexão), o código da glosa, os pedaços de
// SQL compartilhados, o Status Faturamento e as consultas dos Comparativos, Indicadores,
// Pontuação do setor, Meta sugerida, Contas a Receber (recebidos, total das requisições
// e Pendências), lotes da aba Faturas, o que os títulos leem dos lotes, lotes enviados
// no mês, Glosas e Recursos (a foto e o histórico do legado) e tarefas e imagens da
// requisição. Reexportado aqui para que nenhum importador mude até a issue 21, que
// troca os imports e apaga este arquivo.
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
export {
  detalheRecursoRequisicao,
  type DetalheRecursoRequisicaoResultado,
  glosasRecursosDoPeriodo,
  type GlosasRecursosDoPeriodoParams,
  type GlosasRecursosDoPeriodoResultado,
  type JustificativaRecursoAplis,
  type LoteRecursoAplis,
  type ObservacaoRecursoAplis,
  type RequisicaoGlosaRecursoAplis,
  requisicoesAindaGlosadas,
} from './bdLab/glosasRecursos.js';
export {
  detalharRecursoLegado,
  type DetalharRecursoLegadoResultado,
  type GlosaRequisicaoLegado,
  listarGlosasLegado,
  type ListarGlosasLegadoParams,
  type ListarGlosasLegadoResultado,
  listarRecursosLegado,
  type ListarRecursosLegadoParams,
  type ListarRecursosLegadoResultado,
  type LoteRecursoLegado,
  type ProcedimentoRecursoLegado,
} from './bdLab/glosasRecursosLegado.js';
export {
  type ArquivoImagemRequisicaoLegado,
  buscarImagemRequisicaoLegado,
  type BuscarImagemRequisicaoLegadoResultado,
  type ImagemRequisicaoLegado,
  listarImagensRequisicaoLegado,
  type ListarImagensRequisicaoLegadoResultado,
  listarTarefasRequisicao,
  type ListarTarefasRequisicaoResultado,
  type TarefaRequisicaoAplis,
  textoDaMensagemTarefa,
} from './bdLab/tarefasImagensRequisicao.js';
