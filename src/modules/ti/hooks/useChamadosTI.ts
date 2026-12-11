// Hooks do react-query para chamados de TI (`it_requests`, ADR 0002).

import { useCallback, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aplicarNomesResponsaveis } from '../domain/chamados';
import {
  aplicarMovimentoCardKanban,
  reordenarCardsKanban,
  type MovimentoCardKanban,
} from '../domain/kanban';
import {
  abrirChamadoTI,
  atribuirChamadoTI,
  atualizarChamadoTI,
  criarTarefaKanbanTI,
  listarChamadosKanbanTI,
  listarChamadosListaTI,
  moverCardKanbanTI,
  ocultarCardKanbanTI,
  registrarEmailStatusChamadoTI,
  resolverChamadoTI,
  type CamposAtualizaveisChamadoTI,
  type DadosMoverCardKanbanTI,
} from '../services/chamados';
import type { ITRequest, ITRequestStatus } from '../types';
import { chavesTI, invalidarChamadosTI } from './chaves';
import { useUsuariosTI } from './useUsuariosTI';

const SEM_CHAMADOS: ITRequest[] = [];
const CAMPOS_QUE_AFETAM_PAINEL: readonly (keyof CamposAtualizaveisChamadoTI)[] = [
  'project_id',
  'sprint_id',
  'status',
  'kanban_status',
  'kanban_hidden',
];

export interface EntradaMoverCardKanbanTI extends DadosMoverCardKanbanTI {
  /** Quando vem do drag-and-drop, reposiciona o card no índice de destino de forma otimista. */
  movimento?: MovimentoCardKanban;
}

export interface EntradaAtribuicaoSequencialTI {
  requestId: string;
  atuais: string[];
  novos: string[];
  assigneeNamesAtuais?: string[];
  statusAtual: ITRequestStatus;
  novoStatus?: ITRequestStatus;
  onPatchLocal?: (patch: Partial<ITRequest>) => void;
  onSucesso?: () => Promise<void> | void;
  onErro?: (erro: unknown) => void;
}

/** Cards visíveis no quadro Kanban (`['ti', 'chamados', 'kanban']`), com nomes de responsáveis resolvidos. */
export function useChamadosKanbanTI({ enabled = true } = {}) {
  const chamadosQuery = useQuery({
    queryKey: chavesTI.chamadosKanban,
    queryFn: listarChamadosKanbanTI,
    enabled,
  });
  const usuariosQuery = useUsuariosTI({ enabled });

  const data = useMemo(
    () => aplicarNomesResponsaveis(chamadosQuery.data ?? SEM_CHAMADOS, usuariosQuery.nomesUsuarios),
    [chamadosQuery.data, usuariosQuery.nomesUsuarios],
  );

  return {
    ...chamadosQuery,
    data,
    isLoading: chamadosQuery.isLoading || usuariosQuery.isLoading,
    equipeTITodos: usuariosQuery.equipeTITodos,
    nomesUsuarios: usuariosQuery.nomesUsuarios,
  };
}

/**
 * Lista de chamados externos (`['ti', 'chamados', 'lista', escopo]`), onde `escopo` é
 * `'todos'` para gestores de TI ou `userId` para o solicitante.
 */
export function useChamadosListaTI(escopo: string, { enabled = true } = {}) {
  const ativo = enabled && Boolean(escopo);
  const chamadosQuery = useQuery({
    queryKey: chavesTI.chamadosLista(escopo),
    queryFn: () => listarChamadosListaTI(escopo),
    enabled: ativo,
  });
  const usuariosQuery = useUsuariosTI({ enabled: ativo });

  const data = useMemo(
    () => aplicarNomesResponsaveis(chamadosQuery.data ?? SEM_CHAMADOS, usuariosQuery.nomesUsuarios),
    [chamadosQuery.data, usuariosQuery.nomesUsuarios],
  );

  return {
    ...chamadosQuery,
    data,
    isLoading: chamadosQuery.isLoading || usuariosQuery.isLoading,
    equipeTIAtiva: usuariosQuery.equipeTIAtiva,
    nomesUsuarios: usuariosQuery.nomesUsuarios,
  };
}

