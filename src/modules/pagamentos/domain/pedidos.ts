// Linha de payment_requests → PaymentRequest, e o que a troca de status grava. Regras
// puras: quem busca e grava (usePaymentRequest) só entrega as linhas e o instante.

import type { PaymentRequest, PaymentRequestStatus } from '../../../types';

type Anexo = { url: string; name: string };

export interface LinhaPedido {
  id: string;
  codigo: string;
  codigo_compacto: string;
  tipo_solicitacao: PaymentRequest['tipoSolicitacao'];
  documento_numero: string;
  fornecedor: string;
  cpf_cnpj: string;
  valor_total: number;
  forma_pagamento: PaymentRequest['formaPagamento'];
  dados_pagamento: string;
  descricao_detalhada: string;
  solicitado_por: string;
  solicitante_id?: string | null;
  autorizado_por?: string | null;
  autorizado_por_id?: string | null;
  autorizado_em?: string | null;
  rejeitado_por?: string | null;
  data_pagamento: string;
  email_usuario: string;
  department?: string | null;
  status: PaymentRequestStatus;
  pdf_url?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachments?: Anexo[] | null;
  created_at: string;
  updated_at: string;
  approved_by?: string | null;
  approval_date?: string | null;
  rejection_reason?: string | null;
}

/**
 * Converte a linha. Os anexos vêm de `attachments`; pedido antigo, de antes da lista,
 * tem só `attachment_url`/`attachment_name`, e vira uma lista de um anexo.
 */
export function mapPaymentRequestRow(linha: LinhaPedido): PaymentRequest {
  return {
    id: linha.id,
    codigo: linha.codigo,
    codigoCompacto: linha.codigo_compacto,
    tipoSolicitacao: linha.tipo_solicitacao,
    documentoNumero: linha.documento_numero,
    fornecedor: linha.fornecedor,
    cpfCnpj: linha.cpf_cnpj,
    valorTotal: linha.valor_total,
    formaPagamento: linha.forma_pagamento,
    dadosPagamento: linha.dados_pagamento,
    descricaoDetalhada: linha.descricao_detalhada,
    solicitadoPor: linha.solicitado_por,
    solicitanteId: linha.solicitante_id ?? undefined,
    autorizadoPor: linha.autorizado_por,
    autorizadoPorId: linha.autorizado_por_id ?? undefined,
    autorizadoEm: linha.autorizado_em ?? undefined,
    rejeitadoPor: linha.rejeitado_por ?? undefined,
    dataPagamento: linha.data_pagamento,
    emailUsuario: linha.email_usuario,
    department: linha.department,
    status: linha.status,
    pdfUrl: linha.pdf_url,
    attachmentUrl: linha.attachment_url,
    attachmentName: linha.attachment_name,
    attachments: Array.isArray(linha.attachments) && linha.attachments.length > 0
      ? linha.attachments
      : linha.attachment_url
        ? [{ url: linha.attachment_url, name: linha.attachment_name || '' }]
        : [],
    createdAt: linha.created_at,
    updatedAt: linha.updated_at,
    approvedBy: linha.approved_by,
    approvalDate: linha.approval_date,
    rejectionReason: linha.rejection_reason,
  };
}

export interface DadosDaDecisao {
  approvedBy?: string;
  rejectionReason?: string;
  rejeitadoPor?: string;
}

/**
 * O que gravar em `payment_requests` ao mudar o status: o status e `updated_at`; quem
 * aprovou e quando, se `approvedBy` vier; o motivo e quem rejeitou, se vierem.
 */
export function montarPatchStatusPagamento(
  status: PaymentRequestStatus,
  dados: DadosDaDecisao,
  agoraIso: string,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { status, updated_at: agoraIso };
  if (dados.approvedBy) {
    patch.approved_by = dados.approvedBy;
    patch.approval_date = agoraIso;
  }
  if (dados.rejectionReason) patch.rejection_reason = dados.rejectionReason;
  if (dados.rejeitadoPor) patch.rejeitado_por = dados.rejeitadoPor;
  return patch;
}
