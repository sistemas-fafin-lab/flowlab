import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../hooks/useAuth';
import {
  MANAGER_APPROVAL_LEVEL,
  type Quotation,
  type QuotationApproval,
  type QuotationPermissions,
  type QuotationStatus,
  type RequesterManager,
} from '../types';
import { generateApprovalHash } from '../utils/generateApprovalHash';
import { getQuotationAmount } from '../utils/getQuotationAmount';
import { getRequiredApprovalLevel } from '../utils/approvalLevel';
import { triggerRuleMessage } from '../utils/triggerRuleMessage';
import { approvalsAfterManagerDecision, quotationAfterRevert, revertsToReview } from '../utils/approvalOutcome';
import {
  canApproveOrReject,
  canCancel,
  canSubmitForApproval,
  getPreviousStatus,
  isManagerApprovalStage,
} from '../workflow/stateMachine';
import type { AddAuditLog } from './useQuotationProposals';
import { useQuotationNotifications } from './useQuotationNotifications';

// Retorno de quotation_record_decision(), que persiste no mesmo statement o
// registro em quotation_approvals (não tipado em database.types.ts).
type QuotationDecisionRow = {
  id: string;
  created_at: string;
};

// Retorno de quotation_record_manager_decision() (etapa do gestor).
// new_status é o desfecho: approved (etapa 2 dispensada — waived_approval_*
// é a linha de alçada gravada em nome do gestor), awaiting_approval ou
// under_review (rejeitada).
type QuotationManagerDecisionRow = {
  approval_id: string;
  approval_created_at: string;
  new_status: QuotationStatus;
  decided_by_admin: boolean;
  waived_approval_id: string | null;
  waived_approval_created_at: string | null;
};

// Gravado em quotation_approvals.approver_role (VARCHAR(50)): o nome do cargo de quem decide.
const cargoDoAprovador = (perfil: { roleName?: string } | null): string | null =>
  perfil?.roleName ? perfil.roleName.slice(0, 50) : null;

interface Deps {
  quotations: Quotation[];
  setQuotations: Dispatch<SetStateAction<Quotation[]>>;
  getPermissions: (quotation?: Quotation) => QuotationPermissions;
  addAuditLog: AddAuditLog;
}

