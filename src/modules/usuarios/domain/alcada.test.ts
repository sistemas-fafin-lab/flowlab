import { describe, expect, it } from 'vitest';
import { calcularLimiteEfetivo } from './alcada';

describe('calcularLimiteEfetivo', () => {
  it('sem linha de alçada, não aprova e tem limite zero', () => {
    expect(calcularLimiteEfetivo(null)).toEqual({
      approvalLevel: 'none',
      maxAmount: 0,
      canApprove: false,
      ilimitado: false,
    });
    expect(calcularLimiteEfetivo(undefined)).toEqual({
      approvalLevel: 'none',
      maxAmount: 0,
      canApprove: false,
      ilimitado: false,
    });
  });

  it('usa o limite próprio quando informado, sobrescrevendo o do nível', () => {
    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_1',
        customMaxAmount: 12000,
        levelMaxAmount: 5000,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_1',
      maxAmount: 12000,
      canApprove: true,
      ilimitado: false,
    });

    // Limite próprio zero ainda prevalece sobre o do nível (COALESCE do banco).
    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_2',
        customMaxAmount: 0,
        levelMaxAmount: 25000,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_2',
      maxAmount: 0,
      canApprove: true,
      ilimitado: false,
    });
  });

  it('sem limite próprio, usa o limite do nível (ou effectiveMaxAmount da view)', () => {
    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_2',
        customMaxAmount: null,
        levelMaxAmount: '25000.00',
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_2',
      maxAmount: 25000,
      canApprove: true,
      ilimitado: false,
    });

    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_1',
        effectiveMaxAmount: 5000,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_1',
      maxAmount: 5000,
      canApprove: true,
      ilimitado: false,
    });
  });

  it('valor >= 999999999 vira sem limite (Infinity)', () => {
    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_4',
        customMaxAmount: null,
        levelMaxAmount: 999999999.99,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_4',
      maxAmount: Infinity,
      canApprove: true,
      ilimitado: true,
    });

    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_1',
        customMaxAmount: 999999999,
        levelMaxAmount: 5000,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_1',
      maxAmount: Infinity,
      canApprove: true,
      ilimitado: true,
    });

    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_3',
        customMaxAmount: 999999998.99,
        levelMaxAmount: 100000,
        canApprove: true,
      }),
    ).toEqual({
      approvalLevel: 'level_3',
      maxAmount: 999999998.99,
      canApprove: true,
      ilimitado: false,
    });
  });

  it('respeita canApprove falso ou ausente mesmo quando há nível configurado', () => {
    expect(
      calcularLimiteEfetivo({
        approvalLevel: 'level_2',
        levelMaxAmount: 25000,
        canApprove: false,
      }),
    ).toEqual({
      approvalLevel: 'level_2',
      maxAmount: 25000,
      canApprove: false,
      ilimitado: false,
    });

    expect(
      calcularLimiteEfetivo({
        approvalLevel: null,
        customMaxAmount: null,
        levelMaxAmount: null,
        canApprove: null,
      }),
    ).toEqual({
      approvalLevel: 'none',
      maxAmount: 0,
      canApprove: false,
      ilimitado: false,
    });
  });
});
