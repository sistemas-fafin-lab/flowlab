// Hooks do react-query para cargos (`custom_roles`) na gestão de Usuários (ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  criarCargo,
  editarCargo,
  excluirCargo,
  listarCargos,
  type DadosCargo,
} from '../services/cargos';
import { chavesUsuarios } from './chaves';

/** Lista de cargos (sistema primeiro, depois em ordem alfabética por nome). */
export function useCargos() {
  return useQuery({
    queryKey: chavesUsuarios.cargos,
    queryFn: listarCargos,
  });
}

export function useCriarCargo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: criarCargo,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesUsuarios.cargos }),
  });
}

export function useEditarCargo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: DadosCargo }) => editarCargo(id, dados),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.cargos }),
        // A lista de usuários faz join com `custom_roles` para exibir nome e permissões do cargo.
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.lista }),
      ]),
  });
}

export function useExcluirCargo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: excluirCargo,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.cargos }),
        // Usuários vinculados ao cargo excluído ficam sem cargo.
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.lista }),
      ]),
  });
}