// Envio para aprovação, decisão do gestor e por alçada, troca de gestor, voltar
// etapa e cancelar, com os avisos por email. Composto por useQuotation, que é
// dono do estado das cotações; as regras ficam em utils/approvalOutcome.
export const useQuotationApproval = ({ quotations, setQuotations, getPermissions, addAuditLog }: Deps) => {
  const { user, userProfile } = useAuth();
  const {
    emailWarning,
    dismissEmailWarning,
    notifyRequesterManager,
    notifyBuyerOfManagerRejection,
    notifyAlcadaApprovers,
  } = useQuotationNotifications();

  // Apaga a linha da etapa do gestor (o histórico da decisão fica na
  // auditoria). Melhor esforço: uma linha velha só afeta a exibição, e a RPC
  // da etapa faz upsert por (quotation_id, level) na próxima decisão.
  const clearManagerApproval = useCallback(async (quotationId: string): Promise<void> => {
    const { error: deleteError } = await supabase
      .from('quotation_approvals')
      .delete()
      .eq('quotation_id', quotationId)
      .eq('level', MANAGER_APPROVAL_LEVEL);

    if (deleteError) {
      console.error('Error clearing manager approval:', deleteError);
    }
  }, []);

  const submitForApproval = useCallback(async (
    quotationId: string,
    requesterManager: RequesterManager,
  ): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!canSubmitForApproval(quotation.status)) {
      throw new Error('Cotação não pode ser submetida para aprovação neste status');
    }

    if (!quotation.selectedProposalId) {
      throw new Error('É necessário selecionar uma proposta vencedora');
    }

    if (!requesterManager.id) {
      throw new Error('Selecione o gestor do pedido antes de enviar para aprovação');
    }

    // Cada envio abre uma etapa do gestor nova: uma decisão anterior (rejeição,
    // ou aprovação desfeita por revert) não pode aparecer como a deste envio.
    await clearManagerApproval(quotationId);

    // Persist status change to DB — o envio vai para a etapa do gestor do
    // pedido; o e-mail de alçada só sai quando o gestor aprovar.
    const { error: dbError } = await supabase
      .from('quotations')
      .update({ status: 'awaiting_manager_approval', requester_manager_id: requesterManager.id })
      .eq('id', quotationId);

    if (dbError) {
      console.error('Error submitting for approval:', dbError);
      throw new Error(triggerRuleMessage(dbError) ?? 'Erro ao enviar para aprovação');
    }

    const approval: QuotationApproval = {
      id: crypto.randomUUID(),
      quotationId,
      level: MANAGER_APPROVAL_LEVEL,
      status: 'pending',
      amount: getQuotationAmount(quotation),
      createdAt: new Date().toISOString(),
    };

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          status: 'awaiting_manager_approval',
          requesterManagerId: requesterManager.id,
          requesterManagerName: requesterManager.name,
          currentApprovalLevel: quotation.requiredApprovalLevel,
          approvals: [approval],
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'submitted_for_manager_approval', {
      level: quotation.requiredApprovalLevel,
      amount: getQuotationAmount(quotation),
      requesterManagerId: requesterManager.id,
      requesterManagerName: requesterManager.name,
    }, {
      previousStatus: quotation.status,
      newStatus: 'awaiting_manager_approval',
    });

    // Sem await: o email não segura o fechamento do modal nem a resposta.
    void notifyRequesterManager(quotation, requesterManager.id);
  }, [quotations, setQuotations, addAuditLog, clearManagerApproval, notifyRequesterManager]);

  // Troca o gestor do pedido de uma cotação já parada na etapa do gestor
  // (gestor de férias, desligado...). O filtro por status no update evita
  // trocar o gestor de uma cotação que acabou de ser decidida.
  const changeRequesterManager = useCallback(async (
    quotationId: string,
    requesterManager: RequesterManager,
  ): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!getPermissions(quotation).canChangeRequesterManager) {
      throw new Error('O gestor do pedido só pode ser trocado enquanto a cotação aguarda a aprovação do gestor');
    }

    if (!requesterManager.id) {
      throw new Error('Selecione o novo gestor do pedido');
    }

    if (requesterManager.id === quotation.requesterManagerId) {
      throw new Error('Escolha um gestor diferente do atual');
    }

    const { data: updated, error: dbError } = await supabase
      .from('quotations')
      .update({ requester_manager_id: requesterManager.id })
      .eq('id', quotationId)
      .eq('status', 'awaiting_manager_approval')
      .select('id');

    if (dbError) {
      console.error('Error changing requester manager:', dbError);
      throw new Error(triggerRuleMessage(dbError) ?? 'Erro ao trocar o gestor do pedido');
    }

    if (!updated || updated.length === 0) {
      throw new Error('A cotação não está mais aguardando a aprovação do gestor');
    }

    setQuotations(prev => prev.map(q => (
      q.id === quotationId
        ? { ...q, requesterManagerId: requesterManager.id, requesterManagerName: requesterManager.name, updatedAt: new Date().toISOString() }
        : q
    )));

    await addAuditLog(quotationId, 'requester_manager_changed', {
      previousRequesterManagerId: quotation.requesterManagerId ?? null,
      previousRequesterManagerName: quotation.requesterManagerName ?? null,
      requesterManagerId: requesterManager.id,
      requesterManagerName: requesterManager.name,
    }, {
      previousRequesterManagerName: quotation.requesterManagerName,
      requesterManagerName: requesterManager.name,
    });

    // Sem await: o email não segura o fechamento do modal nem a resposta.
    void notifyRequesterManager(quotation, requesterManager.id);
  }, [quotations, setQuotations, getPermissions, addAuditLog, notifyRequesterManager]);

  // Decisão da etapa do gestor do pedido via RPC atômica
  // quotation_record_manager_decision — quem pode decidir (gestor ou admin),
  // o status exigido e o valor real são conferidos lá; o client só reflete o
  // status devolvido. `now`/`signatureHash` seguem a mesma regra da alçada.
  const applyManagerDecision = useCallback(async (
    quotation: Quotation,
    decision: 'approved' | 'rejected',
    comment: string | undefined,
    now: string,
    signatureHash: string | null,
  ): Promise<QuotationManagerDecisionRow> => {
    if (!user || !userProfile) throw new Error('Usuário não autenticado');

    const approvalAmount = getQuotationAmount(quotation);

    const { data: result, error: decisionError } = await supabase
      .rpc('quotation_record_manager_decision', {
        p_quotation_id: quotation.id,
        p_decision: decision,
        // Chave da linha de alçada caso a RPC dispense a etapa 2, derivada do
        // mesmo valor que a RPC confere (não de requiredApprovalLevel, que
        // fica defasado até o refetch depois de uma troca de vencedora) — é
        // a mesma chave que a reversão calcula a partir do valor recarregado.
        p_level: getRequiredApprovalLevel(approvalAmount),
        p_approver_id: user.id,
        p_approver_name: userProfile.name,
        p_approver_role: cargoDoAprovador(userProfile),
        p_max_amount: approvalAmount,
        p_comment: comment ?? null,
        p_decided_at: now,
        p_signature_hash: signatureHash,
      })
      .single<QuotationManagerDecisionRow>();

    if (decisionError) {
      console.error(`Error persisting quotation manager ${decision}:`, decisionError);
      // Mensagens pt-BR específicas da RPC (não é o gestor, status mudou,
      // valor desatualizado, rejeição sem motivo) — repassar.
      throw new Error(decisionError.message || (decision === 'approved' ? 'Erro ao registrar aprovação' : 'Erro ao registrar rejeição'));
    }

    const newApproval: QuotationApproval = {
      id: result.approval_id,
      quotationId: quotation.id,
      level: MANAGER_APPROVAL_LEVEL,
      status: decision,
      approverId: user.id,
      approverName: userProfile.name,
      approverRole: cargoDoAprovador(userProfile),
      amount: approvalAmount,
      comment,
      createdAt: result.approval_created_at,
      ...(decision === 'approved'
        ? { approvedAt: now, signatureHash: signatureHash ?? undefined }
        : { rejectedAt: now }),
    };

    // Etapa 2 dispensada: a RPC gravou também a linha de alçada em nome de
    // quem aprovou, com a mesma assinatura e o mesmo instante.
    const waivedApproval: QuotationApproval | null = result.waived_approval_id
      ? {
          ...newApproval,
          id: result.waived_approval_id,
          level: getRequiredApprovalLevel(approvalAmount),
          createdAt: result.waived_approval_created_at ?? now,
          stageWaived: true,
        }
      : null;

    setQuotations(prev => prev.map(q => {
      if (q.id === quotation.id) {
        return {
          ...q,
          status: result.new_status,
          approvals: approvalsAfterManagerDecision(q.approvals, newApproval, waivedApproval),
          updatedAt: now,
        };
      }
      return q;
    }));

    await addAuditLog(quotation.id, decision === 'approved' ? 'manager_approved' : 'manager_rejected', {
      comment,
      ...(result.decided_by_admin ? { note: 'Decisão tomada por admin no lugar do gestor do pedido' } : {}),
    }, {
      previousStatus: quotation.status,
      newStatus: result.new_status,
      amount: approvalAmount,
      ...(comment ? { comment } : {}),
      decidedByAdminOnBehalf: result.decided_by_admin,
    });

    if (waivedApproval) {
      await addAuditLog(quotation.id, 'approval_stage_waived', {
        note: result.decided_by_admin
          ? 'Etapa 2 dispensada: admin, decidindo no lugar do gestor, com alçada'
          : 'Etapa 2 dispensada: gestor com alçada',
        level: waivedApproval.level,
      }, {
        previousStatus: quotation.status,
        newStatus: result.new_status,
        amount: approvalAmount,
      });
    }

    return result;
  }, [user, setQuotations, userProfile, addAuditLog]);

  // Persiste a decisão via RPC atômica e reflete no estado local. Comum a
  // approveQuotation/rejectQuotation; `now` entra como parâmetro (em vez de
  // ser gerado aqui) porque no caso de aprovação ele já foi usado para gerar
  // o signatureHash — os dois precisam ser exatamente o mesmo instante.
  const applyQuotationDecision = useCallback(async (
    quotation: Quotation,
    decision: 'approved' | 'rejected',
    comment: string | undefined,
    now: string,
    signatureHash: string | null,
  ): Promise<void> => {
    if (!user || !userProfile) throw new Error('Usuário não autenticado');

    const approvalAmount = getQuotationAmount(quotation);

    const { data: insertedApproval, error: approvalError } = await supabase
      .rpc('quotation_record_decision', {
        p_quotation_id: quotation.id,
        p_decision: decision,
        p_level: quotation.requiredApprovalLevel,
        p_approver_id: user.id,
        p_approver_name: userProfile.name,
        p_approver_role: cargoDoAprovador(userProfile),
        p_max_amount: approvalAmount,
        p_comment: comment ?? null,
        p_decided_at: now,
        p_signature_hash: signatureHash,
      })
      .single<QuotationDecisionRow>();

    if (approvalError) {
      console.error(`Error persisting quotation ${decision}:`, approvalError);
      // quotation_record_decision devolve mensagens específicas (alçada
      // excedida, status mudou enquanto o modal estava aberto, valor
      // desatualizado) — repassar em vez de trocar por um texto genérico,
      // senão o usuário nunca sabe por que a aprovação foi recusada.
      throw new Error(approvalError.message || (decision === 'approved' ? 'Erro ao registrar aprovação' : 'Erro ao registrar rejeição'));
    }

    const newApproval: QuotationApproval = {
      id: insertedApproval.id,
      quotationId: quotation.id,
      level: quotation.requiredApprovalLevel,
      status: decision,
      approverId: user.id,
      approverName: userProfile.name,
      approverRole: cargoDoAprovador(userProfile),
      amount: approvalAmount,
      comment,
      createdAt: insertedApproval.created_at,
      ...(decision === 'approved'
        ? { approvedAt: now, signatureHash: signatureHash ?? undefined }
        : { rejectedAt: now }),
    };

    setQuotations(prev => prev.map(q => {
      if (q.id === quotation.id) {
        return {
          ...q,
          status: decision,
          approvals: [...q.approvals.filter(a => a.level !== quotation.requiredApprovalLevel), newApproval],
          updatedAt: now,
        };
      }
      return q;
    }));
  }, [user, userProfile, setQuotations]);

  // Devolve o status em que a cotação ficou — na etapa do gestor, é o
  // desfecho decidido pela RPC (aprovada direto ou seguiu para a alçada).
  const approveQuotation = useCallback(async (quotationId: string, comment?: string): Promise<QuotationStatus> => {
    if (!user || !userProfile) throw new Error('Usuário não autenticado');

    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const permissions = getPermissions(quotation);
    if (!permissions.canApprove) {
      throw new Error('Você não tem permissão para aprovar esta cotação');
    }

    const now = new Date().toISOString();
    const approvalAmount = getQuotationAmount(quotation);
    const signatureHash = await generateApprovalHash({
      quotationId,
      approverId: user.id,
      approverName: userProfile.name,
      amount: approvalAmount,
      timestamp: now,
    });

    if (isManagerApprovalStage(quotation.status)) {
      const result = await applyManagerDecision(quotation, 'approved', comment, now, signatureHash);
      // Etapa 2 dispensada (approved) não gera e-mail de alçada.
      if (result.new_status === 'awaiting_approval') {
        await notifyAlcadaApprovers({ ...quotation, status: result.new_status });
      }
      return result.new_status;
    }

    await applyQuotationDecision(quotation, 'approved', comment, now, signatureHash);

    await addAuditLog(quotationId, 'approved', { comment }, {
      previousStatus: 'awaiting_approval',
      newStatus: 'approved',
      amount: approvalAmount,
    });

    return 'approved';
  }, [quotations, user, userProfile, getPermissions, addAuditLog, applyQuotationDecision, applyManagerDecision, notifyAlcadaApprovers]);

  const rejectQuotation = useCallback(async (quotationId: string, comment: string): Promise<void> => {
    if (!user || !userProfile) throw new Error('Usuário não autenticado');

    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!canApproveOrReject(quotation.status)) {
      throw new Error('Cotação não pode ser rejeitada neste status');
    }

    const now = new Date().toISOString();

    if (isManagerApprovalStage(quotation.status)) {
      if (!comment.trim()) throw new Error('Informe o motivo da rejeição');
      await applyManagerDecision(quotation, 'rejected', comment, now, null);
      // Sem await: o email não segura o fechamento do modal nem a resposta.
      void notifyBuyerOfManagerRejection(quotation, { rejectedByName: userProfile.name, comment });
      return;
    }

    await applyQuotationDecision(quotation, 'rejected', comment, now, null);

    await addAuditLog(quotationId, 'rejected', { comment }, {
      previousStatus: quotation.status,
      newStatus: 'rejected',
      comment,
    });
  }, [quotations, user, userProfile, addAuditLog, applyQuotationDecision, applyManagerDecision, notifyBuyerOfManagerRejection]);

  const revertStatus = useCallback(async (quotationId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const defaultPreviousStatus = getPreviousStatus(quotation.status);
    if (!defaultPreviousStatus) throw new Error('Não é possível retornar desta etapa');
    // Ao desfazer uma aprovação, substituído pelo destino devolvido pela RPC.
    let previousStatus: QuotationStatus = defaultPreviousStatus;

    const updates: Record<string, unknown> = { status: previousStatus };

    // When reverting from either approval stage back to under_review,
    // clear the selected proposal so the analyst can re-evaluate
    const backToReview = revertsToReview(quotation.status);
    if (backToReview) {
      updates.selected_proposal_id = null;
      updates.final_total_amount = null;
    }

    // Reverter uma cotação aprovada volta o status para awaiting_approval,
    // mas sem isso o registro de aprovação do nível (nome, hash) continuava
    // valendo — a timeline mostrava o nível como aprovado com os botões de
    // decisão ativos ao mesmo tempo, e uma reaprovação sobrescreveria a
    // assinatura anterior sem deixar rastro (quotation_record_decision faz
    // upsert por nível). Os dois passos (apagar o registro + voltar o
    // status) vão na RPC quotation_revert_from_approved, que roda os dois
    // numa transação única — sem isso, um UPDATE falhando depois do DELETE
    // deixaria a cotação aprovada sem registro de assinatura.
    let revertError: { message?: string } | null = null;
    let revertMessage: string | null = null;
    if (quotation.status === 'approved') {
      // O destino vem da RPC: awaiting_approval (aprovação real de alçada) ou
      // awaiting_manager_approval (etapa 2 dispensada pela alçada do gestor).
      const { data, error } = await supabase.rpc('quotation_revert_from_approved', {
        p_quotation_id: quotationId,
        p_level: quotation.requiredApprovalLevel,
      });
      revertError = error;
      if (!error && data) previousStatus = data as QuotationStatus;
      // A RPC devolve mensagens pt-BR específicas (nível sem aprovação,
      // status mudou) — repassar em vez de trocar por texto genérico.
      revertMessage = error?.message ?? null;
    } else {
      const { error } = await supabase
        .from('quotations')
        .update(updates)
        .eq('id', quotationId);
      revertError = error;
      // Mensagens do PostgREST são em inglês — manter o texto pt-BR fixo.
    }

    if (revertError) {
      console.error('Error reverting quotation status:', revertError);
      throw new Error(revertMessage ?? 'Erro ao retornar etapa da cotação');
    }

    // Voltar para análise limpa a vencedora — o "de acordo" do gestor foi dado
    // sobre ela e não pode sobreviver à troca.
    if (backToReview) {
      await clearManagerApproval(quotationId);
    }

    // If reverting from an approval stage, reset proposal statuses back to submitted
    if (backToReview) {
      const proposalIds = quotation.proposals.map(p => p.id);
      if (proposalIds.length > 0) {
        await supabase
          .from('quotation_proposals')
          .update({ is_winner: false, status: 'submitted', selected_at: null })
          .in('id', proposalIds);
      }
    }

    const revertedAt = new Date().toISOString();
    setQuotations(prev => prev.map(q => (
      q.id === quotationId ? quotationAfterRevert(q, quotation.status, previousStatus, revertedAt) : q
    )));

    await addAuditLog(quotationId, 'updated', {
      note: `Status revertido de "${quotation.status}" para "${previousStatus}"`,
    }, {
      previousStatus: quotation.status,
      newStatus: previousStatus,
    });
  }, [quotations, setQuotations, addAuditLog, clearManagerApproval]);

  const cancelQuotation = useCallback(async (quotationId: string, reason: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!canCancel(quotation.status)) {
      throw new Error('Cotação não pode ser cancelada neste status');
    }

    const { error: dbError } = await supabase
      .from('quotations')
      .update({ status: 'cancelled' })
      .eq('id', quotationId);

    if (dbError) {
      console.error('Error cancelling quotation:', dbError);
      throw new Error('Erro ao cancelar cotação');
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          status: 'cancelled',
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'cancelled', { reason }, {
      previousStatus: quotation.status,
      newStatus: 'cancelled',
      comment: reason,
    });
  }, [quotations, setQuotations, addAuditLog]);

  return {
    emailWarning,
    dismissEmailWarning,
    submitForApproval,
    changeRequesterManager,
    approveQuotation,
    rejectQuotation,
    revertStatus,
    cancelQuotation,
  };
};
