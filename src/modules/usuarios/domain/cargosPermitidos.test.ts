import { describe, expect, it } from 'vitest';
import { cargosQuePodeDar } from './cargosPermitidos';

const CARGOS = [
  { id: 'basico', name: 'Solicitante', permissions: ['canViewRequests', 'canAddRequests'] },
  { id: 'vazio', name: 'Sem permissões', permissions: [] },
  { id: 'rh', name: 'RH', permissions: ['canManageUsers', 'canViewRequests'] },
  { id: 'admin', name: 'Administrador', permissions: ['canManageUsers', 'canManageRoles', 'canViewBilling'] },
];

describe('cargosQuePodeDar', () => {
  it('com canManageRoles, devolve todos os cargos, mesmo com permissões que quem cadastra não tem', () => {
    const resultado = cargosQuePodeDar(CARGOS, ['canManageUsers', 'canManageRoles']);
    expect(resultado.map((c) => c.id)).toEqual(['basico', 'vazio', 'rh', 'admin']);
  });

  it('sem canManageRoles, devolve só cargos sem permissão além das de quem cadastra', () => {
    const resultado = cargosQuePodeDar(CARGOS, ['canManageUsers', 'canViewRequests']);
    expect(resultado.map((c) => c.id)).toEqual(['vazio', 'rh']);
  });

  it('sem permissões, permite apenas cargos sem permissões (incluindo permissions ausente)', () => {
    const cargosComNulo = [
      ...CARGOS,
      { id: 'nulo', name: 'Legado', permissions: null },
    ];
    const resultado = cargosQuePodeDar(cargosComNulo, []);
    expect(resultado.map((c) => c.id)).toEqual(['vazio', 'nulo']);
  });
});
