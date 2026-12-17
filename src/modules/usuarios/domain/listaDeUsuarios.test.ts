import { describe, expect, it } from 'vitest';
import { juntarUsuariosComCpfs } from './listaDeUsuarios';

describe('juntarUsuariosComCpfs', () => {
  it('mapeia perfis com cargo e junta o CPF por id', () => {
    const perfis = [
      {
        id: 'u1',
        email: 'ana@lab.com',
        name: 'Ana Silva',
        department: 'AREA_TECNICA' as const,
        created_at: '2026-01-10T10:00:00Z',
        updated_at: '2026-01-11T10:00:00Z',
        custom_role_id: 'r1',
        disabled_at: null,
        deleted_at: null,
        custom_roles: {
          id: 'r1',
          name: 'Coordenação',
          permissions: ['canManageUsers', 'canApproveRequests'],
        },
      },
    ];
    const cpfs = [{ id: 'u1', cpf: '12345678901' }];

    expect(juntarUsuariosComCpfs(perfis, cpfs)).toEqual([
      {
        id: 'u1',
        email: 'ana@lab.com',
        name: 'Ana Silva',
        department: 'AREA_TECNICA',
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-11T10:00:00Z',
        customRoleId: 'r1',
        permissions: ['canManageUsers', 'canApproveRequests'],
        roleName: 'Coordenação',
        disabledAt: null,
        deletedAt: null,
        cpf: '12345678901',
      },
    ]);
  });

  it('devolve lista sem CPF quando a RPC de CPFs falha ou vem vazia', () => {
    const perfis = [
      {
        id: 'u1',
        email: 'ana@lab.com',
        name: 'Ana Silva',
        department: 'AREA_TECNICA' as const,
        created_at: '2026-01-10T10:00:00Z',
        updated_at: '2026-01-11T10:00:00Z',
        custom_role_id: null,
        disabled_at: '2026-02-01T00:00:00Z',
        deleted_at: null,
        custom_roles: null,
      },
    ];

    expect(juntarUsuariosComCpfs(perfis, null)).toEqual([
      {
        id: 'u1',
        email: 'ana@lab.com',
        name: 'Ana Silva',
        department: 'AREA_TECNICA',
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-11T10:00:00Z',
        customRoleId: undefined,
        permissions: [],
        roleName: undefined,
        disabledAt: '2026-02-01T00:00:00Z',
        deletedAt: null,
        cpf: null,
      },
    ]);
  });

  it('associa cada CPF apenas ao respectivo id e ignora sobras', () => {
    const perfis = [
      {
        id: 'u1',
        email: 'a@lab.com',
        name: 'A',
        department: 'RH' as const,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        custom_role_id: null,
        disabled_at: null,
        deleted_at: null,
        custom_roles: null,
      },
      {
        id: 'u2',
        email: 'b@lab.com',
        name: 'B',
        department: 'TI' as const,
        created_at: '2026-01-02T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
        custom_role_id: 'r2',
        disabled_at: null,
        deleted_at: '2026-03-01T00:00:00Z',
        custom_roles: [{ id: 'r2', name: 'TI', permissions: null }],
      },
    ];
    const cpfs = [
      { id: 'u2', cpf: '99988877766' },
      { id: 'u-inexistente', cpf: '11122233344' },
    ];

    const resultado = juntarUsuariosComCpfs(perfis, cpfs);
    expect(resultado[0].cpf).toBeNull();
    expect(resultado[1].cpf).toBe('99988877766');
    expect(resultado[1].roleName).toBe('TI');
    expect(resultado[1].permissions).toEqual([]);
    expect(resultado[1].deletedAt).toBe('2026-03-01T00:00:00Z');
  });
});
