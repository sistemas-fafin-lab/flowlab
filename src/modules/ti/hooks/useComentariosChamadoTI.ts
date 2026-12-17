// Hooks do react-query para comentários de chamados de TI (`it_task_comments`, ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  enviarComentarioChamadoTI,
  listarComentariosChamadoTI,
} from '../services/comentarios';
import { chavesTI } from './chaves';

export function useComentariosChamadoTI(chamadoId: string | null, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.comentariosChamado(chamadoId ?? ''),
    queryFn: () => listarComentariosChamadoTI(chamadoId!),
    enabled: enabled && Boolean(chamadoId),
  });
}

export function useEnviarComentarioChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: enviarComentarioChamadoTI,
    onSuccess: (_data, variables) =>
      queryClient.invalidateQueries({ queryKey: chavesTI.comentariosChamado(variables.chamadoId) }),
  });
}
