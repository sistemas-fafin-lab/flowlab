import type { Quotation, SupplierProposal } from '../types';

// Fornecedor e valor vencedores de uma cotação, tirados da proposta
// selected_proposal_id. quotations não tem colunas do vencedor
// (selected_supplier_id / selected_supplier_name nunca existiram, nem em
// produção), então a proposta é a única fonte.
export const winnerFromProposals = (
  selectedProposalId: string | null | undefined,
  proposals: Pick<SupplierProposal, 'id' | 'supplierId' | 'supplierName' | 'totalAmount'>[],
): Pick<Quotation, 'selectedSupplierId' | 'selectedSupplierName' | 'selectedTotalAmount'> => {
  const winner = selectedProposalId ? proposals.find(p => p.id === selectedProposalId) : undefined;
  return {
    selectedSupplierId: winner?.supplierId,
    selectedSupplierName: winner?.supplierName,
    selectedTotalAmount: winner?.totalAmount,
  };
};