/** Abertura de novo chamado na tela de Solicitações (upload de anexos + insert). */
export function useAbrirChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: abrirChamadoTI,
    onSuccess: () => invalidarChamadosTI(queryClient),
  });
}

/** Criação inline de tarefa interna no Kanban (`is_internal = true`). */
export function useCriarTarefaKanbanTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: criarTarefaKanbanTI,
    onSuccess: (_data, variables) =>
      invalidarChamadosTI(queryClient, {
        incluirPainel: Boolean(variables.project_id || variables.sprint_id),
      }),
  });
}

/**
 * Move card para outra coluna (drag-and-drop ou menu de contexto) com atualização otimista
 * no cache `['ti', 'chamados', 'kanban']` e rollback em erro.
 */
export function useMoverCardKanbanTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, kanban_status }: EntradaMoverCardKanbanTI) =>
      moverCardKanbanTI({ id, kanban_status }),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: chavesTI.chamadosKanban });
      const anterior = queryClient.getQueryData<ITRequest[]>(chavesTI.chamadosKanban);

      if (anterior) {
        const proximo = variables.movimento
          ? reordenarCardsKanban(anterior, variables.movimento)
          : anterior.map((r) =>
              r.id === variables.id ? aplicarMovimentoCardKanban(r, variables.kanban_status) : r,
            );
        queryClient.setQueryData<ITRequest[]>(chavesTI.chamadosKanban, proximo);
      }

      return { anterior };
    },
    onError: (_err, _variables, context) => {
      if (context?.anterior) {
        queryClient.setQueryData(chavesTI.chamadosKanban, context.anterior);
      }
    },
    onSuccess: () => invalidarChamadosTI(queryClient, { incluirPainel: true }),
  });
}

/** Reordena cards dentro da mesma coluna apenas no cache local (sem gravar no banco). */
export function useReordenarColunaKanbanTI() {
  const queryClient = useQueryClient();
  return useCallback(
    (movimento: MovimentoCardKanban) => {
      queryClient.setQueryData<ITRequest[]>(chavesTI.chamadosKanban, (atual) =>
        atual ? reordenarCardsKanban(atual, movimento) : atual,
      );
    },
    [queryClient],
  );
}

/** Aplica uma atualização parcial otimista no cache do Kanban (ex.: retorno do ITTaskDrawer). */
export function useAtualizarCardKanbanLocalTI() {
  const queryClient = useQueryClient();
  return useCallback(
    (updated: Partial<ITRequest> & { id: string }) => {
      queryClient.setQueryData<ITRequest[]>(chavesTI.chamadosKanban, (atual) =>
        atual?.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)),
      );
    },
    [queryClient],
  );
}

/** Oculta o card do Kanban (`kanban_hidden = true`) com atualização otimista e rollback em erro. */
export function useOcultarCardKanbanTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ocultarCardKanbanTI,
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: chavesTI.chamadosKanban });
      const anterior = queryClient.getQueryData<ITRequest[]>(chavesTI.chamadosKanban);
      if (anterior) {
        queryClient.setQueryData<ITRequest[]>(
          chavesTI.chamadosKanban,
          anterior.filter((r) => r.id !== id),
        );
      }
      return { anterior };
    },
    onError: (_err, _id, context) => {
      if (context?.anterior) {
        queryClient.setQueryData(chavesTI.chamadosKanban, context.anterior);
      }
    },
    onSuccess: () => invalidarChamadosTI(queryClient, { incluirPainel: true }),
  });
}

/** Atualiza campos de um chamado (Drawer, status na lista e KanbanPromoteModal). */
export function useAtualizarChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: atualizarChamadoTI,
    onSuccess: (_data, variables) => {
      const incluirPainel = CAMPOS_QUE_AFETAM_PAINEL.some((campo) => campo in variables.campos);
      return invalidarChamadosTI(queryClient, { incluirPainel });
    },
  });
}

