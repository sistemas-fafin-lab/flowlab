import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../hooks/useAuth';
import { useQuotationProposals, type SupplierOption } from './useQuotationProposals';
import { useQuotationApproval } from './useQuotationApproval';
import { useMyApprovalLimit } from './useMyApprovalLimit';
import { getRequiredApprovalLevel } from '../utils/approvalLevel';
import { triggerRuleMessage } from '../utils/triggerRuleMessage';
import {
  Quotation,
  QuotationStatus,
  QuotationItem,
  InvitedSupplier,
  SupplierProposal,
  QuotationApproval,
  QuotationAuditLog,
  QuotationMetrics,
  QuotationFilters,
  QuotationSort,
  CreateQuotationInput,
  QuotationPermissions,
  QuotationActionType,
} from '../types';
import { getQuotationAmount } from '../utils/getQuotationAmount';
import { estimatedTotalFromItems } from '../utils/estimatedTotal';
import { getQuotationAmountFromRow } from '../utils/getQuotationAmountFromRow';
import { winnerFromProposals } from '../utils/winnerFromProposals';
import { proposalStatusFromRow } from '../utils/proposalStatusFromRow';
import { diffQuotationInfo, quotationInfoInputFrom, type QuotationInfo } from '../utils/quotationInfo';
import {
  validateTransition,
  canModifyItems,
  canModifySuppliers,
  canSelectWinner,
  canApproveOrReject,
  canConvertToPurchase,
  canCancel,
  canEditInfo,
  getPreviousStatus,
  isManagerApprovalStage,
} from '../workflow/stateMachine';

// Generate unique quotation code
const generateQuotationCode = (): string => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `COT-${year}${month}-${random}`;
};

export const useQuotation = () => {
  const { user, userProfile } = useAuth();
  
  // State
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  
  // Alçada do usuário logado (issue 08: limite efetivo calculado em Usuários)
  const { userApprovalConfig, refreshApprovalConfig } = useMyApprovalLimit(user?.id);
  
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
        // quotations não tem colunas do vencedor: vêm da proposta selecionada.
        ...winnerFromProposals(q.selected_proposal_id, proposals),
        // estimated_total é gravado pelo gatilho de quotation_items (issue 40);
        // final_total_amount só existe depois de escolher a vencedora.
        estimatedTotalAmount: q.estimated_total ?? undefined,
        finalTotalAmount: q.final_total_amount ?? undefined,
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
        q.items.some(i => (i.productName ?? '').toLowerCase().includes(search))
      );
    }
    if (filters.minAmount !== undefined) {
      result = result.filter(q => getQuotationAmount(q) >= filters.minAmount!);
    }
    if (filters.maxAmount !== undefined) {
      result = result.filter(q => getQuotationAmount(q) <= filters.maxAmount!);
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
          // A coluna "Valor" mostra getQuotationAmount; a ordenação segue ela.
          comparison = getQuotationAmount(a) - getQuotationAmount(b);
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
      totalValueUnderAnalysis: active.reduce((sum, q) => sum + getQuotationAmount(q), 0),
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
    
    const estimatedTotal = estimatedTotalFromItems(input.items);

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
      requiredApprovalLevel: getRequiredApprovalLevel(estimatedTotal ?? 0),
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
        // O gatilho de quotation_items regrava ao inserir os itens; gravar aqui
        // também deixa o valor certo mesmo se a inserção dos itens falhar.
        estimated_total: estimatedTotal ?? null,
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

    // O banco regrava quotations.estimated_total pelo gatilho de quotation_items.
    const estimatedTotal = estimatedTotalFromItems([...quotation.items, newItem]);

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
          requiredApprovalLevel: getRequiredApprovalLevel(
            getQuotationAmount({ finalTotalAmount: q.finalTotalAmount, estimatedTotalAmount: estimatedTotal })
          ),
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
    // O banco regrava quotations.estimated_total pelo gatilho de quotation_items.
    const estimatedTotal = estimatedTotalFromItems(newItems);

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
          requiredApprovalLevel: getRequiredApprovalLevel(
            getQuotationAmount({ finalTotalAmount: q.finalTotalAmount, estimatedTotalAmount: estimatedTotal })
          ),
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
      quotationAmount: getQuotationAmount(quotation),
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

  const { submitProposal, updateProposal, deleteProposal } = useQuotationProposals({
    quotations,
    setQuotations,
    suppliers,
    addAuditLog,
  });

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

  const {
    emailWarning,
    dismissEmailWarning,
    submitForApproval,
    changeRequesterManager,
    approveQuotation,
    rejectQuotation,
    revertStatus,
    cancelQuotation,
  } = useQuotationApproval({ quotations, setQuotations, getPermissions, addAuditLog });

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
    refreshApprovalConfig,
    
    // Refresh
    refresh: fetchQuotations,
    refreshSuppliers: fetchSuppliers,
  };
};
