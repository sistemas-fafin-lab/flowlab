import { describe, expect, it } from 'vitest';
import { somarSaldoPorProduto } from './saldos';

describe('somarSaldoPorProduto', () => {
  it('soma o saldo de cada produto entre os locais, acumulando sobre o total já lido', () => {
    const totais = { p1: 2 };
    const resultado = somarSaldoPorProduto(totais, [
      { product_id: 'p1', quantity: 3 },
      { product_id: 'p2', quantity: 4 },
      { product_id: 'p2', quantity: null },
    ]);

    expect(resultado).toEqual({ p1: 5, p2: 4 });
  });
});
