import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../hooks/useAuth';
import {
  Quotation,
  QuotationStatus,
  QuotationItem,
  InvitedSupplier,
  SupplierProposal,
  ProposalItem,
  QuotationApproval,
  QuotationAuditLog,
  QuotationMetrics,
  QuotationFilters,
  QuotationSort,
  CreateQuotationInput,
  SubmitProposalInput,
  QuotationPermissions,
  ApprovalLevel,
  APPROVAL_THRESHOLDS,
  QuotationActionType,
  RequesterManager,
  MANAGER_APPROVAL_LEVEL,
} from '../types';
import {
  buildEmailFailureWarning,
  buildManagerApprovalNotification,
  buildManagerRejectionNotification,
  buildQuotationApprovalNotifications,
  emailSendFailureReason,
  ApproverWithEmail,
  EmailNotificationRequest,
  ManagerRejection,
} from '../notifications';
import { generateApprovalHash } from '../utils/generateApprovalHash';
import { getQuotationAmount } from '../utils/getQuotationAmount';
import { getQuotationAmountFromRow } from '../utils/getQuotationAmountFromRow';
import { approvalsAfterRevert } from '../utils/approvalOutcome';
import { proposalStatusFromRow } from '../utils/proposalStatusFromRow';
import { diffQuotationInfo, quotationInfoInputFrom, type QuotationInfo } from '../utils/quotationInfo';
import {
  canTransition,
  validateTransition,
  canModifyItems,
  canModifySuppliers,
  canSelectWinner,
  canSubmitForApproval,
  canApproveOrReject,
  canConvertToPurchase,
  canCancel,
  canEditInfo,
  getPreviousStatus,
  isManagerApprovalStage,
} from '../workflow/stateMachine';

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

// Recusa de um trigger de quotations (RAISE EXCEPTION, P0001): a mensagem já é
// para o usuário — quotation_enforce_requester_manager (gestor travado pela
// origem / comprador como gestor) e quotation_guard_info_edit (status,
// permissão, validação das informações).
const triggerRuleMessage = (error: { code?: string; message: string }): string | null =>
  error.code === 'P0001' ? error.message : null;

// Generate unique quotation code
const generateQuotationCode = (): string => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `COT-${year}${month}-${random}`;
};

// Parse a delivery-time string (e.g. "0 dias", "5 dias") into days, defaulting to 7 only when unparseable
const parseDeliveryDays = (deliveryTime?: string): number => {
  const parsed = parseInt(deliveryTime?.replace(/\D/g, '') || '', 10);
  return Number.isNaN(parsed) ? 7 : parsed;
};

// Get required approval level based on amount
const getRequiredApprovalLevel = (amount: number): ApprovalLevel => {
  for (const threshold of APPROVAL_THRESHOLDS) {
    if (amount <= threshold.maxAmount) {
      return threshold.level;
    }
  }
  return 'level_4';
};

// Sem linha em user_approval_limits, não aprova (get_user_approval_limit, 20261015180000).
const SEM_ALCADA = { approvalLevel: 'none', maxAmount: 0, canApprove: false };

// Gravado em quotation_approvals.approver_role (VARCHAR(50)): o nome do cargo de quem decide.
const cargoDoAprovador = (perfil: { roleName?: string } | null): string | null =>
  perfil?.roleName ? perfil.roleName.slice(0, 50) : null;

