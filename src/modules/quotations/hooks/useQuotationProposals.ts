import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { supabase } from '../../../lib/supabase';
import type {
  InvitedSupplier,
  Quotation,
  QuotationActionType,
  QuotationAuditLog,
  SubmitProposalInput,
  SupplierProposal,
} from '../types';
import {
  planLegacyItems,
  priceProposal,
  proposalChangeError,
  proposalFieldsRow,
  proposalItemRows,
  renameLegacyItems,
  statusAfterNewProposal,
  type QuotationItemRow,
} from '../utils/proposals';

export interface SupplierOption {
  id: string;
  name: string;
  email: string;
  phone?: string;
}

export type AddAuditLog = (
  quotationId: string,
  action: QuotationActionType,
  details?: Record<string, unknown>,
  metadata?: QuotationAuditLog['metadata'],
) => Promise<void>;

interface Deps {
  quotations: Quotation[];
  setQuotations: Dispatch<SetStateAction<Quotation[]>>;
  suppliers: SupplierOption[];
  addAuditLog: AddAuditLog;
}

// Uma linha por vez, sem parar em erro, como o registro sempre fez.
const insertLegacyItems = async (rows: QuotationItemRow[]) => {
  for (const row of rows) {
    await supabase.from('quotation_items').insert(row);
  }
};

