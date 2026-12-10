// Hooks do react-query para anexos de chamados de TI (`it_task_attachments`, ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  enviarAnexoChamadoTI,
  excluirAnexoChamadoTI,
  listarAnexosChamadoTI,
} from '../services/anexos';
import { chavesTI } from './chaves';

export function useAnexosChamadoTI(chamadoId: string | null, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.anexosChamado(chamadoId ?? ''),
    queryFn: () => listarAnexosChamadoTI(chamadoId!),
    enabled: enabled && Boolean(chamadoId),
  });
}

export function useEnviarAnexoChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: enviarAnexoChamadoTI,
    onSuccess: (_data, variables) =>
      queryClient.invalidateQueries({ queryKey: chavesTI.anexosChamado(variables.chamadoId) }),
  });
}

export interface EntradaExcluirAnexoChamadoTI {
  id: string;
  chamadoId: string;
  fileUrl: string;
}

export function useExcluirAnexoChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, fileUrl }: EntradaExcluirAnexoChamadoTI) =>
      excluirAnexoChamadoTI({ id, fileUrl }),
    onSuccess: (_data, variables) =>
      queryClient.invalidateQueries({ queryKey: chavesTI.anexosChamado(variables.chamadoId) }),
  });
}
