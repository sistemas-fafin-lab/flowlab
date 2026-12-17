import { describe, expect, it } from 'vitest';
import type { ITProject, ITRequest } from '../types';
import {
  agruparColunasPorProjeto,
  aplicarMovimentoCardKanban,
  calcES,
  camposMovimentoKanban,
  cardsNaOrdemDaTela,
  filtrarEDistribuirKanban,
  reordenarCardsKanban,
  somarESColuna,
} from './kanban';

function criarChamado(parcial: Partial<ITRequest> & { id: string }): ITRequest {
  return {
    codigo: `TI-${parcial.id}`,
    title: `Chamado ${parcial.id}`,
    description: null,
    request_type: 'suporte',
    priority: 'medium',
    status: 'pending',
    kanban_status: 'todo',
    kanban_hidden: false,
    requested_by: 'sol-1',
    assigned_to: [],
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...parcial,
  };
}

describe('calcES e somarESColuna', () => {
  it('devolve null quando a quantidade de funções não foi informada', () => {
    expect(calcES(null, 'high')).toBeNull();
    expect(calcES(undefined, 'critical')).toBeNull();
  });

  it('aplica o multiplicador da prioridade, arredonda e limita em 13', () => {
    expect(calcES(2, 'low')).toBe(2);
    expect(calcES(3, 'medium')).toBe(5); // 3 * 1.5 = 4.5 -> 5
    expect(calcES(4, 'high')).toBe(8);
    expect(calcES(3, 'critical')).toBe(8); // 3 * 2.6 = 7.8 -> 8
    expect(calcES(10, 'critical')).toBe(13); // cap em 13
    expect(calcES(3, 'desconhecida')).toBe(3); // fallback 1.0
  });

  it('soma o ES dos itens da coluna ignorando os sem quantidade de funções', () => {
    const itens = [
      criarChamado({ id: '1', function_quantity: 2, priority: 'high' }), // 4
      criarChamado({ id: '2', function_quantity: null, priority: 'critical' }), // 0
      criarChamado({ id: '3', function_quantity: 3, priority: 'medium' }), // 5
    ];

    expect(somarESColuna(itens)).toBe(9);
  });
});

describe('filtrarEDistribuirKanban', () => {
  const chamados: ITRequest[] = [
    criarChamado({
      id: '1',
      codigo: 'TI-001',
      title: 'Corrigir impressora',
      request_type: 'suporte',
      kanban_status: 'todo',
      requested_by: 'usr-ana',
      assigned_to: ['dev-1'],
      assignee_names: ['Carlos'],
      tags: ['impressora'],
      project_id: 'proj-a',
      sprint_id: 'spr-1',
    }),
    criarChamado({
      id: '2',
      codigo: 'TI-002',
      title: 'Novo relatório financeiro',
      description: 'Exportação CSV',
      request_type: 'desenvolvimento',
      kanban_status: 'in_progress',
      requested_by: 'usr-bia',
      assigned_to: ['dev-2'],
      assignee_names: ['Mariana'],
      project_id: 'proj-b',
      project_name: 'Faturamento',
      sprint_id: 'spr-2',
      sprint_name: 'Sprint 12',
    }),
    criarChamado({
      id: '3',
      codigo: 'TI-003',
      title: 'Acesso novo estagiário',
      request_type: 'novo_colaborador',
      kanban_status: 'done',
      status: 'resolved',
      requested_by: 'dev-1',
      assigned_to: [],
      requester_name: 'Carlos',
    }),
  ];

  it('distribui todos os cards por coluna quando não há filtros', () => {
    const colunas = filtrarEDistribuirKanban(chamados, {
      tipo: 'all',
      usuarioId: null,
      modoVisao: 'all',
      sprintId: null,
      projetoId: null,
      busca: '',
    });

    expect(colunas.todo.map((c) => c.id)).toEqual(['1']);
    expect(colunas.in_progress.map((c) => c.id)).toEqual(['2']);
    expect(colunas.done.map((c) => c.id)).toEqual(['3']);
    expect(colunas.backlog).toEqual([]);
    expect(colunas.review).toEqual([]);
  });

  it('filtra por tipo, pessoa (responsável ou solicitante), modo projeto/sprint e busca livre', () => {
    const porPessoa = filtrarEDistribuirKanban(chamados, {
      tipo: 'all',
      usuarioId: 'dev-1',
      modoVisao: 'all',
      sprintId: null,
      projetoId: null,
      busca: '',
    });
    expect([...porPessoa.todo, ...porPessoa.done].map((c) => c.id)).toEqual(['1', '3']);

    const porSprint = filtrarEDistribuirKanban(chamados, {
      tipo: 'all',
      usuarioId: null,
      modoVisao: 'by_sprint',
      sprintId: 'spr-2',
      projetoId: null,
      busca: '',
    });
    expect(porSprint.in_progress.map((c) => c.id)).toEqual(['2']);
    expect(porSprint.todo).toEqual([]);

    const porProjeto = filtrarEDistribuirKanban(chamados, {
      tipo: 'all',
      usuarioId: null,
      modoVisao: 'by_project',
      sprintId: null,
      projetoId: 'proj-a',
      busca: '',
    });
    expect(porProjeto.todo.map((c) => c.id)).toEqual(['1']);
    expect(porProjeto.in_progress).toEqual([]);

    const porBusca = filtrarEDistribuirKanban(chamados, {
      tipo: 'all',
      usuarioId: null,
      modoVisao: 'all',
      sprintId: null,
      projetoId: null,
      busca: '  csv ',
    });
    expect(porBusca.in_progress.map((c) => c.id)).toEqual(['2']);
    expect(porBusca.todo).toEqual([]);

    const porTipo = filtrarEDistribuirKanban(chamados, {
      tipo: 'suporte',
      usuarioId: null,
      modoVisao: 'all',
      sprintId: null,
      projetoId: null,
      busca: 'impressora',
    });
    expect(porTipo.todo.map((c) => c.id)).toEqual(['1']);
  });
});

