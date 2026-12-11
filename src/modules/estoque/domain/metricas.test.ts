import { describe, expect, it } from 'vitest';
import type { Product, StockMovement } from '../../../types';
import { calcularDadosDashboard, calcularMetricasFinanceiras } from './metricas';

const produto = (id: string, extra: Partial<Product> = {}): Product => ({
  id,
  name: id,
  code: id,
  category: 'general',
  quantity: 1,
  unit: 'un',
  supplier: '',
  batch: '',
  entryDate: '2026-01-01',
  expirationDate: '2027-12-31',
  location: '',
  minStock: 0,
  status: 'active',
  unitPrice: 0,
  totalValue: 0,
  invoiceNumber: '',
  isWithholding: false,
  supplierId: '',
  supplierName: '',
  isEpi: false,
  epiTipo: '',
  epiNumero: '',
  epiValidade: '',
  ...extra,
});

const movimento = (date: string, totalValue: number): StockMovement => ({
  id: `${date}-${totalValue}`,
  productId: 'p',
  productName: 'p',
  type: 'in',
  reason: 'purchase',
  quantity: 1,
  date,
  unitPrice: totalValue,
  totalValue,
});

describe('calcularMetricasFinanceiras', () => {
  it('em janeiro compara com dezembro do ano anterior e ignora o mesmo mês de outro ano', () => {
    const agora = new Date(2026, 0, 20, 12);
    const produtos = [produto('a', { totalValue: 100 }), produto('b', { totalValue: 50 })];
    const movimentos = [
      movimento('2026-01-10T12:00:00', 30),
      movimento('2026-01-12T12:00:00', 20),
      movimento('2025-12-15T12:00:00', 80),
      movimento('2025-01-10T12:00:00', 999),
    ];

    expect(calcularMetricasFinanceiras(produtos, movimentos, agora)).toEqual({
      currentMonth: { inventoryValue: 150, movementsValue: 50, movementsCount: 2 },
      previousMonth: { inventoryValue: 120, movementsValue: 80, movementsCount: 1 },
      trends: {
        inventoryValueChange: 30,
        inventoryValueChangePercent: 25,
        movementsValueChange: -30,
        movementsValueChangePercent: -37.5,
        movementsCountChange: 1,
        movementsCountChangePercent: 100,
      },
    });
  });

  it('sem nada no mês anterior as variações percentuais ficam em 0 (sem divisão por zero)', () => {
    const agora = new Date(2026, 5, 15, 12);
    const metricas = calcularMetricasFinanceiras([], [movimento('2026-06-10T12:00:00', 40)], agora);

    expect(metricas.previousMonth).toEqual({ inventoryValue: 40, movementsValue: 0, movementsCount: 0 });
    expect(metricas.trends.movementsValueChangePercent).toBe(0);
    expect(metricas.trends.movementsCountChangePercent).toBe(0);
    expect(metricas.trends.inventoryValueChangePercent).toBe(-100);

    const vazio = calcularMetricasFinanceiras([], [], agora);
    expect(vazio.trends).toEqual({
      inventoryValueChange: 0,
      inventoryValueChangePercent: 0,
      movementsValueChange: 0,
      movementsValueChangePercent: 0,
      movementsCountChange: 0,
      movementsCountChangePercent: 0,
    });
  });
});

describe('calcularDadosDashboard', () => {
  const agora = new Date(2026, 5, 15, 12);

  it('conta estoque baixo, vencendo em 30 dias (só com saldo) e movimentações dos últimos 7 dias', () => {
    const produtos = [
      produto('vence-com-saldo', { expirationDate: '2026-07-01T12:00:00', quantity: 5 }),
      produto('vence-sem-saldo', { expirationDate: '2026-07-01T12:00:00', quantity: 0 }),
      produto('vence-longe', { expirationDate: '2026-08-30T12:00:00' }),
      produto('baixo', { status: 'low-stock' }),
    ];
    const movimentos = [
      movimento('2026-06-10T12:00:00', 1),
      movimento('2026-06-01T12:00:00', 1),
    ];

    const dados = calcularDadosDashboard(produtos, movimentos, agora);

    expect(dados.totalProducts).toBe(4);
    expect(dados.lowStockProducts).toBe(1);
    expect(dados.expiringProducts).toBe(1);
    expect(dados.recentMovements).toBe(1);
  });

  it('agrupa por categoria (sem categoria vira "sem categoria") e ordena por valor', () => {
    const produtos = [
      produto('g1', { category: 'general', totalValue: 10 }),
      produto('t1', { category: 'technical', totalValue: 70 }),
      produto('x', { category: '' as Product['category'], totalValue: 20 }),
    ];

    const dados = calcularDadosDashboard(produtos, [], agora);

    expect(dados.categories).toEqual({ general: 1, technical: 1 });
    expect(dados.categoryValues).toEqual({ general: 10, technical: 70 });
    expect(dados.allCategories).toEqual({ general: 1, technical: 1, 'sem categoria': 1 });
    expect(dados.allCategoryValues).toEqual({ general: 10, technical: 70, 'sem categoria': 20 });
    expect(dados.totalInventoryValue).toBe(100);
    expect(dados.averageProductValue).toBeCloseTo(33.333, 2);
    expect(dados.topValueProducts.map(p => p.id)).toEqual(['t1', 'x', 'g1']);
    expect(dados.lowValueProducts.map(p => p.id)).toEqual(['g1', 'x', 't1']);
  });

  it('sem produtos o valor médio é 0', () => {
    expect(calcularDadosDashboard([], [], agora).averageProductValue).toBe(0);
  });
});
