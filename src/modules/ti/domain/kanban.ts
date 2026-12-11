// Regras puras do quadro Kanban de TI: cálculo de ES, filtros, agrupamento por projeto e
// reordenação otimista de cards entre colunas.

import type { ITProject, ITRequest, ITRequestType, KanbanColumn } from '../types';

export type FiltroTipoKanban = 'all' | ITRequestType;
export type ModoVisaoKanban = 'all' | 'by_project' | 'by_sprint';

export interface FiltrosKanban {
  tipo: FiltroTipoKanban;
  usuarioId: string | null;
  modoVisao: ModoVisaoKanban;
  sprintId: string | null;
  projetoId: string | null;
  busca: string;
}

export interface GrupoColunaProjeto {
  project: ITProject | null;
  items: ITRequest[];
}

export interface MovimentoCardKanban {
  origem: KanbanColumn;
  destino: KanbanColumn;
  indiceOrigem: number;
  indiceDestino: number;
}

export const COLUNAS_KANBAN_ORDEM: readonly KanbanColumn[] = [
  'todo',
  'backlog',
  'in_progress',
  'review',
  'done',
];

const PRIORITY_MULTIPLIER: Record<string, number> = {
  low: 1.0,
  medium: 1.5,
  high: 2.0,
  critical: 2.6,
};

function mapaColunasVazio<T>(): Record<KanbanColumn, T[]> {
  return {
    backlog: [],
    todo: [],
    in_progress: [],
    review: [],
    done: [],
  };
}

/** Campos alterados ao mover um card para outra coluna (`done` também marca `status: 'resolved'`). */
export function camposMovimentoKanban(
  destino: KanbanColumn,
): { kanban_status: KanbanColumn; status?: 'resolved' } {
  return destino === 'done'
    ? { kanban_status: destino, status: 'resolved' }
    : { kanban_status: destino };
}

/** Aplica a mudança de coluna (e `status: 'resolved'` em `done`) em uma cópia do card. */
export function aplicarMovimentoCardKanban(card: ITRequest, destino: KanbanColumn): ITRequest {
  return { ...card, ...camposMovimentoKanban(destino) };
}

/** Esforço de Sprint (ES) = min(13, round(Q × multiplicador da prioridade)). */
export function calcES(q: number | null | undefined, priority: string): number | null {
  if (q == null) return null;
  const p = PRIORITY_MULTIPLIER[priority] ?? 1.0;
  return Math.min(13, Math.round(q * p));
}

/** Soma o ES de todos os cards de uma coluna. */
export function somarESColuna(
  itens: readonly Pick<ITRequest, 'function_quantity' | 'priority'>[],
): number {
  return itens.reduce((acc, item) => acc + (calcES(item.function_quantity, item.priority) ?? 0), 0);
}

/** Aplica os filtros da barra de controle do Kanban e distribui os cards nas 5 colunas. */
export function filtrarEDistribuirKanban(
  chamados: readonly ITRequest[],
  filtros: FiltrosKanban,
): Record<KanbanColumn, ITRequest[]> {
  let filtrados: readonly ITRequest[] = chamados;

  if (filtros.tipo !== 'all') {
    filtrados = filtrados.filter((r) => r.request_type === filtros.tipo);
  }

  if (filtros.usuarioId) {
    filtrados = filtrados.filter(
      (r) => r.assigned_to.includes(filtros.usuarioId!) || r.requested_by === filtros.usuarioId,
    );
  }

  if (filtros.modoVisao === 'by_sprint' && filtros.sprintId) {
    filtrados = filtrados.filter((r) => r.sprint_id === filtros.sprintId);
  }

  if (filtros.modoVisao === 'by_project' && filtros.projetoId) {
    filtrados = filtrados.filter((r) => r.project_id === filtros.projetoId);
  }

  if (filtros.busca.trim()) {
    const q = filtros.busca.toLowerCase().trim();
    filtrados = filtrados.filter((r) => {
      const textos = [
        r.codigo,
        r.title,
        r.description ?? '',
        r.request_type,
        r.priority,
        r.status,
        r.kanban_status,
        r.requester_name ?? '',
        r.project_name ?? '',
        r.sprint_name ?? '',
        ...(r.tags ?? []),
        ...(r.assignee_names ?? []),
      ];
      return textos.some((s) => s.toLowerCase().includes(q));
    });
  }

  const colunas = mapaColunasVazio<ITRequest>();

  for (const r of filtrados) {
    if (colunas[r.kanban_status]) colunas[r.kanban_status].push(r);
  }

  return colunas;
}

/** Agrupa cada coluna por projeto (ordenado pelo nome), deixando itens sem projeto por último. */
export function agruparColunasPorProjeto(
  colunas: Record<KanbanColumn, ITRequest[]>,
  projetos: readonly ITProject[],
): Record<KanbanColumn, GrupoColunaProjeto[]> {
  const resultado = mapaColunasVazio<GrupoColunaProjeto>();

  (Object.keys(colunas) as KanbanColumn[]).forEach((col) => {
    const porProjeto: Record<string, ITRequest[]> = {};
    const semProjeto: ITRequest[] = [];

    for (const r of colunas[col]) {
      if (r.project_id) {
        if (!porProjeto[r.project_id]) porProjeto[r.project_id] = [];
        porProjeto[r.project_id].push(r);
      } else {
        semProjeto.push(r);
      }
    }

    const gruposComProjeto = Object.entries(porProjeto)
      .map(([pid, items]) => ({ project: projetos.find((p) => p.id === pid) ?? null, items }))
      .sort((a, b) => (a.project?.name ?? '').localeCompare(b.project?.name ?? ''));

    resultado[col] = [
      ...gruposComProjeto,
      ...(semProjeto.length > 0 ? [{ project: null, items: semProjeto }] : []),
    ];
  });

  return resultado;
}

/** Reordena os cards no cache otimista ao arrastar dentro ou entre colunas. */
export function reordenarCardsKanban(
  atual: readonly ITRequest[],
  { origem, destino, indiceOrigem, indiceDestino }: MovimentoCardKanban,
): ITRequest[] {
  const colunas = mapaColunasVazio<ITRequest>();

  for (const req of atual) {
    if (colunas[req.kanban_status]) colunas[req.kanban_status].push(req);
  }

  const listaOrigem = [...colunas[origem]];
  const [movido] = listaOrigem.splice(indiceOrigem, 1);
  if (!movido) return [...atual];

  const movidoAtualizado = aplicarMovimentoCardKanban(movido, destino);

  if (origem === destino) {
    listaOrigem.splice(indiceDestino, 0, movidoAtualizado);
    colunas[origem] = listaOrigem;
  } else {
    const listaDestino = [...colunas[destino]];
    listaDestino.splice(indiceDestino, 0, movidoAtualizado);
    colunas[origem] = listaOrigem;
    colunas[destino] = listaDestino;
  }

  return COLUNAS_KANBAN_ORDEM.flatMap((col) => colunas[col]);
}