describe('agruparColunasPorProjeto', () => {
  const projetos: ITProject[] = [
    { id: 'p2', name: 'Beta', description: null, color: '#00f', created_by: 'u1', created_at: '', updated_at: '' },
    { id: 'p1', name: 'Alfa', description: null, color: '#f00', created_by: 'u1', created_at: '', updated_at: '' },
  ];

  it('ordena projetos por nome dentro de cada coluna e coloca itens sem projeto por último', () => {
    const colunas = filtrarEDistribuirKanban(
      [
        criarChamado({ id: '1', kanban_status: 'todo', project_id: null }),
        criarChamado({ id: '2', kanban_status: 'todo', project_id: 'p2' }),
        criarChamado({ id: '3', kanban_status: 'todo', project_id: 'p1' }),
      ],
      { tipo: 'all', usuarioId: null, modoVisao: 'all', sprintId: null, projetoId: null, busca: '' },
    );

    const agrupado = agruparColunasPorProjeto(colunas, projetos);

    expect(agrupado.todo.map((g) => g.project?.name ?? null)).toEqual(['Alfa', 'Beta', null]);
    expect(agrupado.todo.map((g) => g.items.map((i) => i.id))).toEqual([['3'], ['2'], ['1']]);
    expect(agrupado.done).toEqual([]);
  });
});

describe('cardsNaOrdemDaTela', () => {
  const colunas = filtrarEDistribuirKanban(
    [
      criarChamado({ id: 'sem', kanban_status: 'todo', project_id: null }),
      criarChamado({ id: 'beta', kanban_status: 'todo', project_id: 'p2' }),
      criarChamado({ id: 'alfa', kanban_status: 'todo', project_id: 'p1' }),
    ],
    { tipo: 'all', usuarioId: null, modoVisao: 'all', sprintId: null, projetoId: null, busca: '' },
  );

  it('sem agrupamento, mantém a ordem da coluna', () => {
    expect(cardsNaOrdemDaTela(colunas, null).todo.map((c) => c.id)).toEqual(['sem', 'beta', 'alfa']);
  });

  it('na visão por projeto, segue a ordem dos grupos desenhados', () => {
    const projetos: ITProject[] = [
      { id: 'p2', name: 'Beta', description: null, color: '#00f', created_by: 'u1', created_at: '', updated_at: '' },
      { id: 'p1', name: 'Alfa', description: null, color: '#f00', created_by: 'u1', created_at: '', updated_at: '' },
    ];
    const agrupado = agruparColunasPorProjeto(colunas, projetos);
    expect(cardsNaOrdemDaTela(colunas, agrupado).todo.map((c) => c.id)).toEqual(['alfa', 'beta', 'sem']);
    expect(cardsNaOrdemDaTela(colunas, agrupado).done).toEqual([]);
  });
});