export const useQuotation = () => {
  const { user, userProfile } = useAuth();
  
  // State
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string; email: string; phone?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Aviso de email que não saiu (falha no envio ou destinatário sem email).
  // Separado de `error`: a mudança que originou o email já foi gravada.
  const [emailWarning, setEmailWarning] = useState<string | null>(null);
  const dismissEmailWarning = useCallback(() => setEmailWarning(null), []);
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  
  // User approval limits from database
  const [userApprovalConfig, setUserApprovalConfig] = useState<{
    approvalLevel: string;
    maxAmount: number;
    canApprove: boolean;
  } | null>(null);
  
  // Filters and sorting
  const [filters, setFilters] = useState<QuotationFilters>({});
  const [sort, setSort] = useState<QuotationSort>({ field: 'createdAt', order: 'desc' });

  // ============================================
  // DATA FETCHING
  // ============================================
  
  const fetchQuotations = useCallback(async () => {
    try {
      setLoading(true);
      
      const { data, error: fetchError } = await supabase
        .from('quotations')
        .select(`
          *,
          quotation_items (*),
          quotation_invited_suppliers (*),
          quotation_proposals (*, quotation_proposal_items (*)),
          quotation_audit_logs (*),
          quotation_approvals (*),
          requester_manager:user_profiles!requester_manager_id (name)
        `)
        .order('created_at', { ascending: false });

      if (fetchError) throw fetchError;

      // Transform data to new model (backward compatible)
      const transformedQuotations: Quotation[] = (data || []).map((q: any) => {
        // Build item lookup map for proposal item enrichment
        const dbItems: any[] = q.quotation_items || [];

        const mappedItems = dbItems.map((item: any) => ({
              id: item.id,
              quotationId: q.id,
              productId: item.product_id,
              productName: item.product_name || q.product_name,
              productCode: item.product_code,
              description: item.description,
              quantity: item.quantity || q.requested_quantity,
              unit: item.unit || 'un',
              category: item.category || 'general',
              estimatedUnitPrice: item.estimated_unit_price,
              specifications: item.specifications,
              createdAt: item.created_at,
              updatedAt: item.updated_at,
            }));

        // Include legacy product_name item if not already present in quotation_items
        // (handles quotations created before quotation_items schema or when INSERT failed silently)
        if (q.product_name && !dbItems.some((i: any) => i.product_name === q.product_name)) {
          mappedItems.push({
            id: q.id + '_legacy_item',
            quotationId: q.id,
            productId: q.product_id || undefined,
            productName: q.product_name,
            productCode: undefined,
            description: undefined,
            quantity: q.requested_quantity || 1,
            unit: 'un',
            category: 'general',
            estimatedUnitPrice: undefined,
            specifications: undefined,
            createdAt: q.created_at,
            updatedAt: q.updated_at,
          });
        }

        const items = mappedItems;

        const itemMap = Object.fromEntries(items.map((i: any) => [i.id, i]));

        // Map proposals from DB
        const proposals: SupplierProposal[] = (q.quotation_proposals || []).map((p: any) => ({
          id: p.id,
          quotationId: q.id,
          supplierId: p.supplier_id,
          supplierName: p.supplier_name,
          status: proposalStatusFromRow(p),
          items: (p.quotation_proposal_items || []).map((pi: any) => {
            const qItem = itemMap[pi.quotation_item_id];
            return {
              id: pi.id,
              proposalId: p.id,
              quotationItemId: pi.quotation_item_id,
              productName: qItem?.productName || '',
              quantity: qItem?.quantity || 0,
              unitPrice: pi.unit_price,
              totalPrice: pi.total_price,
              deliveryTime: pi.delivery_days ? `${pi.delivery_days} dias` : undefined,
              notes: pi.notes,
            };
          }),
          totalAmount: p.total_amount,
          additionalCosts: p.additional_costs || undefined,
          deliveryTime: p.average_delivery_days ? `${p.average_delivery_days} dias` : '7 dias',
          paymentMethod: p.payment_method || undefined,
          boletoDueDays: p.boleto_due_days ?? undefined,
          validUntil: p.valid_until,
          notes: p.notes,
          submittedAt: p.submitted_at,
          selectedAt: p.selected_at,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        }));

        return {
        id: q.id,
        code: q.code || `COT-${q.id.slice(0, 8).toUpperCase()}`,
        title: q.title || q.product_name || 'Cotação sem título',
        description: q.description,
        status: mapLegacyStatus(q.status),
        quotationType: q.quotation_type || 'compras',
        requestId: q.request_id,
        requestCode: q.request_code,
        maintenanceRequestId: q.maintenance_request_id,
        items,
        invitedSuppliers: (q.quotation_invited_suppliers || []).map((supplier: any) => ({
          id: supplier.id,
          quotationId: q.id,
          supplierId: supplier.supplier_id,
          supplierName: supplier.supplier_name,
          supplierEmail: supplier.supplier_email,
          supplierPhone: supplier.supplier_phone,
          invitedAt: supplier.invited_at,
          respondedAt: supplier.responded_at,
          status: supplier.status === 'responded' ? 'responded' : supplier.status === 'declined' ? 'declined' : 'invited',
        })),
        proposals,
        selectedProposalId: q.selected_proposal_id,
        selectedSupplierId: q.selected_supplier_id,
        selectedSupplierName: q.selected_supplier_name,
        selectedTotalAmount: q.selected_price,
        estimatedTotalAmount: q.estimated_total || q.final_total_amount || 0,
        // Regra do valor real espelhada na RPC quotation_record_decision
        // (selected_price ?? final_total_amount ?? estimated_total ?? 0) —
        // linhas legacy gravam só selected_price; o nível precisa vir do
        // mesmo valor que será validado/enviado na decisão.
        finalTotalAmount: q.selected_price ?? q.final_total_amount,
        requesterManagerId: q.requester_manager_id ?? undefined,
        requesterManagerName: q.requester_manager?.name ?? undefined,
        requiredApprovalLevel: getRequiredApprovalLevel(getQuotationAmountFromRow(q)),
        currentApprovalLevel: undefined,
        approvals: (q.quotation_approvals || [])
          .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          .map((a: any): QuotationApproval => ({
            id: a.id,
            quotationId: q.id,
            level: a.level,
            status: a.status,
            approverId: a.approver_id,
            approverName: a.approver_name,
            approverRole: a.approver_role,
            amount: a.max_amount,
            comment: a.comment,
            approvedAt: a.approved_at,
            rejectedAt: a.rejected_at,
            createdAt: a.created_at,
            signatureHash: a.signature_hash,
            stageWaived: a.stage_waived ?? false,
          })),
        department: q.department || 'ESTOQUE',
        costCenter: q.cost_center,
        justification: q.justification,
        priority: q.priority || 'medium',
        responseDeadline: q.response_deadline,
        deliveryDeadline: q.deadline,
        auditLog: (q.quotation_audit_logs || [])
          .sort((a: any, b: any) => new Date(a.performed_at).getTime() - new Date(b.performed_at).getTime())
          .map((log: any): QuotationAuditLog => ({
            id: log.id,
            quotationId: q.id,
            action: log.action as QuotationActionType,
            performedBy: log.performed_by,
            performedByName: log.performed_by_name,
            performedAt: log.performed_at,
            details: log.details || {},
            metadata: log.metadata,
          })),
        createdBy: q.created_by,
        createdByName: q.created_by_name || 'Sistema',
        createdAt: q.created_at,
        updatedAt: q.updated_at,
        purchaseOrderId: q.purchase_order_id,
        purchaseOrderCode: q.purchase_order_code,
        convertedAt: q.converted_to_purchase_at,
        }; // end return
      }); // end .map

      setQuotations(transformedQuotations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar cotações');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSuppliers = useCallback(async () => {
    try {
      const { data, error: fetchError } = await supabase
        .from('suppliers')
        .select('id, name, email, phone')
        .eq('status', 'active')
        .order('name');

      if (fetchError) throw fetchError;
      setSuppliers(data || []);
    } catch (err) {
      console.error('Error fetching suppliers:', err);
    }
  }, []);

  // Fetch user's approval limits from database
  const fetchUserApprovalLimit = useCallback(async () => {
    if (!user?.id) {
      setUserApprovalConfig(null);
      return;
    }

    try {
      // Try the view first (includes effective amount calculation)
      let effectiveAmount: number | null = null;
      let approvalLevel: string | null = null;
      let canApprove: boolean | null = null;

      const viewResult = await supabase
        .from('user_approval_limits_with_details')
        .select('approval_level, effective_max_amount, can_approve')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!viewResult.error && viewResult.data) {
        approvalLevel = viewResult.data.approval_level;
        effectiveAmount = viewResult.data.effective_max_amount;
        canApprove = viewResult.data.can_approve;
      } else {
        // Fallback: query user_approval_limits and approval_level_config separately
        const limitsResult = await supabase
          .from('user_approval_limits')
          .select('approval_level, custom_max_amount, can_approve')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!limitsResult.error && limitsResult.data) {
          approvalLevel = limitsResult.data.approval_level;
          canApprove = limitsResult.data.can_approve;

          if (limitsResult.data.custom_max_amount) {
            effectiveAmount = limitsResult.data.custom_max_amount;
          } else {
            // Get level's default amount
            const configResult = await supabase
              .from('approval_level_config')
              .select('max_amount')
              .eq('level', approvalLevel)
              .maybeSingle();

            if (!configResult.error && configResult.data) {
              effectiveAmount = configResult.data.max_amount;
            }
          }
        }
      }

      if (approvalLevel !== null && effectiveAmount !== null && canApprove !== null) {
        setUserApprovalConfig({
          approvalLevel,
          maxAmount: effectiveAmount >= 999999999 ? Infinity : effectiveAmount,
          canApprove,
        });
      } else {
        // Sem linha em user_approval_limits, não aprova: é a regra de get_user_approval_limit
        // desde 20261015180000 (o padrão por role legado saiu; quem aprovava por ele ganhou a linha).
        setUserApprovalConfig(SEM_ALCADA);
      }
    } catch (err) {
      console.error('Error fetching approval limits:', err);
      setUserApprovalConfig(SEM_ALCADA);
    }
  }, [user?.id]);

  // Map legacy status to new status
  const mapLegacyStatus = (status: string): QuotationStatus => {
    const mapping: Record<string, QuotationStatus> = {
      // Legacy statuses
      draft: 'draft',
      open: 'draft',
      pending: 'draft',
      in_progress: 'waiting_responses',
      completed: 'approved',
      cancelled: 'cancelled',
      // Current statuses — pass through as-is
      sent_to_suppliers: 'sent_to_suppliers',
      waiting_responses: 'waiting_responses',
      under_review: 'under_review',
      awaiting_manager_approval: 'awaiting_manager_approval',
      awaiting_approval: 'awaiting_approval',
      approved: 'approved',
      rejected: 'rejected',
      converted_to_purchase: 'converted_to_purchase',
    };
    return mapping[status] ?? 'draft';
  };

  // Initial fetch
  useEffect(() => {
    fetchQuotations();
    fetchSuppliers();
  }, [fetchQuotations, fetchSuppliers]);

  // Fetch user approval limits when user changes
  useEffect(() => {
    fetchUserApprovalLimit();
  }, [fetchUserApprovalLimit]);

  // ============================================
  // FILTERED AND SORTED DATA
  // ============================================
  
  const filteredQuotations = useMemo(() => {
    let result = [...quotations];

    // Apply filters
    if (filters.status?.length) {
      result = result.filter(q => filters.status!.includes(q.status));
    }
    if (filters.quotationType?.length) {
      result = result.filter(q => filters.quotationType!.includes(q.quotationType));
    }
    if (filters.department?.length) {
      result = result.filter(q => filters.department!.includes(q.department));
    }
    if (filters.priority?.length) {
      result = result.filter(q => filters.priority!.includes(q.priority));
    }
    if (filters.search) {
      const search = filters.search.toLowerCase();
      result = result.filter(q =>
        q.code.toLowerCase().includes(search) ||
        q.title.toLowerCase().includes(search) ||
        q.items.some(i => i.productName.toLowerCase().includes(search))
      );
    }
    if (filters.minAmount !== undefined) {
      result = result.filter(q => q.estimatedTotalAmount >= filters.minAmount!);
    }
    if (filters.maxAmount !== undefined) {
      result = result.filter(q => q.estimatedTotalAmount <= filters.maxAmount!);
    }
    if (filters.dateFrom) {
      result = result.filter(q => new Date(q.createdAt) >= new Date(filters.dateFrom!));
    }
    if (filters.dateTo) {
      result = result.filter(q => new Date(q.createdAt) <= new Date(filters.dateTo!));
    }

    // Apply sorting
    result.sort((a, b) => {
      let comparison = 0;
      switch (sort.field) {
        case 'createdAt':
          comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          break;
        case 'updatedAt':
          comparison = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
          break;
        case 'estimatedTotalAmount':
          comparison = a.estimatedTotalAmount - b.estimatedTotalAmount;
          break;
        case 'code':
          comparison = a.code.localeCompare(b.code);
          break;
        case 'status':
          comparison = a.status.localeCompare(b.status);
          break;
        case 'priority':
          const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 };
          comparison = priorityOrder[a.priority] - priorityOrder[b.priority];
          break;
      }
      return sort.order === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [quotations, filters, sort]);

  // ============================================
  // METRICS
  // ============================================
  
  const metrics = useMemo((): QuotationMetrics => {
    const active = quotations.filter(q => 
      !['approved', 'rejected', 'cancelled', 'converted_to_purchase'].includes(q.status)
    );
    
    return {
      totalActive: active.length,
      totalDraft: quotations.filter(q => q.status === 'draft').length,
      totalAwaitingManagerApproval: quotations.filter(q => q.status === 'awaiting_manager_approval').length,
      totalAwaitingApproval: quotations.filter(q => q.status === 'awaiting_approval').length,
      totalApproved: quotations.filter(q => q.status === 'approved').length,
      totalRejected: quotations.filter(q => q.status === 'rejected').length,
      totalConverted: quotations.filter(q => q.status === 'converted_to_purchase').length,
      totalValueUnderAnalysis: active.reduce((sum, q) => sum + q.estimatedTotalAmount, 0),
      averageResponseTime: 48, // TODO: Calculate from actual data
      averageSavingsPercentage: 15, // TODO: Calculate from actual data
      proposalsReceived: quotations.reduce((sum, q) => sum + q.proposals.length, 0),
      suppliersInvited: quotations.reduce((sum, q) => sum + q.invitedSuppliers.length, 0),
    };
  }, [quotations]);

  // ============================================
  // PERMISSIONS
  // ============================================
  
  const getPermissions = useCallback((quotation?: Quotation): QuotationPermissions => {
    // Tudo vem do cargo (custom_roles); o role legado saiu (20261015180000). Quem administra
    // cotações (canAdministerQuotations) tem tudo, inclusive decidir no lugar do gestor.
    const isAdmin = (userProfile?.permissions ?? []).includes('canAdministerQuotations');

    // Alçada: a linha de user_approval_limits; sem ela, não aprova.
    const userApprovalLimit = userApprovalConfig?.maxAmount ?? 0;
    const userCanApprove = userApprovalConfig?.canApprove ?? false;

    // Helper: check fine-grained permission key, with fallback to canManageQuotations
    const hasPerm = (key: string): boolean => {
      const perms = userProfile?.permissions ?? [];
      return perms.includes(key) || perms.includes('canManageQuotations');
    };

    const canView = hasPerm('canViewQuotations');
    const canCreate = hasPerm('canCreateQuotations');
    
    // Quem administra cotações tem todas as permissões, sem restrição
    if (isAdmin) {
      return {
        canView: true,
        canCreate: true,
        canDelete: true,
        canSendToSuppliers: true,
        canSelectWinner: true,
        canApprove: true,
        canReject: true,
        canConvertToPurchase: true,
        canCancel: true,
        canRevert: true,
        canChangeRequesterManager: !!quotation && isManagerApprovalStage(quotation.status),
        canEditInfo: !!quotation && canEditInfo(quotation.status),
        maxApprovalAmount: Infinity,
      };
    }
    
    // Quotation-specific permissions for non-admin users
    if (!quotation) {
      return {
        canView,
        canCreate,
        canDelete: false,
        canSendToSuppliers: false,
        canSelectWinner: false,
        canApprove: false,
        canReject: false,
        canConvertToPurchase: false,
        canCancel: false,
        canRevert: false,
        canChangeRequesterManager: false,
        canEditInfo: false,
        maxApprovalAmount: userApprovalLimit,
      };
    }

    const status = quotation.status;
    const quotationAmount = getQuotationAmount(quotation);

    // Etapa do gestor: decide o gestor do pedido (admin já saiu acima), sem
    // checagem de alçada — a regra definitiva fica na RPC
    // quotation_record_manager_decision. Na etapa de alçada, a regra de antes.
    const isManagerStage = isManagerApprovalStage(status);
    const isRequesterManager = !!user?.id && quotation.requesterManagerId === user.id;
    const canDecideStage = isManagerStage
      ? isRequesterManager
      : userCanApprove && canApproveOrReject(status);

    return {
      canView,
      canCreate,
      canDelete: false, // Only admin can delete
      canSendToSuppliers: canView && status === 'draft',
      canSelectWinner:
        (canView || hasPerm('canSelectWinnerQuotation') || (isManagerStage && isRequesterManager)) && canSelectWinner(status),
      canApprove: canDecideStage && (isManagerStage || quotationAmount <= userApprovalLimit),
      canReject: canDecideStage,
      canConvertToPurchase: (canView || hasPerm('canConvertQuotation')) && canConvertToPurchase(status),
      canCancel: (canView || hasPerm('canCancelQuotation')) && canCancel(status),
      canRevert: (canView || hasPerm('canRevertQuotation')) && getPreviousStatus(status) !== null,
      // Troca do gestor parado na etapa 1: quem tem acesso ao módulo de Cotações.
      canChangeRequesterManager: canView && isManagerStage,
      // Só a chave própria, sem o fallback canManageQuotations de hasPerm: o
      // trigger quotation_guard_info_edit aceita canEditQuotationInfo ou
      // canAdministerQuotations (este já liberado no ramo isAdmin acima).
      canEditInfo: (userProfile?.permissions ?? []).includes('canEditQuotationInfo') && canEditInfo(status),
      maxApprovalAmount: userApprovalLimit,
    };
  }, [user?.id, userProfile, userApprovalConfig]);

  // ============================================
  // AUDIT LOG
  // ============================================
  
  const addAuditLog = useCallback(async (
    quotationId: string,
    action: QuotationActionType,
    details: Record<string, unknown> = {},
    metadata?: QuotationAuditLog['metadata']
  ) => {
    if (!user || !userProfile) return;

    const performedAt = new Date().toISOString();

    // Persist to database
    const { data: inserted, error: insertError } = await supabase
      .from('quotation_audit_logs')
      .insert({
        quotation_id: quotationId,
        action,
        performed_by: user.id,
        performed_by_name: userProfile.name,
        performed_at: performedAt,
        details,
        metadata,
      })
      .select('id')
      .single();

    if (insertError) {
      console.error('Error saving audit log:', insertError);
    }

    const logEntry: QuotationAuditLog = {
      id: inserted?.id ?? crypto.randomUUID(),
      quotationId,
      action,
      performedBy: user.id,
      performedByName: userProfile.name,
      performedAt,
      details,
      metadata,
    };

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          auditLog: [...q.auditLog, logEntry],
        };
      }
      return q;
    }));
  }, [user, userProfile]);

  // ============================================
  // CRUD OPERATIONS
  // ============================================
  
  const createQuotation = useCallback(async (input: CreateQuotationInput): Promise<Quotation> => {
    console.log('createQuotation called with input:', input);
    
    if (!user || !userProfile) {
      console.error('createQuotation: User not authenticated', { user, userProfile });
      throw new Error('Usuário não autenticado');
    }

    const code = generateQuotationCode();
    console.log('Generated quotation code:', code);
    
    const estimatedTotal = input.items.reduce(
      (sum, item) => sum + (item.estimatedUnitPrice || 0) * item.quantity,
      0
    );

    const newQuotation: Quotation = {
      id: crypto.randomUUID(),
      code,
      title: input.title,
      description: input.description,
      status: 'draft',
      quotationType: input.quotationType,
      requestId: input.requestId,
      maintenanceRequestId: input.maintenanceRequestId,
      items: input.items.map((item, index) => ({
        ...item,
        id: crypto.randomUUID(),
        quotationId: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      invitedSuppliers: input.supplierIds.map(supplierId => {
        const supplier = suppliers.find(s => s.id === supplierId);
        return {
          id: crypto.randomUUID(),
          quotationId: '',
          supplierId,
          supplierName: supplier?.name || '',
          supplierEmail: supplier?.email || '',
          supplierPhone: supplier?.phone,
          invitedAt: new Date().toISOString(),
          status: 'invited',
        };
      }),
      proposals: [],
      estimatedTotalAmount: estimatedTotal,
      requiredApprovalLevel: getRequiredApprovalLevel(estimatedTotal),
      approvals: [],
      department: input.department,
      costCenter: input.costCenter,
      justification: input.justification,
      priority: input.priority,
      responseDeadline: input.responseDeadline,
      deliveryDeadline: input.deliveryDeadline,
      auditLog: [],
      createdBy: user.id,
      createdByName: userProfile.name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Update IDs
    newQuotation.items = newQuotation.items.map(item => ({ ...item, quotationId: newQuotation.id }));
    newQuotation.invitedSuppliers = newQuotation.invitedSuppliers.map(s => ({ ...s, quotationId: newQuotation.id }));

    console.log('newQuotation object created:', newQuotation);
    console.log('Items:', newQuotation.items);
    console.log('Invited suppliers:', newQuotation.invitedSuppliers);

    // Save to database
    try {
      // Insert main quotation
      // Use only columns that exist in the database schema
      const insertData = {
        id: newQuotation.id,
        code: newQuotation.code,
        title: newQuotation.title,
        description: newQuotation.description,
        status: 'draft',
        quotation_type: newQuotation.quotationType,
        request_id: newQuotation.requestId || null,
        maintenance_request_id: newQuotation.maintenanceRequestId || null,
        product_id: newQuotation.items[0]?.productId || null,
        product_name: newQuotation.items[0]?.productName || newQuotation.title,
        requested_quantity: newQuotation.items[0]?.quantity || 1,
        final_total_amount: estimatedTotal,
        department: newQuotation.department,
        cost_center: newQuotation.costCenter,
        justification: newQuotation.justification,
        priority: newQuotation.priority,
        response_deadline: newQuotation.responseDeadline || null,
        deadline: newQuotation.deliveryDeadline || null,
        created_by: newQuotation.createdBy,
        created_by_name: newQuotation.createdByName,
      };
      console.log('Attempting to insert quotation with data:', insertData);
      
      const { error: quotationError } = await supabase
        .from('quotations')
        .insert(insertData);

      if (quotationError) {
        console.error('Error inserting quotation:', quotationError);
        throw quotationError;
      }
      
      console.log('Quotation inserted successfully');

      // Insert all items to quotation_items table
      if (newQuotation.items.length > 0) {
        const { error: itemsError } = await supabase
          .from('quotation_items')
          .insert(
            newQuotation.items.map(item => ({
              id: item.id,
              quotation_id: newQuotation.id,
              ...(item.productId ? { product_id: item.productId } : {}),
              product_name: item.productName,
              product_code: item.productCode || null,
              description: item.description || null,
              quantity: item.quantity,
              unit: item.unit,
              estimated_unit_price: item.estimatedUnitPrice || null,
            }))
          );
        if (itemsError) {
          console.error('Error inserting quotation items:', itemsError);
          // Don't throw — items can be re-added later
        }
      }

      // Insert invited suppliers
      if (newQuotation.invitedSuppliers.length > 0) {
        console.log('Inserting invited suppliers...');
        const { error: suppliersError } = await supabase
          .from('quotation_invited_suppliers')
          .insert(
            newQuotation.invitedSuppliers.map(supplier => ({
              quotation_id: newQuotation.id,
              supplier_id: supplier.supplierId,
              supplier_name: supplier.supplierName,
              supplier_email: supplier.supplierEmail || null,
              supplier_phone: supplier.supplierPhone || null,
              status: 'pending',
            }))
          );

        if (suppliersError) {
          console.error('Error inserting invited suppliers:', suppliersError);
          // Don't throw, just log - suppliers can be added later
        } else {
          console.log('Invited suppliers inserted successfully');
        }
      }
    } catch (error) {
      console.error('Error saving quotation to database:', error);
      throw error;
    }
    
    console.log('Updating local state and adding audit log...');
    setQuotations(prev => [newQuotation, ...prev]);
    
    await addAuditLog(newQuotation.id, 'created', { title: input.title });
    
    console.log('createQuotation completed successfully, returning:', newQuotation);
    return newQuotation;
  }, [user, userProfile, suppliers, addAuditLog]);

  const deleteQuotation = useCallback(async (id: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === id);
    if (!quotation) throw new Error('Cotação não encontrada');
    
    if (quotation.status !== 'draft') {
      throw new Error('Apenas cotações em rascunho podem ser excluídas');
    }

    // Itens, fornecedores convidados, propostas, aprovações, histórico e
    // mensagens saem junto (ON DELETE CASCADE). O filtro de status repete a
    // regra no banco: se a cotação saiu do rascunho noutra aba, nada é apagado.
    const { data: deleted, error: dbError } = await supabase
      .from('quotations')
      .delete()
      .eq('id', id)
      .eq('status', 'draft')
      .select('id');

    if (dbError) {
      console.error('Error deleting quotation:', dbError);
      throw new Error('Erro ao excluir cotação');
    }
    if (!deleted || deleted.length === 0) {
      throw new Error('A cotação não está mais em rascunho e não pode ser excluída');
    }

    setQuotations(prev => prev.filter(q => q.id !== id));
  }, [quotations]);

  // Grava as informações da cotação numa única atualização, só com as colunas
  // alteradas. O histórico (info_edited) e as regras de status, permissão e
  // validação ficam com o trigger quotation_guard_info_edit — nada é gravado
  // aqui no histórico. Devolve false quando nada mudou, sem chamar o banco.
  const updateQuotationInfo = useCallback(async (quotationId: string, info: QuotationInfo): Promise<boolean> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const diff = diffQuotationInfo(quotationInfoInputFrom(quotation), info);
    if (Object.keys(diff).length === 0) return false;

    const { data: row, error: dbError } = await supabase
      .from('quotations')
      .update(Object.fromEntries(Object.entries(diff).map(([column, change]) => [column, change.para])))
      .eq('id', quotationId)
      .select('title, description, justification, priority, cost_center, deadline, response_deadline, updated_at')
      .single();

    if (dbError) {
      console.error('Error updating quotation info:', dbError);
      throw new Error(triggerRuleMessage(dbError) ?? 'Erro ao salvar as informações da cotação');
    }

    setQuotations(prev => prev.map(q => (
      q.id === quotationId
        ? {
            ...q,
            title: row.title,
            description: row.description ?? undefined,
            justification: row.justification ?? undefined,
            priority: row.priority,
            costCenter: row.cost_center ?? undefined,
            deliveryDeadline: row.deadline ?? undefined,
            responseDeadline: row.response_deadline ?? undefined,
            updatedAt: row.updated_at ?? new Date().toISOString(),
          }
        : q
    )));

    return true;
  }, [quotations]);

  // ============================================
  // ITEM OPERATIONS
  // ============================================
  
  const addItem = useCallback(async (
    quotationId: string,
    item: Omit<QuotationItem, 'id' | 'quotationId' | 'createdAt' | 'updatedAt'>
  ): Promise<QuotationItem> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');
    
    if (!canModifyItems(quotation.status)) {
      throw new Error('Não é possível adicionar itens neste status');
    }

    const newItem: QuotationItem = {
      ...item,
      id: crypto.randomUUID(),
      quotationId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const estimatedTotal = [...quotation.items, newItem].reduce(
      (sum, i) => sum + (i.estimatedUnitPrice || 0) * i.quantity,
      0
    );

    const { error: itemError } = await supabase
      .from('quotation_items')
      .insert({
        id: newItem.id,
        quotation_id: quotationId,
        ...(item.productId ? { product_id: item.productId } : {}),
        product_name: item.productName,
        product_code: item.productCode || null,
        description: item.description || null,
        quantity: item.quantity,
        unit: item.unit,
        estimated_unit_price: item.estimatedUnitPrice || null,
      });
    if (itemError) throw itemError;

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          items: [...q.items, newItem],
          estimatedTotalAmount: estimatedTotal,
          requiredApprovalLevel: getRequiredApprovalLevel(estimatedTotal),
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'item_added', {}, { itemId: newItem.id, itemName: item.productName });

    return newItem;
  }, [quotations, addAuditLog]);

  const removeItem = useCallback(async (quotationId: string, itemId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');
    
    if (!canModifyItems(quotation.status)) {
      throw new Error('Não é possível remover itens neste status');
    }

    const item = quotation.items.find(i => i.id === itemId);
    const newItems = quotation.items.filter(i => i.id !== itemId);
    const estimatedTotal = newItems.reduce(
      (sum, i) => sum + (i.estimatedUnitPrice || 0) * i.quantity,
      0
    );

    const { error: deleteError } = await supabase
      .from('quotation_items')
      .delete()
      .eq('id', itemId);
    if (deleteError) throw deleteError;

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          items: newItems,
          estimatedTotalAmount: estimatedTotal,
          requiredApprovalLevel: getRequiredApprovalLevel(estimatedTotal),
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'item_removed', {}, { itemId, itemName: item?.productName });
  }, [quotations, addAuditLog]);

  // ============================================
  // SUPPLIER OPERATIONS
  // ============================================
  
  const addSupplier = useCallback(async (quotationId: string, supplierId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');
    
    if (!canModifySuppliers(quotation.status)) {
      throw new Error('Não é possível adicionar fornecedores neste status');
    }

    const supplier = suppliers.find(s => s.id === supplierId);
    if (!supplier) throw new Error('Fornecedor não encontrado');

    if (quotation.invitedSuppliers.some(s => s.supplierId === supplierId)) {
      throw new Error('Fornecedor já está na cotação');
    }

    const newInvite: InvitedSupplier = {
      id: crypto.randomUUID(),
      quotationId,
      supplierId,
      supplierName: supplier.name,
      supplierEmail: supplier.email,
      supplierPhone: supplier.phone,
      invitedAt: new Date().toISOString(),
      status: 'invited',
    };

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          invitedSuppliers: [...q.invitedSuppliers, newInvite],
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'supplier_added', {}, { supplierId, supplierName: supplier.name });
  }, [quotations, suppliers, addAuditLog]);

  const removeSupplier = useCallback(async (quotationId: string, supplierId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');
    
    if (!canModifySuppliers(quotation.status)) {
      throw new Error('Não é possível remover fornecedores neste status');
    }

    const supplier = quotation.invitedSuppliers.find(s => s.supplierId === supplierId);

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          invitedSuppliers: q.invitedSuppliers.filter(s => s.supplierId !== supplierId),
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'supplier_removed', {}, { supplierId, supplierName: supplier?.supplierName });
  }, [quotations, addAuditLog]);

  // ============================================
  // WORKFLOW OPERATIONS
  // ============================================
  
  const sendToSuppliers = useCallback(async (quotationId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const validation = validateTransition(quotation.status, 'sent_to_suppliers', {
      hasItems: quotation.items.length > 0,
      hasSuppliers: quotation.invitedSuppliers.length > 0,
      hasProposals: false,
      hasSelectedWinner: false,
      hasPendingApprovals: false,
      userCanApprove: false,
      userApprovalLimit: 0,
      quotationAmount: quotation.estimatedTotalAmount,
    });

    if (!validation.valid) {
      throw new Error(validation.messages.join('. '));
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          status: 'sent_to_suppliers',
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'sent_to_suppliers', {
      supplierCount: quotation.invitedSuppliers.length,
    }, {
      previousStatus: quotation.status,
      newStatus: 'sent_to_suppliers',
    });

    // In production, send notifications to suppliers here
  }, [quotations, addAuditLog]);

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
      
      // Add supplier to quotation
      setQuotations(prev => prev.map(q => {
        if (q.id === input.quotationId) {
          return {
            ...q,
            invitedSuppliers: [...q.invitedSuppliers, newInvite],
          };
        }
        return q;
      }));
      
      supplier = newInvite;
    }

    const proposalItems: ProposalItem[] = input.items.map(item => {
      const quotationItem = quotation.items.find(qi => qi.id === item.quotationItemId);
      return {
        id: crypto.randomUUID(),
        proposalId: '',
        quotationItemId: item.quotationItemId,
        productName: quotationItem?.productName || '',
        quantity: quotationItem?.quantity || 0,
        unitPrice: item.unitPrice,
        totalPrice: item.unitPrice * (quotationItem?.quantity || 0),
        deliveryTime: item.deliveryTime,
        brand: item.brand,
        notes: item.notes,
      };
    });

    const itemsTotal = proposalItems.reduce((sum, item) => sum + item.totalPrice, 0);
    const additionalTotal = (input.additionalCosts ?? []).reduce((sum, c) => sum + c.value, 0);
    const totalAmount = itemsTotal + additionalTotal;

    const proposal: SupplierProposal = {
      id: crypto.randomUUID(),
      quotationId: input.quotationId,
      supplierId: input.supplierId,
      supplierName: supplier.supplierName,
      status: 'submitted',
      items: proposalItems,
      totalAmount,
      additionalCosts: input.additionalCosts,
      deliveryTime: input.deliveryTime,
      paymentTerms: input.paymentTerms,
      paymentMethod: input.paymentMethod,
      boletoDueDays: input.boletoDueDays,
      validUntil: input.validUntil,
      notes: input.notes,
      submittedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Update proposal IDs
    proposal.items = proposal.items.map(item => ({ ...item, proposalId: proposal.id }));

    // Persist proposal to database
    try {
      const maxDeliveryDays = input.items.length > 0
        ? Math.max(...input.items.map(i => parseDeliveryDays(i.deliveryTime)))
        : 0;
      const { error: proposalError } = await supabase
        .from('quotation_proposals')
        .insert({
          id: proposal.id,
          quotation_id: input.quotationId,
          supplier_id: input.supplierId,
          supplier_name: supplier.supplierName,
          total_amount: totalAmount,
          additional_costs: input.additionalCosts ?? [],
          average_delivery_days: maxDeliveryDays,
          notes: input.notes || null,
          valid_until: input.validUntil || null,
          payment_method: input.paymentMethod || null,
          boleto_due_days: input.boletoDueDays ?? null,
          status: 'submitted',
          submitted_at: proposal.submittedAt,
          is_winner: false,
        });

      if (proposalError) {
        console.error('Error inserting proposal:', proposalError);
      } else if (proposal.items.length > 0) {
        // Materialize any legacy synthetic items (id ends with '_legacy_item') into real DB rows
        const legacyIdMap: Record<string, string> = {};
        const legacyItems = proposal.items.filter(item =>
          item.quotationItemId.endsWith('_legacy_item')
        );
        if (legacyItems.length > 0) {
          for (const legacyItem of legacyItems) {
            const newId = crypto.randomUUID();
            legacyIdMap[legacyItem.quotationItemId] = newId;
            const sourceItem = quotation.items.find(qi => qi.id === legacyItem.quotationItemId);
            await supabase.from('quotation_items').insert({
              id: newId,
              quotation_id: input.quotationId,
              product_name: sourceItem?.productName || '',
              ...(sourceItem?.productId ? { product_id: sourceItem.productId } : {}),
              quantity: sourceItem?.quantity || 1,
              unit: sourceItem?.unit || 'un',
            });
          }
          // Replace legacy IDs in proposal items and local quotation state
          proposal.items = proposal.items.map(item =>
            legacyIdMap[item.quotationItemId]
              ? { ...item, quotationItemId: legacyIdMap[item.quotationItemId] }
              : item
          );
          setQuotations(prev => prev.map(q => {
            if (q.id !== input.quotationId) return q;
            return {
              ...q,
              items: q.items.map(qi =>
                legacyIdMap[qi.id] ? { ...qi, id: legacyIdMap[qi.id] } : qi
              ),
            };
          }));
        }

        const { error: itemsError } = await supabase
          .from('quotation_proposal_items')
          .insert(
            proposal.items.map(item => ({
              id: item.id,
              proposal_id: proposal.id,
              quotation_item_id: item.quotationItemId,
              unit_price: item.unitPrice,
              total_price: item.totalPrice,
              delivery_days: parseDeliveryDays(item.deliveryTime),
              notes: item.notes || null,
            }))
          );
        if (itemsError) {
          console.error('Error inserting proposal items:', itemsError);
        }
      }
    } catch (dbErr) {
      console.error('Error persisting proposal to DB:', dbErr);
      // Don't throw — proposal is in local state; user can still use the app
    }

    // Determine new status
    let newStatus = quotation.status;
    if (quotation.status === 'sent_to_suppliers') {
      newStatus = 'waiting_responses';
    }

    // Check if all suppliers responded
    const respondedCount = quotation.proposals.length + 1;
    if (respondedCount >= quotation.invitedSuppliers.length) {
      newStatus = 'under_review';
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === input.quotationId) {
        return {
          ...q,
          status: newStatus,
          proposals: [...q.proposals, proposal],
          invitedSuppliers: q.invitedSuppliers.map(s => 
            s.supplierId === input.supplierId 
              ? { ...s, status: 'responded' as const }
              : s
          ),
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(input.quotationId, 'supplier_response', {
      totalAmount,
    }, {
      supplierId: input.supplierId,
      supplierName: supplier.supplierName,
      amount: totalAmount,
    });

    return proposal;
  }, [quotations, suppliers, addAuditLog]);

  const updateProposal = useCallback(async (proposalId: string, input: SubmitProposalInput): Promise<SupplierProposal> => {
    const quotation = quotations.find(q => q.id === input.quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const existing = quotation.proposals.find(p => p.id === proposalId);
    if (!existing) throw new Error('Proposta não encontrada');

    if (!['draft', 'sent_to_suppliers', 'waiting_responses'].includes(quotation.status)) {
      throw new Error('Não é possível editar proposta neste status');
    }

    let proposalItems: ProposalItem[] = input.items.map(item => {
      const quotationItem = quotation.items.find(qi => qi.id === item.quotationItemId);
      return {
        id: crypto.randomUUID(),
        proposalId,
        quotationItemId: item.quotationItemId,
        productName: quotationItem?.productName || '',
        quantity: quotationItem?.quantity || 0,
        unitPrice: item.unitPrice,
        totalPrice: item.unitPrice * (quotationItem?.quantity || 0),
        deliveryTime: item.deliveryTime,
        brand: item.brand,
        notes: item.notes,
      };
    });

    const itemsTotal = proposalItems.reduce((sum, item) => sum + item.totalPrice, 0);
    const additionalTotal = (input.additionalCosts ?? []).reduce((sum, c) => sum + c.value, 0);
    const totalAmount = itemsTotal + additionalTotal;
    const maxDeliveryDays = input.items.length > 0
      ? Math.max(...input.items.map(i => parseDeliveryDays(i.deliveryTime)))
      : 0;

    try {
      // Materialize any legacy synthetic items (id ends with '_legacy_item') into real DB rows,
      // same as submitProposal, so editing a proposal referencing one doesn't violate the FK below.
      const legacyItems = proposalItems.filter(item => item.quotationItemId.endsWith('_legacy_item'));
      if (legacyItems.length > 0) {
        const legacyIdMap: Record<string, string> = {};
        for (const legacyItem of legacyItems) {
          const newId = crypto.randomUUID();
          legacyIdMap[legacyItem.quotationItemId] = newId;
          const sourceItem = quotation.items.find(qi => qi.id === legacyItem.quotationItemId);
          await supabase.from('quotation_items').insert({
            id: newId,
            quotation_id: input.quotationId,
            product_name: sourceItem?.productName || '',
            ...(sourceItem?.productId ? { product_id: sourceItem.productId } : {}),
            quantity: sourceItem?.quantity || 1,
            unit: sourceItem?.unit || 'un',
          });
        }
        proposalItems = proposalItems.map(item =>
          legacyIdMap[item.quotationItemId]
            ? { ...item, quotationItemId: legacyIdMap[item.quotationItemId] }
            : item
        );
        setQuotations(prev => prev.map(q => {
          if (q.id !== input.quotationId) return q;
          return {
            ...q,
            items: q.items.map(qi => (legacyIdMap[qi.id] ? { ...qi, id: legacyIdMap[qi.id] } : qi)),
          };
        }));
      }

      const { error: proposalError } = await supabase
        .from('quotation_proposals')
        .update({
          total_amount: totalAmount,
          additional_costs: input.additionalCosts ?? [],
          average_delivery_days: maxDeliveryDays,
          notes: input.notes || null,
          valid_until: input.validUntil || null,
          payment_method: input.paymentMethod || null,
          boleto_due_days: input.boletoDueDays ?? null,
        })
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
          .insert(
            proposalItems.map(item => ({
              id: item.id,
              proposal_id: proposalId,
              quotation_item_id: item.quotationItemId,
              unit_price: item.unitPrice,
              total_price: item.totalPrice,
              delivery_days: parseDeliveryDays(item.deliveryTime),
              notes: item.notes || null,
            }))
          );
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
  }, [quotations, addAuditLog]);

  const deleteProposal = useCallback(async (quotationId: string, proposalId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    const existing = quotation.proposals.find(p => p.id === proposalId);
    if (!existing) throw new Error('Proposta não encontrada');

    if (!['draft', 'sent_to_suppliers', 'waiting_responses'].includes(quotation.status)) {
      throw new Error('Não é possível excluir proposta neste status');
    }
    if (quotation.selectedProposalId === proposalId) {
      throw new Error('Não é possível excluir a proposta selecionada');
    }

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
  }, [quotations, addAuditLog]);

  // Advance directly to under_review (manual flow - skip API sending)
  const advanceToReview = useCallback(async (quotationId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (quotation.proposals.length < 1) {
      throw new Error('É necessária ao menos 1 proposta para avançar para análise');
    }

    const { error: dbError } = await supabase
      .from('quotations')
      .update({ status: 'under_review' })
      .eq('id', quotationId);

    if (dbError) {
      console.error('Error updating quotation status:', dbError);
      throw new Error('Erro ao atualizar status da cotação');
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          status: 'under_review',
          updatedAt: new Date().toISOString(),
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'updated', {
      note: 'Cotação avançada manualmente para análise',
      proposalCount: quotation.proposals.length,
    }, {
      previousStatus: quotation.status,
      newStatus: 'under_review',
    });
  }, [quotations, addAuditLog]);

  const selectWinner = useCallback(async (quotationId: string, proposalId: string): Promise<void> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!canSelectWinner(quotation.status)) {
      throw new Error('Não é possível selecionar vencedor neste status');
    }

    const proposal = quotation.proposals.find(p => p.id === proposalId);
    if (!proposal) throw new Error('Proposta não encontrada');

    // Persist winner selection to DB
    const now = new Date().toISOString();
    const { error: quotationUpdateError } = await supabase
      .from('quotations')
      .update({
        selected_proposal_id: proposalId,
        final_total_amount: proposal.totalAmount,
      })
      .eq('id', quotationId);

    if (quotationUpdateError) {
      console.error('Error saving selected proposal:', quotationUpdateError);
      throw new Error('Erro ao salvar proposta selecionada');
    }

    // Mark winning proposal as selected, others as rejected
    const { error: winnerError } = await supabase
      .from('quotation_proposals')
      .update({ is_winner: true, status: 'selected', selected_at: now })
      .eq('id', proposalId);

    if (winnerError) {
      console.error('Error marking proposal as winner:', winnerError);
    }

    const otherIds = quotation.proposals.filter(p => p.id !== proposalId).map(p => p.id);
    if (otherIds.length > 0) {
      await supabase
        .from('quotation_proposals')
        .update({ is_winner: false, status: 'rejected' })
        .in('id', otherIds);
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          selectedProposalId: proposalId,
          selectedSupplierId: proposal.supplierId,
          selectedSupplierName: proposal.supplierName,
          selectedTotalAmount: proposal.totalAmount,
          finalTotalAmount: proposal.totalAmount,
          proposals: q.proposals.map(p => ({
            ...p,
            status: p.id === proposalId ? 'selected' : 'rejected',
            selectedAt: p.id === proposalId ? now : undefined,
            rejectedAt: p.id !== proposalId ? now : undefined,
          })),
          updatedAt: now,
        };
      }
      return q;
    }));

    // Mesma entrada de troca de vencedora nas duas etapas de aprovação; o
    // status em que a troca aconteceu distingue a etapa do gestor.
    await addAuditLog(quotationId, 'proposal_selected', { quotationStatus: quotation.status }, {
      supplierId: proposal.supplierId,
      supplierName: proposal.supplierName,
      amount: proposal.totalAmount,
    });
  }, [quotations, addAuditLog]);

  // Dispara os emails pelo endpoint genérico sem segurar quem chamou: o envio
  // é melhor esforço e nunca bloqueia nem reverte a mudança que o originou.
  // A resposta é conferida em segundo plano — uma falha (SMTP, template, rede)
  // vira o aviso `emailWarning` em vez de sumir.
  const sendEmailNotifications = useCallback((notifications: EmailNotificationRequest[], context: string): void => {
    for (const notification of notifications) {
      void (async () => {
        let reason: string | null;
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const response = await fetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
            body: JSON.stringify(notification),
          });
          const body: unknown = await response.json().catch(() => null);
          reason = emailSendFailureReason(response.status, body);
        } catch (err) {
          console.warn(`Error sending ${context}:`, err);
          reason = 'falha de conexão';
        }

        if (reason) {
          console.error(`Error sending ${context} to ${notification.to}:`, reason);
          setEmailWarning(buildEmailFailureWarning(notification.to, reason));
        }
      })();
    }
  }, []);

  // Busca o email do destinatário, monta a notificação e dispara. Melhor
  // esforço: qualquer falha só é logada — nunca desfaz a mudança que originou
  // o aviso. Builder que devolve null (usuário sem email) não envia nada.
  const notifyUser = useCallback(async (
    userId: string,
    build: (recipient: ApproverWithEmail) => EmailNotificationRequest | null,
    context: string,
  ): Promise<void> => {
    try {
      const { data: profile, error: profileError } = await supabase
        .from('user_profiles')
        .select('email')
        .eq('id', userId)
        .maybeSingle();

      if (profileError || !profile) {
        console.error(`Error fetching recipient for ${context}:`, profileError);
        setEmailWarning('O email de aviso não foi enviado: não foi possível carregar o destinatário. Avise a pessoa por outro meio.');
        return;
      }

      const notification = build({ user_email: profile.email });
      if (notification) {
        sendEmailNotifications([notification], context);
      } else {
        setEmailWarning('O email de aviso não foi enviado: o destinatário não tem email cadastrado. Avise a pessoa por outro meio.');
      }
    } catch (notifyErr) {
      console.error(`Error sending ${context}:`, notifyErr);
      setEmailWarning('O email de aviso não foi enviado por um erro inesperado. Avise a pessoa por outro meio.');
    }
  }, [sendEmailNotifications]);

  // Avisa por email o gestor do pedido de que a cotação entrou na etapa dele
  // (envio para aprovação ou troca de gestor). Melhor esforço, como o de alçada.
  const notifyRequesterManager = useCallback((quotation: Quotation, managerId: string): Promise<void> => (
    notifyUser(
      managerId,
      (manager) => buildManagerApprovalNotification(quotation, manager),
      'quotation manager approval notification',
    )
  ), [notifyUser]);

  // Avisa por email o comprador (quem criou a cotação) de que o gestor do
  // pedido rejeitou e a cotação voltou para "Em análise".
  const notifyBuyerOfManagerRejection = useCallback((quotation: Quotation, rejection: ManagerRejection): Promise<void> => (
    notifyUser(
      quotation.createdBy,
      (buyer) => buildManagerRejectionNotification(quotation, buyer, rejection),
      'quotation manager rejection notification',
    )
  ), [notifyUser]);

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
  }, [quotations, addAuditLog, clearManagerApproval, notifyRequesterManager]);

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
  }, [quotations, getPermissions, addAuditLog, notifyRequesterManager]);

  // Notifica por email todo gestor com alçada suficiente para o valor da
  // cotação — disparado quando a cotação entra na etapa de alçada. Melhor
  // esforço: uma falha aqui nunca reverte a mudança de status.
  const notifyAlcadaApprovers = useCallback(async (quotation: Quotation): Promise<void> => {
    try {
      const amount = getQuotationAmount(quotation);
      const { data: approvers, error: approversError } = await supabase
        .from('user_approval_limits_with_details')
        .select('user_email')
        .eq('can_approve', true)
        .gte('effective_max_amount', amount);

      if (approversError) {
        console.error('Error fetching approvers for quotation approval notification:', approversError);
        setEmailWarning('Os emails para os aprovadores por alçada não foram enviados: não foi possível carregar os aprovadores.');
        return;
      }

      const notifications = buildQuotationApprovalNotifications(quotation, approvers || []);
      if (notifications.length === 0) {
        setEmailWarning('Nenhum aprovador com alçada para este valor tem email cadastrado — ninguém foi avisado por email.');
        return;
      }
      sendEmailNotifications(notifications, 'quotation approval notification');
    } catch (notifyErr) {
      console.error('Error notifying approvers of quotation awaiting approval:', notifyErr);
      setEmailWarning('Os emails para os aprovadores por alçada não foram enviados por um erro inesperado.');
    }
  }, [sendEmailNotifications]);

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
          approvals: [
            ...q.approvals.filter(a => a.level !== MANAGER_APPROVAL_LEVEL && a.level !== waivedApproval?.level),
            newApproval,
            ...(waivedApproval ? [waivedApproval] : []),
          ],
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
  }, [user, userProfile, addAuditLog]);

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
  }, [user, userProfile]);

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
    const revertsToReview = quotation.status === 'awaiting_approval' || quotation.status === 'awaiting_manager_approval';
    if (revertsToReview) {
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
    if (revertsToReview) {
      await clearManagerApproval(quotationId);
    }

    // If reverting from an approval stage, reset proposal statuses back to submitted
    if (revertsToReview) {
      const proposalIds = quotation.proposals.map(p => p.id);
      if (proposalIds.length > 0) {
        await supabase
          .from('quotation_proposals')
          .update({ is_winner: false, status: 'submitted', selected_at: null })
          .in('id', proposalIds);
      }
    }

    setQuotations(prev => prev.map(q => {
      if (q.id !== quotationId) return q;
      const updated: typeof q = {
        ...q,
        status: previousStatus,
        updatedAt: new Date().toISOString(),
      };
      if (revertsToReview) {
        updated.selectedProposalId = undefined;
        updated.selectedSupplierId = undefined;
        updated.selectedSupplierName = undefined;
        updated.selectedTotalAmount = undefined;
        updated.finalTotalAmount = undefined;
        updated.proposals = q.proposals.map(p => ({ ...p, status: 'submitted' as const, selectedAt: undefined }));
      }
      if (quotation.status === 'approved') {
        updated.approvals = approvalsAfterRevert(q.approvals, quotation.requiredApprovalLevel, previousStatus);
      }
      if (revertsToReview) {
        updated.approvals = q.approvals.filter(a => a.level !== MANAGER_APPROVAL_LEVEL);
      }
      return updated;
    }));

    await addAuditLog(quotationId, 'updated', {
      note: `Status revertido de "${quotation.status}" para "${previousStatus}"`,
    }, {
      previousStatus: quotation.status,
      newStatus: previousStatus,
    });
  }, [quotations, addAuditLog, clearManagerApproval]);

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
  }, [quotations, addAuditLog]);

  const convertToPurchase = useCallback(async (quotationId: string): Promise<string> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) throw new Error('Cotação não encontrada');

    if (!canConvertToPurchase(quotation.status)) {
      throw new Error('Cotação não pode ser convertida em pedido neste status');
    }

    const purchaseOrderId = crypto.randomUUID();
    const purchaseOrderCode = `PED-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const now = new Date().toISOString();

    const { error: dbError } = await supabase
      .from('quotations')
      .update({
        status: 'converted_to_purchase',
        purchase_order_id: purchaseOrderId,
        purchase_order_code: purchaseOrderCode,
        converted_to_purchase_at: now,
      })
      .eq('id', quotationId);

    if (dbError) {
      console.error('Error converting to purchase:', dbError);
      throw new Error('Erro ao converter em pedido');
    }

    setQuotations(prev => prev.map(q => {
      if (q.id === quotationId) {
        return {
          ...q,
          status: 'converted_to_purchase',
          purchaseOrderId,
          purchaseOrderCode,
          convertedAt: now,
          updatedAt: now,
        };
      }
      return q;
    }));

    await addAuditLog(quotationId, 'converted_to_purchase', {
      purchaseOrderId,
      purchaseOrderCode,
    }, {
      previousStatus: 'approved',
      newStatus: 'converted_to_purchase',
    });

    return purchaseOrderCode;
  }, [quotations, addAuditLog]);

  // ============================================
  // RETURN
  // ============================================
  
  return {
    // Data
    quotations,
    filteredQuotations,
    suppliers,
    selectedQuotation,
    metrics,
    loading,
    error,
    emailWarning,
    dismissEmailWarning,

    // Filters & Sort
    filters,
    setFilters,
    sort,
    setSort,
    
    // Selection
    setSelectedQuotation,
    
    // CRUD
    createQuotation,
    deleteQuotation,
    updateQuotationInfo,
    
    // Items
    addItem,
    removeItem,
    
    // Suppliers
    addSupplier,
    removeSupplier,
    
    // Workflow
    sendToSuppliers,
    submitProposal,
    updateProposal,
    deleteProposal,
    selectWinner,
    advanceToReview,
    revertStatus,
    submitForApproval,
    changeRequesterManager,
    approveQuotation,
    rejectQuotation,
    cancelQuotation,
    convertToPurchase,
    
    // Permissions & Approval Config
    getPermissions,
    userApprovalConfig,
    refreshApprovalConfig: fetchUserApprovalLimit,
    
    // Refresh
    refresh: fetchQuotations,
    refreshSuppliers: fetchSuppliers,
  };
};
