import { describe, expect, it } from 'vitest';
import { getQuotationAmountFromRow } from './getQuotationAmountFromRow';

// Regra do "valor real" de uma linha de quotations — a mesma que a RPC
// quotation_record_decision aplica no SQL desde 20260902150000:
// COALESCE(final_total_amount, estimated_total, 0).
// `??` (não `||`) porque R$0,00 é um valor legítimo e não pode cair para o
// próximo campo — semântica alinhada com getQuotationAmount.
describe('getQuotationAmountFromRow', () => {
  it('usa final_total_amount quando definido', () => {
    expect(getQuotationAmountFromRow({ final_total_amount: 500, estimated_total: 1000 })).toBe(500);
  });

  it('cai para estimated_total quando não há preço final', () => {
    expect(getQuotationAmountFromRow({ final_total_amount: null, estimated_total: 1000 })).toBe(1000);
  });

  it('retorna 0 quando os dois campos estão vazios', () => {
    expect(getQuotationAmountFromRow({ final_total_amount: null, estimated_total: null })).toBe(0);
  });

  it('trata final_total_amount de R$0,00 como valor legítimo (não cai para o estimado)', () => {
    expect(getQuotationAmountFromRow({ final_total_amount: 0, estimated_total: 1000 })).toBe(0);
  });
});
