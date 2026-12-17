import { describe, expect, it } from 'vitest';
import type { ITRequest, UsuarioPerfilTI } from '../types';
import {
  adicionarTagChamado,
  aplicarNomesResponsaveis,
  derivarUsuariosTI,
  filtrarChamadosLista,
  hidratarChamadoTI,
  removerTagChamado,
} from './chamados';

describe('derivarUsuariosTI', () => {
  it('monta mapa de nomes completo e separa equipe TI ativa da equipe TI completa ordenadas por nome', () => {
    const usuarios: UsuarioPerfilTI[] = [
      { id: 'u1', name: 'Carlos', department: 'TI', disabled_at: null, deleted_at: null },
      { id: 'u2', name: 'Ana', department: 'TI', disabled_at: '2026-10-01T00:00:00Z', deleted_at: null },
      { id: 'u3', name: 'Bruno', department: 'TI', disabled_at: null, deleted_at: '2026-11-01T00:00:00Z' },
      { id: 'u4', name: 'Beatriz', department: 'TI', disabled_at: null, deleted_at: null },
      { id: 'u5', name: 'Daniela', department: 'Financeiro', disabled_at: null, deleted_at: null },
    ];

    const resultado = derivarUsuariosTI(usuarios);

    expect(resultado.nomesUsuarios).toEqual({
      u1: 'Carlos',
      u2: 'Ana',
      u3: 'Bruno',
      u4: 'Beatriz',
      u5: 'Daniela',
    });
    expect(resultado.equipeTIAtiva).toEqual([
      { id: 'u4', name: 'Beatriz' },
      { id: 'u1', name: 'Carlos' },
    ]);
    expect(resultado.equipeTITodos).toEqual([
      { id: 'u2', name: 'Ana' },
      { id: 'u4', name: 'Beatriz' },
      { id: 'u3', name: 'Bruno' },
      { id: 'u1', name: 'Carlos' },
    ]);
  });
});

describe('hidratarChamadoTI e aplicarNomesResponsaveis', () => {
  it('preenche solicitante, projeto, sprint e nomes dos responsáveis ignorando IDs desconhecidos', () => {
    const hidratado = hidratarChamadoTI(
      {
        id: 'req-1',
        codigo: 'TI-101',
        title: 'Erro no PDF',
        description: 'Falha ao gerar',
        request_type: 'suporte',
        priority: 'high',
        status: 'in_progress',
        kanban_status: 'in_progress',
        kanban_hidden: false,
        requested_by: 'sol-1',
        assigned_to: ['dev-1', 'inexistente', 'dev-2'],
        created_at: '2026-12-01T10:00:00Z',
        updated_at: '2026-12-02T10:00:00Z',
        requester: { name: 'Fernanda', email: 'fernanda@lab.com' },
        project: { id: 'p1', name: 'Portal', color: '#6366f1' },
        sprint: { id: 's1', name: 'Sprint 4', status: 'active' },
      },
      { 'dev-1': 'Gabriel', 'dev-2': 'Helena' },
    );

    expect(hidratado.requester_name).toBe('Fernanda');
    expect(hidratado.requester_email).toBe('fernanda@lab.com');
    expect(hidratado.assignee_names).toEqual(['Gabriel', 'Helena']);
    expect(hidratado.project_name).toBe('Portal');
    expect(hidratado.project_color).toBe('#6366f1');
    expect(hidratado.sprint_name).toBe('Sprint 4');
    expect(hidratado.kanban_hidden).toBe(false);
  });

  it('normaliza joins ausentes e atualiza nomes de responsáveis quando o mapa chega', () => {
    const semNomes = hidratarChamadoTI({
      id: 'req-2',
      codigo: 'TI-102',
      title: 'Sem joins',
      description: null,
      request_type: 'consultoria',
      priority: 'low',
      status: 'pending',
      kanban_status: 'backlog',
      requested_by: 'sol-2',
      assigned_to: ['dev-1'],
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    });

    expect(semNomes.assignee_names).toEqual([]);
    expect(semNomes.project_name).toBeNull();
    expect(semNomes.sprint_name).toBeNull();
    expect(semNomes.kanban_hidden).toBe(false);

    const comNomes = aplicarNomesResponsaveis([semNomes], { 'dev-1': 'Gabriel' });
    expect(comNomes[0].assignee_names).toEqual(['Gabriel']);
  });
});

describe('filtrarChamadosLista', () => {
  const lista: ITRequest[] = [
    {
      id: '1',
      codigo: 'TI-010',
      title: 'Sem internet na recepção',
      description: null,
      request_type: 'suporte',
      priority: 'high',
      status: 'pending',
      kanban_status: 'backlog',
      kanban_hidden: true,
      requested_by: 'u1',
      requester_name: 'Paula',
      assigned_to: [],
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    },
    {
      id: '2',
      codigo: 'TI-011',
      title: 'Criar relatório mensal',
      description: null,
      request_type: 'desenvolvimento',
      priority: 'medium',
      status: 'resolved',
      kanban_status: 'done',
      kanban_hidden: false,
      requested_by: 'u2',
      requester_name: 'Marcos',
      assigned_to: [],
      created_at: '2026-12-02T10:00:00Z',
      updated_at: '2026-12-02T10:00:00Z',
    },
  ];

  it('filtra por busca (código, título ou solicitante), status e tipo', () => {
    expect(filtrarChamadosLista(lista, { busca: 'paula', status: 'all', tipo: 'all' }).map((r) => r.id)).toEqual(['1']);
    expect(filtrarChamadosLista(lista, { busca: 'ti-011', status: 'resolved', tipo: 'desenvolvimento' }).map((r) => r.id)).toEqual(['2']);
    expect(filtrarChamadosLista(lista, { busca: '', status: 'pending', tipo: 'desenvolvimento' })).toEqual([]);
  });
});

describe('adicionarTagChamado e removerTagChamado', () => {
  it('normaliza para minúsculas, ignora vazia ou duplicada e remove a tag escolhida', () => {
    expect(adicionarTagChamado(['bug'], '  Urgente  ')).toEqual(['bug', 'urgente']);
    expect(adicionarTagChamado(['bug'], '  BUG ')).toBeNull();
    expect(adicionarTagChamado(['bug'], '   ')).toBeNull();
    expect(adicionarTagChamado(undefined, 'Nova')).toEqual(['nova']);
    expect(removerTagChamado(['bug', 'urgente'], 'bug')).toEqual(['urgente']);
  });
});
