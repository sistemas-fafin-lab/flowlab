import { describe, expect, it } from 'vitest';
import { departamentoDoPeriodo, periodoAberto } from './periodo';

describe('departamentoDoPeriodo', () => {
  it('Área técnica, Biologia Molecular, Qualidade e Transporte usam o período da Área Técnica', () => {
    expect(departamentoDoPeriodo('Área técnica')).toBe('Área técnica');
    expect(departamentoDoPeriodo('Biologia Molecular')).toBe('Área técnica');
    expect(departamentoDoPeriodo('Qualidade')).toBe('Área técnica');
    expect(departamentoDoPeriodo('Transporte')).toBe('Área técnica');
  });

  it('os outros departamentos usam o período geral', () => {
    expect(departamentoDoPeriodo('Faturamento')).toBe('general');
    expect(departamentoDoPeriodo('Recepção')).toBe('general');
  });

  it('sem departamento, usa o período geral', () => {
    expect(departamentoDoPeriodo(undefined)).toBe('general');
    expect(departamentoDoPeriodo(null)).toBe('general');
  });
});

describe('periodoAberto', () => {
  const doDia1Ao10 = { start_day: 1, end_day: 10 };

  it('está aberto do dia de início ao dia final, inclusive', () => {
    expect(periodoAberto(doDia1Ao10, 1)).toBe(true);
    expect(periodoAberto(doDia1Ao10, 5)).toBe(true);
    expect(periodoAberto(doDia1Ao10, 10)).toBe(true);
  });

  it('está fechado fora dos dias', () => {
    expect(periodoAberto({ start_day: 5, end_day: 10 }, 4)).toBe(false);
    expect(periodoAberto(doDia1Ao10, 11)).toBe(false);
  });

  it('sem configuração, está aberto', () => {
    expect(periodoAberto(null, 20)).toBe(true);
  });

  it('um período que vira o mês (25 a 5) nunca abre, como hoje', () => {
    expect(periodoAberto({ start_day: 25, end_day: 5 }, 28)).toBe(false);
    expect(periodoAberto({ start_day: 25, end_day: 5 }, 3)).toBe(false);
  });
});
