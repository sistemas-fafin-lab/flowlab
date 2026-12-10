// Ordenação e filtragem puras de projetos e sprints de TI.
// Cada tela aplica a ordem que espera sobre as mesmas listas em cache
// (`['ti', 'projetos']` e `['ti', 'sprints']`).

import type { ITProject, ITSprint } from '../types';

export type DirecaoOrdenacao = 'asc' | 'desc';

function compararDataCriacao(a: string, b: string, direcao: DirecaoOrdenacao): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  const diff = Number.isNaN(ta) || Number.isNaN(tb) ? a.localeCompare(b) : ta - tb;
  return direcao === 'asc' ? diff : -diff;
}

/** Ordena projetos do mais recente para o mais antigo (Kanban e gerenciador). */
export function ordenarProjetosPorCriacao<T extends Pick<ITProject, 'created_at'>>(
  projetos: readonly T[],
): T[] {
  return [...projetos].sort((a, b) => compararDataCriacao(a.created_at, b.created_at, 'desc'));
}

/** Ordena projetos por nome em ordem alfabética (detalhe do chamado, Mind Map e promoção). */
export function ordenarProjetosPorNome<T extends Pick<ITProject, 'name'>>(
  projetos: readonly T[],
): T[] {
  return [...projetos].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Ordena sprints por data de criação (mais recentes primeiro por padrão). */
export function ordenarSprintsPorCriacao<T extends Pick<ITSprint, 'created_at'>>(
  sprints: readonly T[],
  direcao: DirecaoOrdenacao = 'desc',
): T[] {
  return [...sprints].sort((a, b) => compararDataCriacao(a.created_at, b.created_at, direcao));
}

/** Sprints pertencentes a um projeto, na ordem de criação pedida. */
export function sprintsDoProjeto<T extends Pick<ITSprint, 'project_id' | 'created_at'>>(
  sprints: readonly T[],
  projetoId: string | null | undefined,
  direcao: DirecaoOrdenacao = 'desc',
): T[] {
  if (!projetoId) return [];
  return ordenarSprintsPorCriacao(
    sprints.filter((s) => s.project_id === projetoId),
    direcao,
  );
}
