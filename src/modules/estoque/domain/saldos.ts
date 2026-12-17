// Saldo por local (product_stock): regras puras sobre as linhas já lidas.

export interface LinhaSaldo {
  product_id: string;
  quantity: number | null;
}

/**
 * Acumula em `totais` o saldo de cada produto das `linhas` (quantidade nula conta 0). Usado
 * página a página, porque o PostgREST corta a resposta em 1.000 linhas.
 */
export function somarSaldoPorProduto(
  totais: Record<string, number>,
  linhas: LinhaSaldo[],
): Record<string, number> {
  for (const linha of linhas) {
    totais[linha.product_id] = (totais[linha.product_id] ?? 0) + (linha.quantity ?? 0);
  }
  return totais;
}
