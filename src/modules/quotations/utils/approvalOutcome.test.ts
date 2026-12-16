import { describe, expect, it } from 'vitest';
import {
  approvalsAfterManagerDecision,
  approvalsAfterRevert,
  getApprovalSuccessMessage,
  quotationAfterRevert,
} from './approvalOutcome';
import { Quotation, QuotationApproval, SupplierProposal } from '../types';

const approval = (level: QuotationApproval['level'], overrides: Partial<QuotationApproval> = {}): QuotationApproval => ({
  id: `id-${level}`,
  quotationId: 'q1',
  level,
  status: 'approved',
  amount: 1000,
  createdAt: '2026-10-07T12:00:00.000Z',
  ...overrides,
});

describe('getApprovalSuccessMessage', () => {
  it('aprovação que concluiu a cotação (alçada, ou gestor com alçada)', () => {
    expect(getApprovalSuccessMessage('approved')).toBe('Cotação aprovada com sucesso!');
  });

  it('aprovação do gestor que seguiu para a alçada', () => {
    expect(getApprovalSuccessMessage('awaiting_approval')).toBe(
      'Aprovação do gestor registrada! A cotação seguiu para a aprovação por alçada.',
    );
  });
});

describe('approvalsAfterRevert', () => {
  const manager = approval('manager');
  const alcada = approval('level_2');
  const earlierRejection = approval('level_1', { status: 'rejected' });

  it('voltando para a alçada, apaga só a linha de alçada e mantém a do gestor', () => {
    expect(approvalsAfterRevert([manager, alcada], 'level_2', 'awaiting_approval')).toEqual([manager]);
  });

  it('voltando para a etapa do gestor (alçada dispensada), apaga as duas linhas', () => {
    expect(approvalsAfterRevert([manager, alcada], 'level_2', 'awaiting_manager_approval')).toEqual([]);
  });

  it('linhas de outros níveis de alçada continuam no histórico', () => {
    expect(approvalsAfterRevert([earlierRejection, manager, alcada], 'level_2', 'awaiting_manager_approval')).toEqual([
      earlierRejection,
    ]);
  });
});

describe('approvalsAfterManagerDecision', () => {
  const rejectedManager = approval('manager', { id: 'old-manager', status: 'rejected' });
  const earlierLevel1 = approval('level_1', { id: 'old-l1', status: 'rejected' });

  it('a decisão do gestor substitui a linha anterior do gestor e mantém as de alçada', () => {
    const decision = approval('manager', { id: 'new-manager' });
    expect(approvalsAfterManagerDecision([earlierLevel1, rejectedManager], decision, null)).toEqual([
      earlierLevel1,
      decision,
    ]);
  });

  it('com a etapa 2 dispensada, entra a linha de alçada no lugar da anterior do mesmo nível', () => {
    const decision = approval('manager', { id: 'new-manager' });
    const waived = approval('level_1', { id: 'waived', stageWaived: true });
    expect(approvalsAfterManagerDecision([earlierLevel1, rejectedManager], decision, waived)).toEqual([
      decision,
      waived,
    ]);
  });
});

describe('quotationAfterRevert', () => {
  const at = '2026-12-16T12:00:00.000Z';
  const proposal = (id: string, status: SupplierProposal['status']) =>
    ({ id, status, selectedAt: status === 'selected' ? '2026-12-15T10:00:00.000Z' : undefined }) as SupplierProposal;
  const quotation = (overrides: Partial<Quotation>): Quotation => ({
    id: 'q1',
    status: 'awaiting_manager_approval',
    selectedProposalId: 'p1',
    selectedSupplierId: 's1',
    selectedSupplierName: 'ATACADAO',
    selectedTotalAmount: 30,
    finalTotalAmount: 30,
    requiredApprovalLevel: 'level_1',
    proposals: [proposal('p1', 'selected'), proposal('p2', 'rejected')],
    approvals: [approval('manager', { status: 'pending' })],
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...overrides,
  }) as Quotation;

  it('da etapa do gestor para análise: limpa a vencedora, reabre as propostas e tira a linha do gestor', () => {
    const reverted = quotationAfterRevert(quotation({}), 'awaiting_manager_approval', 'under_review', at);

    expect(reverted.status).toBe('under_review');
    expect(reverted.updatedAt).toBe(at);
    expect(reverted.selectedProposalId).toBeUndefined();
    expect(reverted.selectedSupplierId).toBeUndefined();
    expect(reverted.selectedSupplierName).toBeUndefined();
    expect(reverted.selectedTotalAmount).toBeUndefined();
    expect(reverted.finalTotalAmount).toBeUndefined();
    expect(reverted.proposals).toEqual([
      { id: 'p1', status: 'submitted', selectedAt: undefined },
      { id: 'p2', status: 'submitted', selectedAt: undefined },
    ]);
    expect(reverted.approvals).toEqual([]);
  });

  it('da alçada para análise: a linha de alçada rejeitada continua no histórico', () => {
    const rejectedL1 = approval('level_1', { status: 'rejected' });
    const reverted = quotationAfterRevert(
      quotation({ status: 'awaiting_approval', approvals: [approval('manager'), rejectedL1] }),
      'awaiting_approval',
      'under_review',
      at,
    );

    expect(reverted.approvals).toEqual([rejectedL1]);
    expect(reverted.selectedProposalId).toBeUndefined();
  });

  it('de aprovada de volta para a alçada: mantém a vencedora e tira só a linha de alçada', () => {
    const manager = approval('manager');
    const reverted = quotationAfterRevert(
      quotation({ status: 'approved', approvals: [manager, approval('level_1')] }),
      'approved',
      'awaiting_approval',
      at,
    );

    expect(reverted.status).toBe('awaiting_approval');
    expect(reverted.selectedProposalId).toBe('p1');
    expect(reverted.proposals[0].status).toBe('selected');
    expect(reverted.approvals).toEqual([manager]);
  });

  it('de aprovada (etapa 2 dispensada) de volta para o gestor: tira as duas linhas', () => {
    const reverted = quotationAfterRevert(
      quotation({ status: 'approved', approvals: [approval('manager'), approval('level_1', { stageWaived: true })] }),
      'approved',
      'awaiting_manager_approval',
      at,
    );

    expect(reverted.status).toBe('awaiting_manager_approval');
    expect(reverted.selectedProposalId).toBe('p1');
    expect(reverted.approvals).toEqual([]);
  });

  it('nas outras etapas só muda o status', () => {
    const original = quotation({ status: 'under_review' });
    const reverted = quotationAfterRevert(original, 'under_review', 'waiting_responses', at);

    expect(reverted).toEqual({ ...original, status: 'waiting_responses', updatedAt: at });
  });
});
