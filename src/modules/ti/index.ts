// Módulo de TI: projetos, sprints, visões estratégicas (Mapa Mental) e painel do projeto.

export type { ITProject, ITProjectVision, ITSprint, ITSprintStatus } from './types';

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
