// Período de solicitações pelo react-query (ADR 0002): ler o período de um
// departamento e salvar por upsert. Salvar invalida o cache de todos os
// períodos, e quem estiver lendo (a gestão de Solicitações) passa a usar o novo.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import type { DepartamentoDoPeriodo, PeriodoDeSolicitacoes } from '../domain/periodo';

export const chavesPeriodoDeSolicitacoes = {
  todos: ['solicitacoes', 'periodo'] as const,
  doDepartamento: (departamento: DepartamentoDoPeriodo) => ['solicitacoes', 'periodo', departamento] as const,
};

async function lerPeriodo(departamento: DepartamentoDoPeriodo): Promise<PeriodoDeSolicitacoes | null> {
  const { data, error } = await supabase
    .from('request_periods')
    .select('start_day, end_day')
    .eq('department', departamento)
    .maybeSingle();
  if (error) throw error;
  return data ? { start_day: data.start_day, end_day: data.end_day } : null;
}

export interface PeriodoASalvar extends PeriodoDeSolicitacoes {
  departamento: DepartamentoDoPeriodo;
}

async function salvarPeriodo({ departamento, start_day, end_day }: PeriodoASalvar): Promise<void> {
  const { error } = await supabase.from('request_periods').upsert(
    { department: departamento, start_day, end_day, updated_at: new Date().toISOString() },
    { onConflict: 'department' },
  );
  if (error) throw error;
}

/**
 * Período configurado para o departamento, ou `null` se não há configuração.
 * `enabled: false` não busca (quem aprova solicitações não é barrado).
 */
export function usePeriodoDeSolicitacoes(departamento: DepartamentoDoPeriodo, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesPeriodoDeSolicitacoes.doDepartamento(departamento),
    queryFn: () => lerPeriodo(departamento),
    enabled,
  });
}

export function useSalvarPeriodoDeSolicitacoes() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarPeriodo,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesPeriodoDeSolicitacoes.todos }),
  });
}
