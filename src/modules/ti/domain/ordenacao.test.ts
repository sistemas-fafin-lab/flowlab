import { describe, expect, it } from 'vitest';
import {
  ordenarProjetosPorCriacao,
  ordenarProjetosPorNome,
  ordenarSprintsPorCriacao,
  sprintsDoProjeto,
} from './ordenacao';

describe('ordenacao de projetos e sprints de TI', () => {
  it('ordena projetos do mais recente para o mais antigo sem mutar a lista original', () => {
    const projetos = [
      { id: 'p1', name: 'Beta', created_at: '2026-01-10T10:00:00Z' },
      { id: 'p2', name: 'Alfa', created_at: '2026-03-05T15:30:00Z' },
      { id: 'p3', name: 'Gama', created_at: '2026-02-01T08:00:00Z' },
    ];

    const ordenados = ordenarProjetosPorCriacao(projetos);

    expect(ordenados.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
    expect(projetos.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
  });

  it('ordena projetos alfabeticamente por nome considerando acentuação em português', () => {
    const projetos = [
      { id: 'p1', name: 'Zeta' },
      { id: 'p2', name: 'Árvore' },
      { id: 'p3', name: 'Backup' },
      { id: 'p4', name: 'Agenda' },
    ];

    const ordenados = ordenarProjetosPorNome(projetos);

    expect(ordenados.map((p) => p.id)).toEqual(['p4', 'p2', 'p3', 'p1']);
    expect(projetos.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('ordena sprints por criação (mais recentes primeiro por padrão, e crescentes quando pedido)', () => {
    const sprints = [
      { id: 's1', created_at: '2026-02-01T12:00:00Z' },
      { id: 's2', created_at: '2026-01-15T09:00:00Z' },
      { id: 's3', created_at: '2026-03-20T18:00:00Z' },
    ];

    expect(ordenarSprintsPorCriacao(sprints).map((s) => s.id)).toEqual(['s3', 's1', 's2']);
    expect(ordenarSprintsPorCriacao(sprints, 'asc').map((s) => s.id)).toEqual(['s2', 's1', 's3']);
    expect(sprints.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('filtra sprints do projeto escolhido e respeita a direção pedida', () => {
    const sprints = [
      { id: 's1', project_id: 'p1', created_at: '2026-02-01T12:00:00Z' },
      { id: 's2', project_id: 'p2', created_at: '2026-03-01T12:00:00Z' },
      { id: 's3', project_id: 'p1', created_at: '2026-01-10T12:00:00Z' },
      { id: 's4', project_id: 'p1', created_at: '2026-03-10T12:00:00Z' },
    ];

    expect(sprintsDoProjeto(sprints, 'p1', 'asc').map((s) => s.id)).toEqual(['s3', 's1', 's4']);
    expect(sprintsDoProjeto(sprints, 'p1', 'desc').map((s) => s.id)).toEqual(['s4', 's1', 's3']);
    expect(sprintsDoProjeto(sprints, null)).toEqual([]);
    expect(sprintsDoProjeto(sprints, '')).toEqual([]);
  });
});
