// Módulo de TI: projetos, sprints, visões estratégicas (Mapa Mental), painel do projeto,
// chamados (Kanban, Lista, Drawer, Resolução), modelos de resposta, comentários e anexos.

export type {
  AnexoAberturaChamado,
  ContatoSolicitanteTI,
  ITProject,
  ITProjectVision,
  ITRequest,
  ITRequestPriority,
  ITRequestStatus,
  ITRequestType,
  ITSprint,
  ITSprintStatus,
  ITTaskAttachment,
  ITTaskComment,
  KanbanColumn,
  ModeloParaSalvar,
  UsuarioPerfilTI,
} from './types';

export {
  ordenarProjetosPorCriacao,
  ordenarProjetosPorNome,
  ordenarSprintsPorCriacao,
  sprintsDoProjeto,
  type DirecaoOrdenacao,
} from './domain/ordenacao';

export {
  montarRegistroVisao,
  type DadosVisaoProjeto,
  type FormularioVisaoProjeto,
} from './domain/visaoProjeto';

export {
  normalizarComentarioChamado,
  textoAvisoComentario,
  type LinhaComentarioChamado,
} from './domain/comentarios';

export {
  BUCKET_ANEXOS_CHAMADOS_TI,
  caminhoAnexoNoBucket,
  caminhoDoBucketPelaUrl,
  nomeArquivoSeguro,
  validarAnexosAbertura,
  type ArquivoCandidatoAbertura,
} from './domain/anexos';

export {
  adicionarTagChamado,
  aplicarNomesResponsaveis,
  derivarUsuariosTI,
  filtrarChamadosLista,
  hidratarChamadoTI,
  removerTagChamado,
  type FiltrosListaChamados,
  type LinhaChamadoTI,
  type PessoaEquipeTI,
  type UsuariosTIDerivados,
} from './domain/chamados';

export {
  COLUNAS_KANBAN_ORDEM,
  agruparColunasPorProjeto,
  aplicarMovimentoCardKanban,
  calcES,
  camposMovimentoKanban,
  cardsNaOrdemDaTela,
  filtrarEDistribuirKanban,
  reordenarCardsKanban,
  somarESColuna,
  type FiltroTipoKanban,
  type FiltrosKanban,
  type GrupoColunaProjeto,
  type ModoVisaoKanban,
  type MovimentoCardKanban,
} from './domain/kanban';

export {
  COOLDOWN_EMAIL_STATUS_MS,
  montarAvisoStatusChamado,
  podeEnviarEmailStatus,
  type DadosAvisoStatusChamado,
} from './domain/notificacaoStatus';

export {
  chavesTI,
  invalidarChamadosTI,
  invalidarProjetosESprintsTI,
} from './hooks/chaves';

export {
  useCriarProjetoTI,
  useEditarProjetoTI,
  useExcluirProjetoTI,
  useProjetosTI,
} from './hooks/useProjetosTI';

export {
  useCriarSprintTI,
  useEditarSprintTI,
  useExcluirSprintTI,
  useSprintsTI,
} from './hooks/useSprintsTI';

export {
  useSalvarVisaoProjetoTI,
  useVisaoProjetoTI,
} from './hooks/useVisaoProjetoTI';

export { useITProjectDashboard } from './hooks/useITProjectDashboard';

export {
  useComentariosChamadoTI,
  useEnviarComentarioChamadoTI,
} from './hooks/useComentariosChamadoTI';

export {
  useAnexosChamadoTI,
  useEnviarAnexoChamadoTI,
  useExcluirAnexoChamadoTI,
  type EntradaExcluirAnexoChamadoTI,
} from './hooks/useAnexosChamadoTI';

export {
  useCpfJaCadastradoTI,
  useUsuariosTI,
} from './hooks/useUsuariosTI';

export {
  useAbrirChamadoTI,
  useAtribuirChamadoListaTI,
  useAtribuirChamadoTI,
  useAtualizarCardKanbanLocalTI,
  useAtualizarChamadoTI,
  useChamadosKanbanTI,
  useChamadosListaTI,
  useCriarTarefaKanbanTI,
  useMoverCardKanbanTI,
  useOcultarCardKanbanTI,
  useRegistrarEmailStatusChamadoTI,
  useReordenarColunaKanbanTI,
  useResolverChamadoTI,
  type EntradaAtribuicaoSequencialTI,
  type EntradaMoverCardKanbanTI,
} from './hooks/useChamadosTI';

export {
  useCriarModeloRespostaTI,
  useEditarModeloRespostaTI,
  useExcluirModeloRespostaTI,
  useModelosResposta,
  useModelosRespostaTI,
  type UseModelosResposta,
} from './hooks/useModelosRespostaTI';

export {
  criarProjetoTI,
  editarProjetoTI,
  excluirProjetoTI,
  listarProjetosTI,
  type DadosCriarProjetoTI,
  type DadosProjetoTI,
} from './services/projetos';

export {
  criarSprintTI,
  editarSprintTI,
  excluirSprintTI,
  listarSprintsTI,
  type DadosSprintTI,
} from './services/sprints';

export {
  lerVisaoProjetoTI,
  salvarVisaoProjetoTI,
  type EntradaSalvarVisaoProjeto,
} from './services/visaoProjeto';

export {
  lerPainelProjetoTI,
  type DashboardMetrics,
  type DashboardProject,
  type DashboardRPCError,
  type ITProjectDashboardData,
  type PriorityDistributionItem,
  type SprintTimelineItem,
  type StatusDistributionItem,
  type TypeDistributionItem,
} from './services/painelProjeto';

export {
  enviarComentarioChamadoTI,
  listarComentariosChamadoTI,
  type DadosEnviarComentarioChamadoTI,
} from './services/comentarios';

export {
  enviarAnexoChamadoTI,
  excluirAnexoChamadoTI,
  listarAnexosChamadoTI,
  type DadosEnviarAnexoChamadoTI,
  type DadosExcluirAnexoChamadoTI,
} from './services/anexos';

export {
  buscarContatoSolicitanteTI,
  listarUsuariosTI,
  verificarCpfCadastradoTI,
} from './services/usuarios';

export {
  abrirChamadoTI,
  atribuirChamadoTI,
  atualizarChamadoTI,
  criarTarefaKanbanTI,
  listarChamadosKanbanTI,
  listarChamadosListaTI,
  moverCardKanbanTI,
  ocultarCardKanbanTI,
  registrarEmailStatusChamadoTI,
  resolverChamadoTI,
  type CamposAtualizaveisChamadoTI,
  type DadosAbrirChamadoTI,
  type DadosAtribuirChamadoTI,
  type DadosAtualizarChamadoTI,
  type DadosCriarTarefaKanbanTI,
  type DadosMoverCardKanbanTI,
  type DadosResolverChamadoTI,
  type ResultadoResolucaoChamadoTI,
} from './services/chamados';

export {
  criarModeloRespostaTI,
  editarModeloRespostaTI,
  excluirModeloRespostaTI,
  listarModelosRespostaTI,
  type DadosCriarModeloRespostaTI,
  type DadosEditarModeloRespostaTI,
} from './services/modelosResposta';
