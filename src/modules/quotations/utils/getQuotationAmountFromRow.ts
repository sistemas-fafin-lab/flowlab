// Valor real de uma linha de quotations vinda do banco (snake_case) — a
// mesma regra que a RPC quotation_record_decision aplica no SQL desde
// 20260902150000: COALESCE(final_total_amount, estimated_total, 0).
//
// Não há selected_price: a coluna nunca existiu, nem em produção.
// Pedir a coluna num select faz o PostgREST recusar a consulta inteira.
//
// `??` (não `||`) porque R$0,00 é um valor legítimo — mesma semântica
// documentada em getQuotationAmount.
export const getQuotationAmountFromRow = (row: {
  final_total_amount?: number | null;
  estimated_total?: number | null;
}): number =>
  row.final_total_amount ?? row.estimated_total ?? 0;