/** Atualiza responsáveis com conferência `.select('id')` (RLS) e invalidação de cache. */
export function useAtribuirChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: atribuirChamadoTI,
    onSuccess: (_data, variables) =>
      invalidarChamadosTI(queryClient, { incluirPainel: Boolean(variables.novoStatus) }),
  });
}

/**
 * Atribuição otimista com fila sequencial por chamado (`filaAtribuicao`):
 * marcar duas pessoas seguidas grava em ordem sem que a 1ª invalidação sobrescreva o estado
 * otimista da 2ª; só invalida `['ti', 'chamados']` (e `['ti', 'painel']` se houve mudança de
 * status) quando a fila daquele chamado esvazia.
 */
export function useAtribuirChamadoListaTI(
  escopo: string,
  nomesUsuarios: Readonly<Record<string, string>>,
) {
  const queryClient = useQueryClient();
  const filaAtribuicao = useRef(new Map<string, Promise<void>>());
  const mudouStatusNaFila = useRef(new Set<string>());

  return useCallback(
    ({
      requestId,
      atuais,
      novos,
      assigneeNamesAtuais,
      statusAtual,
      novoStatus,
      onPatchLocal,
      onSucesso,
      onErro,
    }: EntradaAtribuicaoSequencialTI) => {
      const chaveLista = chavesTI.chamadosLista(escopo);
      const aplicar = (patch: Partial<ITRequest>) => {
        queryClient.setQueryData<ITRequest[]>(chaveLista, (prev) =>
          prev?.map((r) => (r.id === requestId ? { ...r, ...patch } : r)),
        );
        onPatchLocal?.(patch);
      };

      const antes: Partial<ITRequest> = {
        assigned_to: atuais,
        assignee_names: assigneeNamesAtuais,
        status: statusAtual,
      };
      if (novoStatus) mudouStatusNaFila.current.add(requestId);

      void queryClient.cancelQueries({ queryKey: chaveLista });
      aplicar({
        assigned_to: novos,
        assignee_names: novos.map((id) => nomesUsuarios[id]).filter(Boolean),
        ...(novoStatus ? { status: novoStatus } : {}),
      });

      const gravar = async () => {
        try {
          await atribuirChamadoTI({
            id: requestId,
            assigned_to: novos,
            novoStatus,
          });
        } catch (error) {
          aplicar(antes);
          onErro?.(error);
          await invalidarChamadosTI(queryClient);
          return;
        }
        await onSucesso?.();
      };

      const anterior = filaAtribuicao.current.get(requestId) ?? Promise.resolve();
      const atual = anterior.then(gravar);
      filaAtribuicao.current.set(requestId, atual);
      void atual.finally(() => {
        if (filaAtribuicao.current.get(requestId) === atual) {
          filaAtribuicao.current.delete(requestId);
          const incluirPainel = mudouStatusNaFila.current.delete(requestId);
          void invalidarChamadosTI(queryClient, { incluirPainel });
        }
      });
    },
    [queryClient, escopo, nomesUsuarios],
  );
}

/** Resolve o chamado via `rpc('it_resolver_chamado')` e invalida chamados, painel e comentários. */
export function useResolverChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resolverChamadoTI,
    onSuccess: (_data, variables) =>
      Promise.all([
        invalidarChamadosTI(queryClient, { incluirPainel: true }),
        queryClient.invalidateQueries({
          queryKey: chavesTI.comentariosChamado(variables.chamadoId),
        }),
      ]),
  });
}

/** Registra o envio de e-mail de status (`last_status_email_at`) e atualiza o cache local. */
export function useRegistrarEmailStatusChamadoTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: registrarEmailStatusChamadoTI,
    onSuccess: (agora, id) => {
      queryClient.setQueryData<ITRequest[]>(chavesTI.chamadosKanban, (atual) =>
        atual?.map((r) => (r.id === id ? { ...r, last_status_email_at: agora } : r)),
      );
      return invalidarChamadosTI(queryClient);
    },
  });
}
