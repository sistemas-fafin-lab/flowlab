import type { ProposalItem, QuotationItem, QuotationStatus, SubmitProposalInput } from '../types';

// Regras de proposta de fornecedor sem consulta ao banco: o hook de propostas
// (useQuotationProposals) consulta e chama estas funções.

type NewId = () => string;
const randomId: NewId = () => crypto.randomUUID();

// Prazo em texto ("0 dias", "5 dias") para dias; 7 só quando não tem número.
export const parseDeliveryDays = (deliveryTime?: string): number => {
  const parsed = parseInt(deliveryTime?.replace(/\D/g, '') || '', 10);
  return Number.isNaN(parsed) ? 7 : parsed;
};

type ItemDaCotacao = Pick<QuotationItem, 'id' | 'productName' | 'quantity'>;

export interface PricedProposal {
  items: ProposalItem[];
  totalAmount: number;
  maxDeliveryDays: number;
}

// Itens da proposta com nome e quantidade do item da cotação, o total (itens +
// custos adicionais) e o prazo da proposta (o maior prazo dos itens).
export const priceProposal = (
  quotationItems: ItemDaCotacao[],
  input: Pick<SubmitProposalInput, 'items' | 'additionalCosts'>,
  proposalId: string,
  newId: NewId = randomId,
): PricedProposal => {
  const items: ProposalItem[] = input.items.map(item => {
    const quotationItem = quotationItems.find(qi => qi.id === item.quotationItemId);
    const quantity = quotationItem?.quantity || 0;
    return {
      id: newId(),
      proposalId,
      quotationItemId: item.quotationItemId,
      productName: quotationItem?.productName || '',
      quantity,
      unitPrice: item.unitPrice,
      totalPrice: item.unitPrice * quantity,
      deliveryTime: item.deliveryTime,
      brand: item.brand,
      notes: item.notes,
    };
  });

  const itemsTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
  const additionalTotal = (input.additionalCosts ?? []).reduce((sum, c) => sum + c.value, 0);
  const maxDeliveryDays = input.items.length > 0
    ? Math.max(...input.items.map(i => parseDeliveryDays(i.deliveryTime)))
    : 0;

  return { items, totalAmount: itemsTotal + additionalTotal, maxDeliveryDays };
};

// Cotação antiga sem itens ganha na carga um item sintético com id
// "<cotação>_legacy_item" (fetchQuotations). Antes de gravar itens de proposta
// que apontam para ele, o item vira linha real em quotation_items (a FK exige).
const LEGACY_SUFFIX = '_legacy_item';

type ItemLegado = Pick<QuotationItem, 'id' | 'productName' | 'quantity' | 'unit' | 'productId'>;

export interface QuotationItemRow {
  id: string;
  quotation_id: string;
  product_name: string;
  product_id?: string;
  quantity: number;
  unit: string;
}

export interface LegacyItemsPlan {
  // Linhas a inserir em quotation_items.
  rows: QuotationItemRow[];
  // Itens da proposta já apontando para os ids novos.
  items: ProposalItem[];
  // Id sintético → id novo, para trocar nos itens da cotação do estado local
  // (renameLegacyItems sobre o estado mais recente, não sobre uma cópia).
  idMap: Record<string, string>;
}

// Itens da cotação com os ids sintéticos trocados pelos ids novos.
export const renameLegacyItems = <T extends { id: string }>(items: T[], idMap: Record<string, string>): T[] =>
  items.map(item => (idMap[item.id] ? { ...item, id: idMap[item.id] } : item));

export const planLegacyItems = (
  quotationId: string,
  quotationItems: ItemLegado[],
  proposalItems: ProposalItem[],
  newId: NewId = randomId,
): LegacyItemsPlan => {
  const idMap: Record<string, string> = {};
  const rows: QuotationItemRow[] = [];

  for (const item of proposalItems) {
    if (!item.quotationItemId.endsWith(LEGACY_SUFFIX)) continue;
    const id = newId();
    idMap[item.quotationItemId] = id;
    const source = quotationItems.find(qi => qi.id === item.quotationItemId);
    rows.push({
      id,
      quotation_id: quotationId,
      product_name: source?.productName || '',
      ...(source?.productId ? { product_id: source.productId } : {}),
      quantity: source?.quantity || 1,
      unit: source?.unit || 'un',
    });
  }

  if (rows.length === 0) return { rows, items: proposalItems, idMap };

  return {
    rows,
    items: proposalItems.map(item =>
      idMap[item.quotationItemId] ? { ...item, quotationItemId: idMap[item.quotationItemId] } : item,
    ),
    idMap,
  };
};

// Status da cotação depois de uma proposta nova: enviada vira "aguardando
// respostas"; com todos os convidados respondendo (esta inclusive), vai para
// análise. A conta usa os convidados de antes da proposta, como sempre fez.
export const statusAfterNewProposal = (
  quotation: { status: QuotationStatus; proposals: unknown[]; invitedSuppliers: unknown[] },
): QuotationStatus => {
  if (quotation.proposals.length + 1 >= quotation.invitedSuppliers.length) return 'under_review';
  if (quotation.status === 'sent_to_suppliers') return 'waiting_responses';
  return quotation.status;
};

// Proposta só muda enquanto a cotação não foi para análise.
const STATUS_QUE_ACEITAM_MUDANCA: QuotationStatus[] = ['draft', 'sent_to_suppliers', 'waiting_responses'];

// Motivo para recusar editar ou excluir a proposta, ou null quando pode.
export const proposalChangeError = (
  quotation: { status: QuotationStatus; selectedProposalId?: string; proposals: { id: string }[] },
  proposalId: string,
  action: 'edit' | 'delete',
): string | null => {
  if (!quotation.proposals.some(p => p.id === proposalId)) return 'Proposta não encontrada';
  if (!STATUS_QUE_ACEITAM_MUDANCA.includes(quotation.status)) {
    return `Não é possível ${action === 'edit' ? 'editar' : 'excluir'} proposta neste status`;
  }
  if (action === 'delete' && quotation.selectedProposalId === proposalId) {
    return 'Não é possível excluir a proposta selecionada';
  }
  return null;
};

// Linhas de quotation_proposal_items.
export const proposalItemRows = (proposalId: string, items: ProposalItem[]) =>
  items.map(item => ({
    id: item.id,
    proposal_id: proposalId,
    quotation_item_id: item.quotationItemId,
    unit_price: item.unitPrice,
    total_price: item.totalPrice,
    delivery_days: parseDeliveryDays(item.deliveryTime),
    notes: item.notes || null,
  }));

// Campos de quotation_proposals que o registro e a edição gravam iguais.
export const proposalFieldsRow = (
  input: Pick<SubmitProposalInput, 'additionalCosts' | 'notes' | 'validUntil' | 'paymentMethod' | 'boletoDueDays'>,
  totalAmount: number,
  maxDeliveryDays: number,
) => ({
  total_amount: totalAmount,
  additional_costs: input.additionalCosts ?? [],
  average_delivery_days: maxDeliveryDays,
  notes: input.notes || null,
  valid_until: input.validUntil || null,
  payment_method: input.paymentMethod || null,
  boleto_due_days: input.boletoDueDays ?? null,
});
