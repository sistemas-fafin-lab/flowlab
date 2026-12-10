// Hooks do react-query para sprints de TI (`it_sprints`, ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  criarSprintTI,
  editarSprintTI,
  excluirSprintTI,
  listarSprintsTI,
  type DadosSprintTI,
} from '../services/sprints';
import { chavesTI, invalidarProjetosESprintsTI } from './chaves';

export function useSprintsTI({ enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.sprints,
    queryFn: listarSprintsTI,
    enabled,
  });
}

export function useCriarSprintTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: criarSprintTI,
    onSuccess: () => invalidarProjetosESprintsTI(queryClient),
  });
}

export function useEditarSprintTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: DadosSprintTI }) => editarSprintTI(id, dados),
    onSuccess: () => invalidarProjetosESprintsTI(queryClient),
  });
}

export function useExcluirSprintTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: excluirSprintTI,
    onSuccess: () => invalidarProjetosESprintsTI(queryClient),
  });
}
