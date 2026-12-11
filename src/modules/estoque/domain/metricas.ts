// Métricas do Dashboard de estoque: regras puras sobre os produtos e as movimentações já
// carregados. `agora` entra por parâmetro para o cálculo não depender do relógio.

import type { DashboardData, FinancialMetrics, Product, StockMovement } from '../../../types';

const DIAS_PARA_VENCER = 30;
const DIAS_MOVIMENTACAO_RECENTE = 7;

const percentual = (atual: number, anterior: number) =>
  anterior > 0 ? ((atual - anterior) / anterior) * 100 : 0;

/**
 * Valor do inventário e das movimentações no mês de `agora` contra o mês anterior. O valor
 * do inventário no mês anterior é estimado: valor atual + movimentado no mês − movimentado
 * no mês anterior.
 */
export function calcularMetricasFinanceiras(
  products: Product[],
  movements: StockMovement[],
  agora: Date,
): FinancialMetrics {
  const mesAtual = agora.getMonth();
  const anoAtual = agora.getFullYear();
  const mesAnterior = mesAtual === 0 ? 11 : mesAtual - 1;
  const anoDoMesAnterior = mesAtual === 0 ? anoAtual - 1 : anoAtual;

  const doMes = (mes: number, ano: number) =>
    movements.filter(m => {
      const data = new Date(m.date);
      return data.getMonth() === mes && data.getFullYear() === ano;
    });
  const soma = (lista: StockMovement[]) => lista.reduce((total, m) => total + m.totalValue, 0);

  const valorInventario = products.reduce((total, p) => total + p.totalValue, 0);
  const movimentosDoMes = doMes(mesAtual, anoAtual);
  const movimentosDoMesAnterior = doMes(mesAnterior, anoDoMesAnterior);
  const valorMovimentado = soma(movimentosDoMes);
  const valorMovimentadoAnterior = soma(movimentosDoMesAnterior);
  const valorInventarioAnterior = valorInventario + valorMovimentado - valorMovimentadoAnterior;

  return {
    currentMonth: {
      inventoryValue: valorInventario,
      movementsValue: valorMovimentado,
      movementsCount: movimentosDoMes.length,
    },
    previousMonth: {
      inventoryValue: valorInventarioAnterior,
      movementsValue: valorMovimentadoAnterior,
      movementsCount: movimentosDoMesAnterior.length,
    },
    trends: {
      inventoryValueChange: valorInventario - valorInventarioAnterior,
      inventoryValueChangePercent: percentual(valorInventario, valorInventarioAnterior),
      movementsValueChange: valorMovimentado - valorMovimentadoAnterior,
      movementsValueChangePercent: percentual(valorMovimentado, valorMovimentadoAnterior),
      movementsCountChange: movimentosDoMes.length - movimentosDoMesAnterior.length,
      movementsCountChangePercent: percentual(movimentosDoMes.length, movimentosDoMesAnterior.length),
    },
  };
}

/** Números e agrupamentos dos cartões e gráficos do Dashboard. */
export function calcularDadosDashboard(
  products: Product[],
  movements: StockMovement[],
  agora: Date,
): DashboardData {
  const limiteVencimento = new Date(agora);
  limiteVencimento.setDate(limiteVencimento.getDate() + DIAS_PARA_VENCER);
  const inicioRecentes = new Date(agora);
  inicioRecentes.setDate(inicioRecentes.getDate() - DIAS_MOVIMENTACAO_RECENTE);

  const totalProducts = products.length;
  const lowStockProducts = products.filter(p => p.status === 'low-stock').length;
  // Produto sem saldo não conta como "vencendo".
  const expiringProducts = products.filter(
    p => p.quantity > 0 && new Date(p.expirationDate) <= limiteVencimento,
  ).length;
  const recentMovements = movements.filter(m => new Date(m.date) >= inicioRecentes).length;

  const allCategories: Record<string, number> = {};
  const allCategoryValues: Record<string, number> = {};
  for (const p of products) {
    const categoria = p.category || 'sem categoria';
    allCategories[categoria] = (allCategories[categoria] || 0) + 1;
    allCategoryValues[categoria] = (allCategoryValues[categoria] || 0) + p.totalValue;
  }

  const daCategoria = (categoria: Product['category']) => products.filter(p => p.category === categoria);
  const valorDe = (lista: Product[]) => lista.reduce((total, p) => total + p.totalValue, 0);

  const metricas = calcularMetricasFinanceiras(products, movements, agora);
  const porValor = [...products].sort((a, b) => b.totalValue - a.totalValue);
  const totalInventoryValue = metricas.currentMonth.inventoryValue;

  return {
    totalProducts,
    lowStockProducts,
    expiringProducts,
    recentMovements,
    categories: {
      general: daCategoria('general').length,
      technical: daCategoria('technical').length,
    },
    totalInventoryValue,
    monthlyInventoryChange: metricas.trends.inventoryValueChange,
    monthlyInventoryChangePercent: metricas.trends.inventoryValueChangePercent,
    totalMovementsValue: metricas.currentMonth.movementsValue,
    monthlyMovementsValue: metricas.currentMonth.movementsValue,
    monthlyMovementsChange: metricas.trends.movementsValueChange,
    monthlyMovementsChangePercent: metricas.trends.movementsValueChangePercent,
    averageProductValue: totalProducts > 0 ? totalInventoryValue / totalProducts : 0,
    topValueProducts: porValor.slice(0, 5),
    lowValueProducts: porValor.slice(-5).reverse(),
    categoryValues: {
      general: valorDe(daCategoria('general')),
      technical: valorDe(daCategoria('technical')),
    },
    allCategories,
    allCategoryValues,
  };
}
