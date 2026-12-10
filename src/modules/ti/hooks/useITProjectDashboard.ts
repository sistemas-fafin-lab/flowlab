// Hook do painel de projetos de TI no react-query (ADR 0002).
// Assina mudanças no Realtime (`it_requests` e `it_sprints` do projeto) e invalida
// `['ti', 'painel', projetoId]` em vez de buscar direto.
// Nota: `it_sprints` não está na publicação `supabase_realtime`, mantendo o comportamento atual.

import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { lerPainelProjetoTI, type ITProjectDashboardData } from '../services/painelProjeto';
import { chavesTI } from './chaves';

export function useITProjectDashboard(projectId: string | null) {
  const queryClient = useQueryClient();

  const { data, isLoading, error: queryError, refetch: refetchQuery } = useQuery<ITProjectDashboardData>({
    queryKey: chavesTI.painel(projectId ?? ''),
    queryFn: () => lerPainelProjetoTI(projectId!),
    enabled: Boolean(projectId),
  });

  // Realtime subscription — ouve mudanças em it_requests e it_sprints vinculadas ao projeto.
  // Usa nome único por assinatura e `channel.unsubscribe()` (nunca `supabase.removeChannel`, issue 29).
  useEffect(() => {
    if (!projectId) return;

    const chave = chavesTI.painel(projectId);
    const invalidar = () => {
      void queryClient.invalidateQueries({ queryKey: chave, exact: true });
    };

    const channel = supabase
      .channel(`it-dashboard-${projectId}-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'it_requests', filter: `project_id=eq.${projectId}` },
        invalidar,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'it_sprints', filter: `project_id=eq.${projectId}` },
        invalidar,
      )
      .subscribe();

    return () => {
      void channel.unsubscribe();
    };
  }, [projectId, queryClient]);

  const refetch = useCallback(() => {
    void refetchQuery();
  }, [refetchQuery]);

  const error = queryError
    ? queryError instanceof Error
      ? queryError.message
      : 'Erro inesperado ao carregar métricas.'
    : null;

  return {
    data: data ?? null,
    isLoading,
    error,
    refetch,
  };
}
