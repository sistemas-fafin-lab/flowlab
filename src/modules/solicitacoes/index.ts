// Solicitações (SC/SM): o Período de solicitações e o chat. As telas continuam em
// src/components até as issues de acesso a dados (04 e 05) e a divisão da gestão (24).

export {
  departamentoDoPeriodo,
  periodoAberto,
  PERIODO_AREA_TECNICA,
  PERIODO_GERAL,
  type DepartamentoDoPeriodo,
  type PeriodoDeSolicitacoes,
} from './domain/periodo';
export { usePeriodoDeSolicitacoes, useSalvarPeriodoDeSolicitacoes } from './hooks/usePeriodoDeSolicitacoes';
export { lidaPorOutros, type MensagemDaSolicitacao } from './domain/mensagens';
export { useMensagensDaSolicitacao, useNaoLidasPorSolicitacao } from './hooks/useMensagensDaSolicitacao';
