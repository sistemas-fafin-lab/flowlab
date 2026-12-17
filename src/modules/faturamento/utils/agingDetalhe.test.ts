import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linhaParaItemAging, opcoesOperadoraAging, rotuloAtraso, saldoTotal, type ItemAging } from './agingDetalhe';
import type { OperadoraResumo } from '../types';

describe('rotuloAtraso', () => {
  it('descreve atraso, vencimento hoje, vencimento futuro e ausência de data', () => {
    expect(rotuloAtraso(12)).toBe('12d em atraso');
    expect(rotuloAtraso(0)).toBe('vence hoje');
    expect(rotuloAtraso(-5)).toBe('vence em 5d');
    expect(rotuloAtraso(null)).toBe('—');
  });
});

describe('linhaParaItemAging', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('traduz a linha do PostgREST: lotes do N:N, nome da operadora, saldo numérico e dias de atraso', () => {
    expect(
      linhaParaItemAging({
        id_nota: 'n1',
        numero_nota: '981',
        data_vencimento: '2026-12-01',
        valor_saldo_cobravel: '1234.56',
        operadoras: { nome: 'AMIL' },
        nota_lote: [{ lotes: { codigo_lote: '6423' } }, { lotes: null }, { lotes: { codigo_lote: '6424' } }],
      }),
    ).toEqual({
      id: 'n1',
      numeroNota: '981',
      lotes: ['6423', '6424'],
      operadoraNome: 'AMIL',
      dataVencimento: '2026-12-01',
      valorSaldo: 1234.56,
      diasAtraso: 10,
    });
  });

  it('sem vencimento, operadora ou vínculos vira vazio, não erro', () => {
    expect(
      linhaParaItemAging({
        id_nota: 'n2',
        numero_nota: null,
        data_vencimento: null,
        valor_saldo_cobravel: 80,
        operadoras: null,
        nota_lote: null,
      }),
    ).toEqual({
      id: 'n2',
      numeroNota: null,
      lotes: [],
      operadoraNome: null,
      dataVencimento: null,
      valorSaldo: 80,
      diasAtraso: null,
    });
  });
});

const operadora = (id: string, nome: string, consideradaMeta: boolean): OperadoraResumo =>
  ({ id, nome, consideradaMeta }) as OperadoraResumo;

describe('opcoesOperadoraAging', () => {
  it('abre com "Todas", traz só as da meta e ordena pelo nome em pt-BR', () => {
    expect(
      opcoesOperadoraAging([
        operadora('3', 'Unimed', true),
        operadora('1', 'Ágape', true),
        operadora('2', 'Clínica Parceira', false),
        operadora('4', 'AMIL', true),
      ]),
    ).toEqual([
      { value: '', label: 'Todas as operadoras' },
      { value: '1', label: 'Ágape' },
      { value: '4', label: 'AMIL' },
      { value: '3', label: 'Unimed' },
    ]);
  });

  it('não reordena a lista recebida', () => {
    const lista = [operadora('3', 'Unimed', true), operadora('1', 'AMIL', true)];
    opcoesOperadoraAging(lista);
    expect(lista.map((o) => o.id)).toEqual(['3', '1']);
  });
});

describe('saldoTotal', () => {
  it('soma o saldo das linhas carregadas', () => {
    const itens = [{ valorSaldo: 100.1 }, { valorSaldo: 0.2 }, { valorSaldo: 50 }] as ItemAging[];
    expect(saldoTotal(itens)).toBeCloseTo(150.3);
    expect(saldoTotal([])).toBe(0);
  });
});
