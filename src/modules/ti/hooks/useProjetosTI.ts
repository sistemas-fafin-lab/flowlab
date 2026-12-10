// Hooks do react-query para projetos de TI (`it_projects`, ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  criarProjetoTI,
  editarProjetoTI,
  excluirProjetoTI,
  listarProjetosTI,
  type DadosProjetoTI,
} from '../services/projetos';
import { chavesTI, invalidarProjetosESprintsTI } from './chaves';

export function useProjetosTI({ enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.projetos,
    queryFn: listarProjetosTI,
    enabled,
  });
}

export function useCriarProjetoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: criarProjetoTI,
    onSuccess: () => invalidarProjetosESprintsTI(queryClient),
  });
}

export function useEditarProjetoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: DadosProjetoTI }) => editarProjetoTI(id, dados),
    onSuccess: () => invalidarProjetosESprintsTI(queryClient),
  });
}

export function useExcluirProjetoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: excluirProjetoTI,
    onSuccess: (_data, projetoId) =>
      Promise.all([
        invalidarProjetosESprintsTI(queryClient),
        queryClient.invalidateQueries({ queryKey: chavesTI.visao(projetoId) }),
      ]),
  });
}
