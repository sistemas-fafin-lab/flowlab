import { describe, expect, it } from 'vitest';
import { estimatedTotalFromItems } from './estimatedTotal';

// Mesma regra do gatilho quotation_items_recalcular_estimated_total:
// SUM(quantity * estimated_unit_price), que ignora itens sem preço estimado
// e dá NULL quando nenhum item tem estimativa.
describe('estimatedTotalFromItems', () => {
  it('soma quantidade × preço estimado dos itens', () => {
    // COT-202612-POPS: 10 un × R$ 3,75
    expect(estimatedTotalFromItems([{ quantity: 10, estimatedUnitPrice: 3.75 }])).toBe(37.5);
  });

  it('deixa de fora os itens sem preço estimado', () => {
    expect(
      estimatedTotalFromItems([
        { quantity: 2, estimatedUnitPrice: 50 },
        { quantity: 5, estimatedUnitPrice: null },
        { quantity: 3 },
      ])
    ).toBe(100);
  });

  it('não tem valor quando nenhum item tem preço estimado (Iniciar Cotação da SC)', () => {
    expect(estimatedTotalFromItems([{ quantity: 4, estimatedUnitPrice: null }])).toBeUndefined();
    expect(estimatedTotalFromItems([])).toBeUndefined();
  });

  // Produto sem preço no cadastro tem unit_price 0, e a cotação grava o item com
  // estimated_unit_price NULL: R$ 0,00 não é estimativa.
  it('trata preço estimado de R$ 0,00 como sem estimativa', () => {
    expect(estimatedTotalFromItems([{ quantity: 4, estimatedUnitPrice: 0 }])).toBeUndefined();
    expect(
      estimatedTotalFromItems([
        { quantity: 4, estimatedUnitPrice: 0 },
        { quantity: 2, estimatedUnitPrice: 10 },
      ])
    ).toBe(20);
  });
});
