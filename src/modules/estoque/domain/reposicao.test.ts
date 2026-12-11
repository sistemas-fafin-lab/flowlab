import { describe, expect, it } from 'vitest';
import type { StockLocation } from '../../../types';
import { locaisCentrais, quantidadeReposicaoSugerida } from './reposicao';

describe('quantidadeReposicaoSugerida', () => {
  it('sugere o dobro do estoque mínimo', () => {
    expect(quantidadeReposicaoSugerida(8)).toBe(16);
  });

  it('nunca sugere menos que 10', () => {
    expect(quantidadeReposicaoSugerida(3)).toBe(10);
    expect(quantidadeReposicaoSugerida(0)).toBe(10);
  });
});

const local = (id: string, extra: Partial<StockLocation>): StockLocation => ({
  id,
  nome: id,
  isPrincipal: false,
  rastreavel: true,
  controlaConsumo: false,
  ativo: true,
  ...extra,
});

describe('locaisCentrais', () => {
  it('devolve os ids do almoxarifado central: departamento Estoque ou local principal', () => {
    const locais = [
      local('deposito', { department: 'Estoque' }),
      local('principal', { isPrincipal: true }),
      local('area-tecnica', { department: 'Área técnica', controlaConsumo: true }),
    ];
    expect(locaisCentrais(locais)).toEqual(['deposito', 'principal']);
  });

  it('sem locais centrais devolve lista vazia', () => {
    expect(locaisCentrais([local('recepcao', { department: 'Recepção' })])).toEqual([]);
  });
});