describe('reordenarCardsKanban', () => {
  it('reordena dentro da mesma coluna sem mudar o status', () => {
    const lista = [
      criarChamado({ id: 'a', kanban_status: 'todo', status: 'pending' }),
      criarChamado({ id: 'b', kanban_status: 'todo', status: 'pending' }),
    ];

    const proxima = reordenarCardsKanban(lista, {
      id: 'a',
      destino: 'todo',
      visiveisDestino: ['b'],
      indiceDestino: 1,
    });

    expect(proxima.map((c) => c.id)).toEqual(['b', 'a']);
    expect(proxima[1].status).toBe('pending');
  });

  it('move card para Concluído atualizando kanban_status e marcando status como resolved', () => {
    const lista = [
      criarChamado({ id: 'a', kanban_status: 'in_progress', status: 'in_progress' }),
      criarChamado({ id: 'b', kanban_status: 'done', status: 'resolved' }),
    ];

    const proxima = reordenarCardsKanban(lista, {
      id: 'a',
      destino: 'done',
      visiveisDestino: ['b'],
      indiceDestino: 0,
    });

    const movido = proxima.find((c) => c.id === 'a');
    expect(movido?.kanban_status).toBe('done');
    expect(movido?.status).toBe('resolved');
    expect(proxima.filter((c) => c.kanban_status === 'done').map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('com filtro ativo, move o card arrastado (pelo id) e não o da mesma posição na lista completa', () => {
    // Na tela, só 'b' e 'd' aparecem (filtro por pessoa); 'a' e 'c' estão escondidos.
    const lista = [
      criarChamado({ id: 'a', kanban_status: 'todo' }),
      criarChamado({ id: 'b', kanban_status: 'todo' }),
      criarChamado({ id: 'c', kanban_status: 'review' }),
      criarChamado({ id: 'd', kanban_status: 'review' }),
    ];

    // 'b' é o 1º card visível de "A fazer" e é solto antes de 'd' em "Revisão".
    const proxima = reordenarCardsKanban(lista, {
      id: 'b',
      destino: 'review',
      visiveisDestino: ['d'],
      indiceDestino: 0,
    });

    expect(proxima.filter((c) => c.kanban_status === 'todo').map((c) => c.id)).toEqual(['a']);
    expect(proxima.filter((c) => c.kanban_status === 'review').map((c) => c.id)).toEqual([
      'c',
      'b',
      'd',
    ]);
  });
});

describe('reordenarCardsKanban com cards escondidos por filtro', () => {
  const lista = [
    criarChamado({ id: 'a', kanban_status: 'todo' }),
    criarChamado({ id: 'x', kanban_status: 'todo' }), // escondido
    criarChamado({ id: 'b', kanban_status: 'todo' }),
    criarChamado({ id: 'y', kanban_status: 'review' }), // escondido
  ];
  const idsDe = (cards: ITRequest[], col: string) =>
    cards.filter((c) => c.kanban_status === col).map((c) => c.id);

  it('solto no fim da coluna, entra logo depois do último card visível', () => {
    const proxima = reordenarCardsKanban(lista, {
      id: 'a',
      destino: 'todo',
      visiveisDestino: ['a', 'b'],
      indiceDestino: 1,
    });
    expect(idsDe(proxima, 'todo')).toEqual(['x', 'b', 'a']);
  });

  it('solto numa coluna sem cards visíveis, vai para o topo dela', () => {
    const proxima = reordenarCardsKanban(lista, {
      id: 'b',
      destino: 'review',
      visiveisDestino: [],
      indiceDestino: 0,
    });
    expect(idsDe(proxima, 'review')).toEqual(['b', 'y']);
    expect(idsDe(proxima, 'todo')).toEqual(['a', 'x']);
  });

  it('id que não está no cache devolve a lista como estava', () => {
    const proxima = reordenarCardsKanban(lista, {
      id: 'nao-existe',
      destino: 'review',
      visiveisDestino: [],
      indiceDestino: 0,
    });
    expect(proxima.map((c) => c.id)).toEqual(['a', 'x', 'b', 'y']);
  });
});

describe('camposMovimentoKanban e aplicarMovimentoCardKanban', () => {
  it('inclui status resolved apenas ao mover para done', () => {
    expect(camposMovimentoKanban('review')).toEqual({ kanban_status: 'review' });
    expect(camposMovimentoKanban('done')).toEqual({ kanban_status: 'done', status: 'resolved' });

    const card = criarChamado({ id: 'x', kanban_status: 'in_progress', status: 'in_progress' });
    expect(aplicarMovimentoCardKanban(card, 'review').status).toBe('in_progress');
    expect(aplicarMovimentoCardKanban(card, 'done').status).toBe('resolved');
  });
});
