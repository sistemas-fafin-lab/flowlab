import { describe, expect, it } from 'vitest';
import { contarRecortes, normalizarSugestoes, novosTermos, periodoInvertido } from './filtrosReceber';
import type { DashboardReceberFiltros } from '../types';

describe('normalizarSugestoes', () => {
  it('descarta vazios e nulos e remove repetidos mantendo a ordem do banco', () => {
    expect(normalizarSugestoes(['6423', null, '', '6424', '6423', undefined])).toEqual(['6423', '6424']);
  });

  it('esconde o que já virou pílula no campo', () => {
    expect(normalizarSugestoes(['6423', '6424', '6425'], ['6424'])).toEqual(['6423', '6425']);
  });
});

describe('novosTermos', () => {
  it('separa por vírgula e ponto-e-vírgula, aparando espaços e ignorando vazios', () => {
    expect(novosTermos(' 6423, 6424;6425 ;; ', [])).toEqual(['6423', '6424', '6425']);
  });

  it('não repete o que já está no campo', () => {
    expect(novosTermos('6423, 6424', ['6423'])).toEqual(['6424']);
  });

  it('rascunho em branco não gera termo', () => {
    expect(novosTermos('   ', ['6423'])).toEqual([]);
  });
});

const filtros = (patch: Partial<DashboardReceberFiltros> = {}): DashboardReceberFiltros => ({
  desde: '2026-09-01',
  ate: '2026-12-11',
  operadoraIds: [],
  lotes: [],
  notas: [],
  ...patch,
});

describe('contarRecortes', () => {
  it('soma operadoras, lotes e notas escolhidos', () => {
    expect(contarRecortes(filtros({ operadoraIds: ['a', 'b'], lotes: ['6423'], notas: ['1', '2', '3'] }))).toBe(6);
  });

  it('o período não conta: a tela recém-aberta tem zero recortes', () => {
    expect(contarRecortes(filtros())).toBe(0);
  });
});

describe('periodoInvertido', () => {
  it('acusa data inicial depois da final', () => {
    expect(periodoInvertido(filtros({ desde: '2026-12-12', ate: '2026-12-11' }))).toBe(true);
  });

  it('aceita o mesmo dia e o período em ordem', () => {
    expect(periodoInvertido(filtros({ desde: '2026-12-11', ate: '2026-12-11' }))).toBe(false);
    expect(periodoInvertido(filtros())).toBe(false);
  });
});
