import { Department } from '../../../types';

// ============================================
// QUOTATION WORKFLOW STATUS
// ============================================
export type QuotationStatus =
  | 'draft'
  | 'sent_to_suppliers'
  | 'waiting_responses'
  | 'under_review'
  | 'awaiting_manager_approval'
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'converted_to_purchase'
  | 'cancelled';

export const QuotationStatusLabels: Record<QuotationStatus, string> = {
  draft: 'Rascunho',
  sent_to_suppliers: 'Enviada aos Fornecedores',
  waiting_responses: 'Aguardando Respostas',
  under_review: 'Em Análise',
  awaiting_manager_approval: 'Aprovação do Gestor',
  awaiting_approval: 'Aguardando Aprovação',
  approved: 'Aprovada',
  rejected: 'Rejeitada',
  converted_to_purchase: 'Convertida em Pedido',
  cancelled: 'Cancelada',
};

export const QuotationStatusColors: Record<QuotationStatus, string> = {
  draft: 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200',
  sent_to_suppliers: 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200',
  waiting_responses: 'bg-yellow-100 dark:bg-yellow-900/50 text-yellow-800 dark:text-yellow-200',
  under_review: 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200',
  awaiting_manager_approval: 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200',
  awaiting_approval: 'bg-orange-100 dark:bg-orange-900/50 text-orange-800 dark:text-orange-200',
  approved: 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-200',
  rejected: 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200',
  converted_to_purchase: 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200',
  cancelled: 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300',
};

// ============================================
// QUOTATION TYPE
// ============================================
export type QuotationType = 'compras' | 'contratacao';

export const QuotationTypeLabels: Record<QuotationType, string> = {
  compras: 'Compras',
  contratacao: 'Contratação',
};

export const QuotationPriorityLabels: Record<Quotation['priority'], string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
};

// ============================================
// PAYMENT METHOD
// ============================================
export type PaymentMethod = 'pix' | 'credit_card' | 'boleto';

export const PaymentMethodLabels: Record<PaymentMethod, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de Crédito',
  boleto: 'Boleto Bancário',
};

export function paymentMethodHasDueDays(method: PaymentMethod | undefined): boolean {
  return method === 'boleto' || method === 'pix';
}

// ============================================
// PROPOSAL STATUS
// ============================================
export type ProposalStatus =
  | 'pending'
  | 'submitted'
  | 'selected'
  | 'rejected'
  | 'expired';

export const ProposalStatusLabels: Record<ProposalStatus, string> = {
  pending: 'Aguardando',
  submitted: 'Enviada',
  selected: 'Selecionada',
  rejected: 'Rejeitada',
  expired: 'Expirada',
};

export const ProposalStatusColors: Record<ProposalStatus, string> = {
  pending: 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200',
  submitted: 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200',
  selected: 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-200',
  rejected: 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200',
  expired: 'bg-orange-100 dark:bg-orange-900/50 text-orange-800 dark:text-orange-200',
};

// ============================================
// APPROVAL LEVELS
// ============================================
export type ApprovalLevel = 'level_1' | 'level_2' | 'level_3' | 'level_4';

/**
 * Nível da linha de quotation_approvals da etapa do gestor do pedido — uma
 * linha por etapa (unicidade quotation_id + level): 'manager' para o "de
 * acordo" do gestor, ApprovalLevel para a aprovação por alçada.
 */
export const MANAGER_APPROVAL_LEVEL = 'manager';
export type ApprovalStepLevel = ApprovalLevel | typeof MANAGER_APPROVAL_LEVEL;

export interface ApprovalThreshold {
  level: ApprovalLevel;
  label: string;
  maxAmount: number;
  description: string;
}

export const APPROVAL_THRESHOLDS: ApprovalThreshold[] = [
  {
    level: 'level_1',
    label: 'Nível 1 - Operacional',
    maxAmount: 5000,
    description: 'Cotações até R$ 5.000,00',
  },
  {
    level: 'level_2',
    label: 'Nível 2 - Gerencial',
    maxAmount: 25000,
    description: 'Cotações de R$ 5.000,01 até R$ 25.000,00',
  },
  {
    level: 'level_3',
    label: 'Nível 3 - Diretoria',
    maxAmount: 100000,
    description: 'Cotações de R$ 25.000,01 até R$ 100.000,00',
  },
  {
    level: 'level_4',
    label: 'Nível 4 - Presidência',
    maxAmount: Infinity,
    description: 'Cotações acima de R$ 100.000,00',
  },
];

