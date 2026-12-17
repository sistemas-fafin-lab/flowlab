/**
 * Valor estimado da cotação: soma de quantidade × preço estimado dos itens.
 * É a mesma regra do gatilho quotation_items_recalcular_estimated_total, que
 * grava quotations.estimated_total; aqui ela serve só para o estado local da
 * tela logo depois de criar a cotação ou de mudar um item.
 *
 * Item sem preço estimado fica de fora, e sem nenhum item com preço não há
 * valor (undefined), como o NULL do SUM no banco. R$ 0,00 conta como sem
 * preço: a cotação grava estimated_unit_price NULL nesse caso (produto sem
 * preço no cadastro tem unit_price 0).
 */
export const estimatedTotalFromItems = (
  items: ReadonlyArray<{ quantity: number; estimatedUnitPrice?: number | null }>
): number | undefined =>
  items.reduce<number | undefined>(
    (sum, item) => (item.estimatedUnitPrice ? (sum ?? 0) + item.estimatedUnitPrice * item.quantity : sum),
    undefined
  );
