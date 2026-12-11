// Linhas do banco → tipos da Manutenção, e o que a troca de status grava. Regras puras:
// quem busca e grava (useMaintenanceRequest) só entrega as linhas e o instante.

import type { MaintenanceInventoryItem, MaintenanceRequest, MaintenanceStatus } from '../../../types';

export interface LinhaManutencao {
  id: string;
  codigo: string;
  requester_id: string;
  requester_name: string;
  requester_email: string;
  department: string;
  local_ocorrencia: string;
  descricao: string;
  impacto_operacional: string;
  data_identificacao: string;
  prioridade: MaintenanceRequest['prioridade'];
  status: MaintenanceStatus;
  images: string[] | null;
  assigned_to?: string | null;
  assigned_at?: string | null;
  completed_at?: string | null;
  completion_notes?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LinhaItemDeManutencao {
  id: string;
  maintenance_request_id: string;
  product_id: string;
  product_name: string;
  movement_id?: string | null;
  quantity: number;
  created_at: string;
}

export interface DadosDaTrocaDeStatus {
  assignedTo?: string;
  completionNotes?: string;
  cancellationReason?: string;
}

export function mapMaintenanceRequestRow(linha: LinhaManutencao): MaintenanceRequest {
  return {
    id: linha.id,
    codigo: linha.codigo,
    requesterId: linha.requester_id,
    requesterName: linha.requester_name,
    requesterEmail: linha.requester_email,
    department: linha.department,
    localOcorrencia: linha.local_ocorrencia,
    descricao: linha.descricao,
    impactoOperacional: linha.impacto_operacional,
    dataIdentificacao: linha.data_identificacao,
    prioridade: linha.prioridade,
    status: linha.status,
    images: linha.images || [],
    assignedTo: linha.assigned_to,
    assignedAt: linha.assigned_at,
    completedAt: linha.completed_at,
    completionNotes: linha.completion_notes,
    cancelledAt: linha.cancelled_at,
    cancellationReason: linha.cancellation_reason,
    createdAt: linha.created_at,
    updatedAt: linha.updated_at,
  };
}

export function mapMaintenanceInventoryItemRow(linha: LinhaItemDeManutencao): MaintenanceInventoryItem {
  return {
    id: linha.id,
    maintenanceRequestId: linha.maintenance_request_id,
    productId: linha.product_id,
    productName: linha.product_name,
    movementId: linha.movement_id,
    quantity: linha.quantity,
    createdAt: linha.created_at,
  };
}

/**
 * O que gravar em `maintenance_requests` ao mudar o status: o status e, conforme ele,
 * quem assumiu e quando (só se `assignedTo` vier), quando concluiu e as notas, ou quando
 * cancelou e o motivo.
 */
export function montarPatchStatusManutencao(
  newStatus: MaintenanceStatus,
  additionalData: DadosDaTrocaDeStatus | undefined,
  agoraIso: string,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { status: newStatus };

  if (newStatus === 'in_progress' && additionalData?.assignedTo) {
    patch.assigned_to = additionalData.assignedTo;
    patch.assigned_at = agoraIso;
  }

  if (newStatus === 'completed') {
    patch.completed_at = agoraIso;
    if (additionalData?.completionNotes) patch.completion_notes = additionalData.completionNotes;
  }

  if (newStatus === 'cancelled') {
    patch.cancelled_at = agoraIso;
    if (additionalData?.cancellationReason) patch.cancellation_reason = additionalData.cancellationReason;
  }

  return patch;
}
