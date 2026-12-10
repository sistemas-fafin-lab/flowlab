// Chaves de cache do react-query para o módulo de TI (ADR 0002).

import type { QueryClient } from '@tanstack/react-query';

export const chavesTI = {
  projetos: ['ti', 'projetos'] as const,
  sprints: ['ti', 'sprints'] as const,
  visaoTodas: ['ti', 'visao'] as const,
  visao: (projetoId: string) => ['ti', 'visao', projetoId] as const,
  painelTodos: ['ti', 'painel'] as const,
  painel: (projetoId: string) => ['ti', 'painel', projetoId] as const,
  comentariosChamado: (chamadoId: string) => ['ti', 'chamado', chamadoId, 'comentarios'] as const,
  anexosChamado: (chamadoId: string) => ['ti', 'chamado', chamadoId, 'anexos'] as const,
};

/** Invalida projetos, sprints e painéis de projeto (que exibem nome, cor e sprints). */
export function invalidarProjetosESprintsTI(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: chavesTI.projetos }),
    queryClient.invalidateQueries({ queryKey: chavesTI.sprints }),
    queryClient.invalidateQueries({ queryKey: chavesTI.painelTodos }),
  ]);
}
