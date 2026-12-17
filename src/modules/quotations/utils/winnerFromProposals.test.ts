import { describe, expect, it } from 'vitest';
import { winnerFromProposals } from './winnerFromProposals';

const propostas = [
  { id: 'p1', supplierId: 's1', supplierName: 'ATACADAO DA LIMPEZA', totalAmount: 30 },
  { id: 'p2', supplierId: 's2', supplierName: 'AC COELHO', totalAmount: 32 },
];

describe('winnerFromProposals', () => {
  it('o vencedor é o fornecedor da proposta selecionada', () => {
    expect(winnerFromProposals('p1', propostas)).toEqual({
      selectedSupplierId: 's1',
      selectedSupplierName: 'ATACADAO DA LIMPEZA',
      selectedTotalAmount: 30,
    });
  });

  it('sem proposta selecionada, não há vencedor', () => {
    expect(winnerFromProposals(null, propostas)).toEqual({
      selectedSupplierId: undefined,
      selectedSupplierName: undefined,
      selectedTotalAmount: undefined,
    });
  });

  it('proposta selecionada que não veio na carga (excluída) não inventa vencedor', () => {
    expect(winnerFromProposals('sumiu', propostas).selectedSupplierName).toBeUndefined();
  });

  it('proposta de R$ 0,00 mantém o valor 0', () => {
    expect(winnerFromProposals('p0', [{ id: 'p0', supplierId: 's0', supplierName: 'Doação', totalAmount: 0 }])
      .selectedTotalAmount).toBe(0);
  });
});
