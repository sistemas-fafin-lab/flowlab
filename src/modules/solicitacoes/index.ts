// Solicitações (SC/SM). Por enquanto só o Período de solicitações; as telas
// continuam em src/components até as issues de acesso a dados (03 a 05) e a
// divisão da gestão (24).

export {
  departamentoDoPeriodo,
  periodoAberto,
  PERIODO_AREA_TECNICA,
  PERIODO_GERAL,
  type DepartamentoDoPeriodo,
  type PeriodoDeSolicitacoes,
} from './domain/periodo';
export { usePeriodoDeSolicitacoes, useSalvarPeriodoDeSolicitacoes } from './hooks/usePeriodoDeSolicitacoes';
