// Módulo de TI: projetos, sprints, visões estratégicas (Mapa Mental), painel do projeto,
// comentários e anexos de chamados.

export type {
  ITProject,
  ITProjectVision,
  ITSprint,
  ITSprintStatus,
  ITTaskAttachment,
  ITTaskComment,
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
} from './domain/anexos';

export { chavesTI, invalidarProjetosESprintsTI } from './hooks/chaves';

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
