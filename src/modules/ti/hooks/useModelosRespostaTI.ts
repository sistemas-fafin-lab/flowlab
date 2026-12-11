// Hooks do react-query para modelos de resposta da TI (`it_modelos_resposta`, ADR 0002).

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../hooks/useAuth';
import type { ModeloResposta } from '../../../utils/itModelosResposta';
import {
  criarModeloRespostaTI,
  editarModeloRespostaTI,
  excluirModeloRespostaTI,
  listarModelosRespostaTI,
} from '../services/modelosResposta';
import type { ModeloParaSalvar } from '../types';
import { chavesTI } from './chaves';

const SEM_MODELOS: ModeloResposta[] = [];

export interface UseModelosResposta {
  modelos: ModeloResposta[];
  carregando: boolean;
  /** Falha ao carregar a lista (ex.: a migration ainda não foi aplicada neste banco). */
  erro: string | null;
  recarregar: () => Promise<void>;
  salvar: (m: ModeloParaSalvar) => Promise<string | null>;
  excluir: (id: string) => Promise<string | null>;
}

export function useModelosRespostaTI({ enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.modelosResposta,
    queryFn: listarModelosRespostaTI,
    enabled,
  });
}

export function useCriarModeloRespostaTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: criarModeloRespostaTI,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesTI.modelosResposta }),
  });
}

export function useEditarModeloRespostaTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: editarModeloRespostaTI,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesTI.modelosResposta }),
  });
}

export function useExcluirModeloRespostaTI() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: excluirModeloRespostaTI,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesTI.modelosResposta }),
  });
}

/**
 * Fachada sobre os hooks do react-query para o diálogo de modelos de resposta.
 * `ativo` adia a leitura até a tela de modelos abrir; as gravações devolvem a mensagem de erro ou null.
 */
export function useModelosResposta(ativo: boolean): UseModelosResposta {
  const { userProfile } = useAuth();
  const userId = userProfile?.id ?? null;

  const query = useModelosRespostaTI({ enabled: ativo });
  const criar = useCriarModeloRespostaTI();
  const editar = useEditarModeloRespostaTI();
  const remover = useExcluirModeloRespostaTI();

  const recarregar = useCallback(async () => {
    await query.refetch();
  }, [query]);

  const salvar = useCallback(
    async (m: ModeloParaSalvar): Promise<string | null> => {
      try {
        if (m.id) {
          await editar.mutateAsync({
            id: m.id,
            nome: m.nome,
            texto: m.texto,
            tipo_chamado: m.tipo_chamado,
          });
        } else {
          await criar.mutateAsync({
            nome: m.nome,
            texto: m.texto,
            tipo_chamado: m.tipo_chamado,
            created_by: userId,
          });
        }
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Não foi possível salvar o modelo.';
      }
    },
    [criar, editar, userId],
  );

  const excluir = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        await remover.mutateAsync(id);
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Não foi possível excluir o modelo.';
      }
    },
    [remover],
  );

  const erro = query.error instanceof Error ? query.error.message : null;

  return {
    modelos: query.data ?? SEM_MODELOS,
    carregando: query.isLoading || query.isFetching,
    erro,
    recarregar,
    salvar,
    excluir,
  };
}
