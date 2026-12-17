/**
 * Valor efetivo da cotação: o total da proposta vencedora quando já escolhida,
 * senão o estimado, senão R$0,00. `??` (não `||`) porque um total final de
 * R$0,00 é um valor legítimo (ex.: item doado, desconto integral) e não deve
 * cair para o estimado. Mesma regra de getQuotationAmountFromRow e das RPCs
 * de decisão: COALESCE(final_total_amount, estimated_total, 0).
 */
export const getQuotationAmount = (quotation: {
  finalTotalAmount?: number | null;
  estimatedTotalAmount?: number | null;
}): number => quotation.finalTotalAmount ?? quotation.estimatedTotalAmount ?? 0;