// Registrar, editar e excluir proposta de fornecedor. Composto por useQuotation,
// que é dono do estado das cotações; as regras ficam em utils/proposals.
export const useQuotationProposals = ({ quotations, setQuotations, suppliers, addAuditLog }: Deps) => {
  const renameQuotationItems = useCallback((quotationId: string, idMap: Record<string, string>) => {
    setQuotations(prev => prev.map(q => (
      q.id === quotationId ? { ...q, items: renameLegacyItems(q.items, idMap) } : q
    )));
  }, [setQuotations]);

  const submitProposal = useCallback(async (input: SubmitProposalInput): Promise<SupplierProposal> => {
    const quotation = quotations.find(q => q.id === input.quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    // Allow proposals in manual flow (draft) and API flow
    let supplier = quotation.invitedSuppliers.find(s => s.supplierId === input.supplierId);

    // If supplier is not yet invited, auto-add them (manual flow)
    if (!supplier) {
      const supplierData = suppliers.find(s => s.id === input.supplierId);
      if (!supplierData) throw new Error('Fornecedor não encontrado');

      const newInvite: InvitedSupplier = {
        id: crypto.randomUUID(),
        quotationId: input.quotationId,
        supplierId: input.supplierId,
        supplierName: supplierData.name,
        supplierEmail: supplierData.email,
        supplierPhone: supplierData.phone,
        invitedAt: new Date().toISOString(),
        status: 'responded',
      };

      setQuotations(prev => prev.map(q => (
        q.id === input.quotationId ? { ...q, invitedSuppliers: [...q.invitedSuppliers, newInvite] } : q
      )));

      supplier = newInvite;
    }

    const proposalId = crypto.randomUUID();
    const { items, totalAmount, maxDeliveryDays } = priceProposal(quotation.items, input, proposalId);
    const now = new Date().toISOString();

    const proposal: SupplierProposal = {
      id: proposalId,
      quotationId: input.quotationId,
      supplierId: input.supplierId,
      supplierName: supplier.supplierName,
      status: 'submitted',
      items,
      totalAmount,
      additionalCosts: input.additionalCosts,
      deliveryTime: input.deliveryTime,
      paymentTerms: input.paymentTerms,
      paymentMethod: input.paymentMethod,
      boletoDueDays: input.boletoDueDays,
      validUntil: input.validUntil,
      notes: input.notes,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    // Persist proposal to database
    try {
      const { error: proposalError } = await supabase
        .from('quotation_proposals')
        .insert({
          id: proposal.id,
          quotation_id: input.quotationId,
          supplier_id: input.supplierId,
          supplier_name: supplier.supplierName,
          ...proposalFieldsRow(input, totalAmount, maxDeliveryDays),
          status: 'submitted',
          submitted_at: proposal.submittedAt,
          is_winner: false,
        });

      if (proposalError) {
        console.error('Error inserting proposal:', proposalError);
      } else if (proposal.items.length > 0) {
        const legacy = planLegacyItems(input.quotationId, quotation.items, proposal.items);
        if (legacy.rows.length > 0) {
          await insertLegacyItems(legacy.rows);
          proposal.items = legacy.items;
          renameQuotationItems(input.quotationId, legacy.idMap);
        }

        const { error: itemsError } = await supabase
          .from('quotation_proposal_items')
          .insert(proposalItemRows(proposal.id, proposal.items));
        if (itemsError) {
          console.error('Error inserting proposal items:', itemsError);
        }
      }
    } catch (dbErr) {
      console.error('Error persisting proposal to DB:', dbErr);
      // Don't throw — proposal is in local state; user can still use the app
    }

    const newStatus = statusAfterNewProposal(quotation);

    setQuotations(prev => prev.map(q => {
      if (q.id !== input.quotationId) return q;
      return {
        ...q,
        status: newStatus,
        proposals: [...q.proposals, proposal],
        invitedSuppliers: q.invitedSuppliers.map(s =>
          s.supplierId === input.supplierId ? { ...s, status: 'responded' as const } : s,
        ),
        updatedAt: new Date().toISOString(),
      };
    }));

    await addAuditLog(input.quotationId, 'supplier_response', {
      totalAmount,
    }, {
      supplierId: input.supplierId,
      supplierName: supplier.supplierName,
      amount: totalAmount,
    });

    return proposal;
  }, [quotations, suppliers, setQuotations, renameQuotationItems, addAuditLog]);

  const updateProposal = useCallback(async (proposalId: string, input: SubmitProposalInput): Promise<SupplierProposal> => {
    const quotation = quotations.find(q => q.id === input.quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const blocked = proposalChangeError(quotation, proposalId, 'edit');
    if (blocked) throw new Error(blocked);
    const existing = quotation.proposals.find(p => p.id === proposalId)!;

    const priced = priceProposal(quotation.items, input, proposalId);
    let proposalItems = priced.items;
    const { totalAmount, maxDeliveryDays } = priced;

    try {
      // Os itens sintéticos viram linhas reais antes, como no registro, para a
      // FK dos itens da proposta não recusar a edição.
      const legacy = planLegacyItems(input.quotationId, quotation.items, proposalItems);
      if (legacy.rows.length > 0) {
        await insertLegacyItems(legacy.rows);
        proposalItems = legacy.items;
        renameQuotationItems(input.quotationId, legacy.idMap);
      }

      const { error: proposalError } = await supabase
        .from('quotation_proposals')
        .update(proposalFieldsRow(input, totalAmount, maxDeliveryDays))
        .eq('id', proposalId);

      if (proposalError) {
        throw new Error('Erro ao atualizar proposta');
      }

      const { error: deleteError } = await supabase
        .from('quotation_proposal_items')
        .delete()
        .eq('proposal_id', proposalId);
      if (deleteError) {
        throw new Error('Erro ao limpar itens antigos da proposta');
      }

      if (proposalItems.length > 0) {
        const { error: itemsError } = await supabase
          .from('quotation_proposal_items')
          .insert(proposalItemRows(proposalId, proposalItems));
        if (itemsError) {
          throw new Error('Erro ao inserir itens atualizados da proposta');
        }
      }
    } catch (dbErr) {
      console.error('Error persisting proposal update to DB:', dbErr);
      throw dbErr instanceof Error ? dbErr : new Error('Erro ao atualizar proposta');
    }

    const updatedProposal: SupplierProposal = {
      ...existing,
      items: proposalItems,
      totalAmount,
      additionalCosts: input.additionalCosts,
      deliveryTime: input.deliveryTime,
      paymentTerms: input.paymentTerms ?? existing.paymentTerms,
      paymentMethod: input.paymentMethod,
      boletoDueDays: input.boletoDueDays,
      validUntil: input.validUntil,
      notes: input.notes,
      updatedAt: new Date().toISOString(),
    };

    setQuotations(prev => prev.map(q => {
      if (q.id !== input.quotationId) return q;
      return {
        ...q,
        proposals: q.proposals.map(p => (p.id === proposalId ? updatedProposal : p)),
        updatedAt: new Date().toISOString(),
      };
    }));

    await addAuditLog(input.quotationId, 'updated', {
      note: 'Proposta editada',
      totalAmount,
    }, {
      supplierId: input.supplierId,
      supplierName: existing.supplierName,
      amount: totalAmount,
    });

    return updatedProposal;
  }, [quotations, setQuotations, renameQuotationItems, addAuditLog]);

  const deleteProposal = useCallback(async (quotationId: string, proposalId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const blocked = proposalChangeError(quotation, proposalId, 'delete');
    if (blocked) throw new Error(blocked);
    const existing = quotation.proposals.find(p => p.id === proposalId)!;

    // Itens da proposta saem por ON DELETE CASCADE
    const { error: dbError } = await supabase
      .from('quotation_proposals')
      .delete()
      .eq('id', proposalId);

    if (dbError) {
      console.error('Error deleting proposal:', dbError);
      throw new Error('Erro ao excluir proposta');
    }

    setQuotations(prev => prev.map(q => q.id !== quotationId ? q : {
      ...q,
      proposals: q.proposals.filter(p => p.id !== proposalId),
      updatedAt: new Date().toISOString(),
    }));

    await addAuditLog(quotationId, 'updated', {
      note: 'Proposta excluída',
      totalAmount: existing.totalAmount,
    }, {
      supplierId: existing.supplierId,
      supplierName: existing.supplierName,
      amount: existing.totalAmount,
    });
  }, [quotations, setQuotations, addAuditLog]);

  return { submitProposal, updateProposal, deleteProposal };
};
