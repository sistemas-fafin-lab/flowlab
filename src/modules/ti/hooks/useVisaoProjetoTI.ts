// Hooks do react-query para a visão estratégica do projeto (`it_project_visions`, ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lerVisaoProjetoTI, salvarVisaoProjetoTI } from '../services/visaoProjeto';
import { chavesTI } from './chaves';

export function useVisaoProjetoTI(projetoId: string | null) {
  return useQuery({
    queryKey: chavesTI.visao(projetoId ?? ''),
    queryFn: () => lerVisaoProjetoTI(projetoId!),
    enabled: Boolean(projetoId),
  });
}

export function useSalvarVisaoProjetoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarVisaoProjetoTI,
    onSuccess: (_data, variables) =>
      queryClient.invalidateQueries({ queryKey: chavesTI.visao(variables.dados.project_id) }),
  });
}
