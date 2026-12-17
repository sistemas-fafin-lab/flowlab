// Período de solicitações: os dias do mês em que uma SM pode ser aberta.
// A tabela `request_periods` guarda um período por departamento (`department`
// único): o geral e o da Área Técnica.

export const PERIODO_GERAL = 'general';
export const PERIODO_AREA_TECNICA = 'Área técnica';

export type DepartamentoDoPeriodo = typeof PERIODO_GERAL | typeof PERIODO_AREA_TECNICA;

/**
 * Departamentos que seguem o período da Área Técnica; os outros seguem o geral.
 * A mesma lista está no banco (`solicitacao_periodo_do_departamento`): mude os dois juntos.
 */
const DEPARTAMENTOS_DO_PERIODO_TECNICO = [PERIODO_AREA_TECNICA, 'Biologia Molecular', 'Qualidade', 'Transporte'];

/** Qual período vale para o departamento do usuário. */
export function departamentoDoPeriodo(departamentoDoUsuario: string | null | undefined): DepartamentoDoPeriodo {
  return departamentoDoUsuario && DEPARTAMENTOS_DO_PERIODO_TECNICO.includes(departamentoDoUsuario)
    ? PERIODO_AREA_TECNICA
    : PERIODO_GERAL;
}

export interface PeriodoDeSolicitacoes {
  start_day: number;
  end_day: number;
}

/**
 * Se o período está aberto no dia do mês: do início ao fim, inclusive. Sem
 * configuração, está aberto. Um período que vira o mês (início 25, fim 5) vale do
 * dia 25 ao fim do mês e do dia 1 ao 5. A mesma regra está no banco
 * (`solicitacao_periodo_aberto`), que barra a SM fora do período.
 */
export function periodoAberto(periodo: PeriodoDeSolicitacoes | null, diaDoMes: number): boolean {
  if (!periodo) return true;
  const { start_day: inicio, end_day: fim } = periodo;
  return inicio <= fim
    ? diaDoMes >= inicio && diaDoMes <= fim
    : diaDoMes >= inicio || diaDoMes <= fim;
}

/**
 * Se o formulário de nova solicitação abre: a SC sempre; a SM só com o período
 * aberto, a não ser para quem aprova solicitações, que não segue o período.
 */
export function podeAbrirSolicitacao(
  tipo: 'SC' | 'SM',
  { periodoAberto, aprovaSolicitacoes }: { periodoAberto: boolean; aprovaSolicitacoes: boolean },
): boolean {
  return tipo === 'SC' || periodoAberto || aprovaSolicitacoes;
}
