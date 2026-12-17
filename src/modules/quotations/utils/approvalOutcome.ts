import { ApprovalLevel, MANAGER_APPROVAL_LEVEL, Quotation, QuotationApproval, QuotationStatus } from '../types';

/**
 * Mensagem de sucesso da assinatura a partir do status devolvido pela RPC de
 * decisão — o client só reflete o desfecho, não recalcula a regra de dispensa.
 */
export function getApprovalSuccessMessage(newStatus: QuotationStatus): string {
  return newStatus === 'awaiting_approval'
    ? 'Aprovação do gestor registrada! A cotação seguiu para a aprovação por alçada.'
    : 'Cotação aprovada com sucesso!';
}

/**
 * Linhas de quotation_approvals que sobram depois de desfazer uma aprovação,
 * espelhando o DELETE de quotation_revert_from_approved: volta para a alçada →
 * sai só a linha de alçada; volta para a etapa do gestor (etapa 2 dispensada)
 * → saem a linha de alçada e a do gestor.
 */
export function approvalsAfterRevert(
  approvals: QuotationApproval[],
  alcadaLevel: ApprovalLevel,
  newStatus: QuotationStatus,
): QuotationApproval[] {
  const removesManager = newStatus === 'awaiting_manager_approval';
  return approvals.filter(a => a.level !== alcadaLevel && !(removesManager && a.level === MANAGER_APPROVAL_LEVEL));
}

/**
 * Linhas de quotation_approvals depois da decisão do gestor (quotation_record_manager_decision):
 * a decisão nova substitui a linha anterior do gestor; com a etapa 2 dispensada, a linha de
 * alçada gravada em nome do gestor substitui a anterior do mesmo nível.
 */
export function approvalsAfterManagerDecision(
  approvals: QuotationApproval[],
  decision: QuotationApproval,
  waived: QuotationApproval | null,
): QuotationApproval[] {
  return [
    ...approvals.filter(a => a.level !== MANAGER_APPROVAL_LEVEL && a.level !== waived?.level),
    decision,
    ...(waived ? [waived] : []),
  ];
}

/** Voltar de uma das etapas de aprovação vai para análise e limpa a vencedora. */
export function revertsToReview(status: QuotationStatus): boolean {
  return status === 'awaiting_approval' || status === 'awaiting_manager_approval';
}

/**
 * A cotação no estado local depois de voltar uma etapa (revertStatus). Voltando de uma etapa
 * de aprovação para análise: sai a vencedora, as propostas voltam a "submitted" e sai a linha
 * do gestor (o "de acordo" foi dado sobre a vencedora). Desfazendo uma aprovação: saem as
 * linhas que quotation_revert_from_approved apagou. `from` é o status antes de voltar.
 */
export function quotationAfterRevert(
  quotation: Quotation,
  from: QuotationStatus,
  to: QuotationStatus,
  at: string,
): Quotation {
  const updated: Quotation = { ...quotation, status: to, updatedAt: at };

  if (revertsToReview(from)) {
    updated.selectedProposalId = undefined;
    updated.selectedSupplierId = undefined;
    updated.selectedSupplierName = undefined;
    updated.selectedTotalAmount = undefined;
    updated.finalTotalAmount = undefined;
    updated.proposals = quotation.proposals.map(p => ({ ...p, status: 'submitted' as const, selectedAt: undefined }));
    updated.approvals = quotation.approvals.filter(a => a.level !== MANAGER_APPROVAL_LEVEL);
  }

  if (from === 'approved') {
    updated.approvals = approvalsAfterRevert(quotation.approvals, quotation.requiredApprovalLevel, to);
  }

  return updated;
}
