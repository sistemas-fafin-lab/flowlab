// Chaves de cache do react-query para o módulo de TI (ADR 0002).

import type { QueryClient } from '@tanstack/react-query';

export const chavesTI = {
  projetos: ['ti', 'projetos'] as const,
  sprints: ['ti', 'sprints'] as const,
  visaoTodas: ['ti', 'visao'] as const,
  visao: (projetoId: string) => ['ti', 'visao', projetoId] as const,
  painelTodos: ['ti', 'painel'] as const,
  painel: (projetoId: string) => ['ti', 'painel', projetoId] as const,
  chamadosTodos: ['ti', 'chamados'] as const,
  chamadosKanban: ['ti', 'chamados', 'kanban'] as const,
  chamadosLista: (escopo: string) => ['ti', 'chamados', 'lista', escopo] as const,
  usuarios: ['ti', 'usuarios'] as const,
  cpfCadastrado: (digits: string) => ['ti', 'cpf-cadastrado', digits] as const,
  modelosResposta: ['ti', 'modelos-resposta'] as const,
  comentariosChamado: (chamadoId: string) => ['ti', 'chamado', chamadoId, 'comentarios'] as const,
  anexosChamado: (chamadoId: string) => ['ti', 'chamado', chamadoId, 'anexos'] as const,
};

/** Invalida projetos, sprints, painéis de projeto e chamados (que exibem projeto/sprint). */
export function invalidarProjetosESprintsTI(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: chavesTI.projetos }),
    queryClient.invalidateQueries({ queryKey: chavesTI.sprints }),
    queryClient.invalidateQueries({ queryKey: chavesTI.painelTodos }),
    queryClient.invalidateQueries({ queryKey: chavesTI.chamadosTodos }),
  ]);
}

/** Invalida as listas de chamados de TI e, quando status/projeto/sprint mudam, também o painel. */
export function invalidarChamadosTI(
  queryClient: QueryClient,
  { incluirPainel = false }: { incluirPainel?: boolean } = {},
) {
  const tarefas = [queryClient.invalidateQueries({ queryKey: chavesTI.chamadosTodos })];
  if (incluirPainel) {
    tarefas.push(queryClient.invalidateQueries({ queryKey: chavesTI.painelTodos }));
  }
  return Promise.all(tarefas);
}