// ============================================
// AUDIT LOG TYPES
// ============================================
export type QuotationActionType =
  | 'created'
  | 'updated'
  | 'info_edited'
  | 'sent_to_suppliers'
  | 'supplier_response'
  | 'proposal_selected'
  | 'proposal_rejected'
  | 'submitted_for_approval'
  | 'submitted_for_manager_approval'
  | 'requester_manager_changed'
  | 'manager_approved'
  | 'manager_rejected'
  | 'approval_stage_waived'
  | 'approved'
  | 'rejected'
  | 'escalated'
  | 'converted_to_purchase'
  | 'cancelled'
  | 'comment_added'
  | 'item_added'
  | 'item_removed'
  | 'supplier_added'
  | 'supplier_removed';

export interface QuotationAuditLog {
  id: string;
  quotationId: string;
  action: QuotationActionType;
  performedBy: string;
  performedByName: string;
  performedAt: string;
  details: Record<string, unknown>;
  metadata?: {
    previousStatus?: QuotationStatus;
    newStatus?: QuotationStatus;
    amount?: number;
    supplierId?: string;
    supplierName?: string;
    itemId?: string;
    itemName?: string;
    comment?: string;
    /** Decisão da etapa do gestor tomada por um admin no lugar do gestor do pedido. */
    decidedByAdminOnBehalf?: boolean;
    /** Troca do gestor do pedido durante a etapa do gestor. */
    previousRequesterManagerName?: string;
    requesterManagerName?: string;
  };
}

// ============================================
// QUOTATION ITEM (Product/Service)
// ============================================
export interface QuotationItem {
  id: string;
  quotationId: string;
  productId?: string;
  productName: string;
  productCode?: string;
  description?: string;
  quantity: number;
  unit: string;
  category: string;
  estimatedUnitPrice?: number;
  specifications?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================
// INVITED SUPPLIER
// ============================================
export interface InvitedSupplier {
  id: string;
  quotationId: string;
  supplierId: string;
  supplierName: string;
  supplierEmail: string;
  supplierPhone?: string;
  invitedAt: string;
  viewedAt?: string;
  status: 'invited' | 'viewed' | 'responded' | 'declined';
}

// ============================================
// SUPPLIER PROPOSAL
// ============================================
export interface SupplierProposal {
  id: string;
  quotationId: string;
  supplierId: string;
  supplierName: string;
  status: ProposalStatus;
  items: ProposalItem[];
  totalAmount: number;
  deliveryTime: string;
  paymentTerms?: string;
  paymentMethod?: PaymentMethod;
  boletoDueDays?: number;
  validUntil?: string;
  notes?: string;
  additionalCosts?: { label: string; value: number }[];
  attachments?: ProposalAttachment[];
  submittedAt?: string;
  selectedAt?: string;
  rejectedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProposalItem {
  id: string;
  proposalId: string;
  quotationItemId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  deliveryTime?: string;
  brand?: string;
  notes?: string;
}

export interface ProposalAttachment {
  id: string;
  proposalId: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
}

// ============================================
// APPROVAL RECORD
// ============================================
export interface QuotationApproval {
  id: string;
  quotationId: string;
  level: ApprovalStepLevel;
  status: 'pending' | 'approved' | 'rejected';
  approverId?: string;
  approverName?: string;
  /** Nome do cargo de quem decidiu (quotation_approvals.approver_role). */
  approverRole?: string;
  amount: number;
  comment?: string;
  approvedAt?: string;
  rejectedAt?: string;
  createdAt: string;
  signatureHash?: string;
  /**
   * Linha de alçada gravada pela aprovação do gestor do pedido que também
   * tinha alçada para o valor (etapa 2 dispensada): mesmo aprovador,
   * assinatura e instante da linha 'manager'.
   */
  stageWaived?: boolean;
}

/** Gestor do pedido: dá o "de acordo" da cotação antes da aprovação por alçada. */
export interface RequesterManager {
  id: string;
  name: string;
}

// ============================================
// MAIN QUOTATION ENTITY
// ============================================
export interface Quotation {
  id: string;
  code: string;
  title: string;
  description?: string;
  status: QuotationStatus;
  quotationType: QuotationType;

  // Optional link to request
  requestId?: string;
  requestCode?: string;
  maintenanceRequestId?: string;

  // Items
  items: QuotationItem[];
  
  // Suppliers
  invitedSuppliers: InvitedSupplier[];
  proposals: SupplierProposal[];
  
  // Selected winner
  selectedProposalId?: string;
  selectedSupplierId?: string;
  selectedSupplierName?: string;
  selectedTotalAmount?: number;
  
