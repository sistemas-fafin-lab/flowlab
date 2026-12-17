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

/**
 * Card arrastado no quadro. Os índices do arrastar são da coluna como está desenhada (com
 * filtros e agrupamento por projeto), por isso o card vai pelo `id` e o destino pelos ids
 * visíveis na coluna de destino, na ordem da tela.
 */
export interface MovimentoCardKanban {
  id: string;
  destino: KanbanColumn;
  /** Ids dos cards desenhados na coluna de destino, na ordem da tela. */
  visiveisDestino: readonly string[];
  /** Posição em que o card foi solto entre os visíveis do destino (sem contar ele mesmo). */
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

/**
 * Cards de cada coluna na ordem em que aparecem na tela: agrupados por projeto quando há
 * `agrupado` (visão por projeto), senão na ordem da coluna. Os índices do arrastar seguem esta ordem.
 */
export function cardsNaOrdemDaTela(
  colunas: Record<KanbanColumn, ITRequest[]>,
  agrupado: Record<KanbanColumn, GrupoColunaProjeto[]> | null,
): Record<KanbanColumn, ITRequest[]> {
  if (!agrupado) return colunas;
  const resultado = mapaColunasVazio<ITRequest>();
  for (const col of COLUNAS_KANBAN_ORDEM) {
    resultado[col] = (agrupado[col] ?? []).flatMap((grupo) => grupo.items);
  }
  return resultado;
}

/**
 * Reordena os cards no cache otimista ao arrastar dentro ou entre colunas. O card entra na
 * coluna completa logo antes do card visível que ficou abaixo dele (ou logo depois do que
 * ficou acima, quando foi solto no fim), mantendo no lugar os cards escondidos por filtro.
 */
export function reordenarCardsKanban(
  atual: readonly ITRequest[],
  { id, destino, visiveisDestino, indiceDestino }: MovimentoCardKanban,
): ITRequest[] {
  const movido = atual.find((r) => r.id === id);
  if (!movido) return [...atual];

  const colunas = mapaColunasVazio<ITRequest>();
  for (const req of atual) {
    if (req.id !== id && colunas[req.kanban_status]) colunas[req.kanban_status].push(req);
  }

  const listaDestino = colunas[destino];
  const vizinhos = visiveisDestino.filter((v) => v !== id);
  const posicaoDe = (vizinhoId: string | undefined) =>
    vizinhoId === undefined ? -1 : listaDestino.findIndex((r) => r.id === vizinhoId);

  const abaixo = posicaoDe(vizinhos[indiceDestino]);
  const acima = posicaoDe(vizinhos[indiceDestino - 1]);
  const posicao = abaixo >= 0 ? abaixo : acima >= 0 ? acima + 1 : indiceDestino > 0 ? listaDestino.length : 0;

  listaDestino.splice(posicao, 0, aplicarMovimentoCardKanban(movido, destino));

  return COLUNAS_KANBAN_ORDEM.flatMap((col) => colunas[col]);
}