  // Financial
  // Soma de quantidade × preço estimado dos itens (quotations.estimated_total);
  // vazio quando nenhum item tem preço estimado.
  estimatedTotalAmount?: number;
  // Total da proposta vencedora; vazio até haver vencedora.
  finalTotalAmount?: number;
  
  // Approval
  requesterManagerId?: string;
  requesterManagerName?: string;
  requiredApprovalLevel: ApprovalLevel;
  currentApprovalLevel?: ApprovalLevel;
  approvals: QuotationApproval[];
  
  // Organizational
  department: Department;
  costCenter?: string;
  justification?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  
  // Deadlines
  responseDeadline?: string;
  deliveryDeadline?: string;
  
  // Audit
  auditLog: QuotationAuditLog[];
  
  // Metadata
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  
  // Converted purchase reference
  purchaseOrderId?: string;
  purchaseOrderCode?: string;
  convertedAt?: string;
}

// ============================================
// QUOTATION METRICS
// ============================================
export interface QuotationMetrics {
  totalActive: number;
  totalDraft: number;
  totalAwaitingManagerApproval: number;
  totalAwaitingApproval: number;
  totalApproved: number;
  totalRejected: number;
  totalConverted: number;
  totalValueUnderAnalysis: number;
  averageResponseTime: number; // in hours
  averageSavingsPercentage: number;
  proposalsReceived: number;
  suppliersInvited: number;
}

// ============================================
// COMPARISON DATA
// ============================================
export interface SupplierComparisonData {
  supplierId: string;
  supplierName: string;
  proposalId: string;
  items: {
    itemId: string;
    itemName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    deliveryTime?: string;
    isLowestPrice: boolean;
    isBestDelivery: boolean;
  }[];
  totalAmount: number;
  deliveryTime: string;
  paymentTerms?: string;
  isLowestTotal: boolean;
  isBestOverall: boolean;
  savingsVsHighest: number;
  savingsPercentage: number;
}

// ============================================
// FORM TYPES
// ============================================
export interface CreateQuotationInput {
  title: string;
  description?: string;
  quotationType: QuotationType;
  requestId?: string;
  maintenanceRequestId?: string;
  department: Department;
  costCenter?: string;
  justification?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  responseDeadline?: string;
  deliveryDeadline?: string;
  items: Omit<QuotationItem, 'id' | 'quotationId' | 'createdAt' | 'updatedAt'>[];
  supplierIds: string[];
}

export interface UpdateQuotationInput {
  title?: string;
  description?: string;
  costCenter?: string;
  justification?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  responseDeadline?: string;
  deliveryDeadline?: string;
}

export interface SubmitProposalInput {
  quotationId: string;
  supplierId: string;
  items: {
    quotationItemId: string;
    unitPrice: number;
    deliveryTime?: string;
    brand?: string;
    notes?: string;
  }[];
  deliveryTime: string;
  paymentTerms?: string;
  paymentMethod?: PaymentMethod;
  boletoDueDays?: number;
  validUntil?: string;
  notes?: string;
  additionalCosts?: { label: string; value: number }[];
}
// ============================================
export interface QuotationFilters {
  status?: QuotationStatus[];
  quotationType?: QuotationType[];
  department?: Department[];
  priority?: ('low' | 'medium' | 'high' | 'urgent')[];
  dateFrom?: string;
  dateTo?: string;
  minAmount?: number;
  maxAmount?: number;
  search?: string;
  createdBy?: string;
}

export type QuotationSortField = 
  | 'createdAt'
  | 'updatedAt'
  | 'estimatedTotalAmount'
  | 'code'
  | 'status'
  | 'priority';

export type SortOrder = 'asc' | 'desc';

export interface QuotationSort {
  field: QuotationSortField;
  order: SortOrder;
}

// ============================================
// PERMISSIONS
// ============================================
export interface QuotationPermissions {
  canView: boolean;
  canCreate: boolean;
  canDelete: boolean;
  canSendToSuppliers: boolean;
  canSelectWinner: boolean;
  canApprove: boolean;
  canReject: boolean;
  canConvertToPurchase: boolean;
  canCancel: boolean;
  canRevert: boolean;
  /** Trocar o gestor do pedido de uma cotação parada na etapa do gestor. */
  canChangeRequesterManager: boolean;
  /** Editar as informações da cotação (título, descrição, justificativa, prioridade, centro de custo, prazos). */
  canEditInfo: boolean;
  maxApprovalAmount: number;
}
