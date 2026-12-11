// Linhas do banco → tipos do domínio de estoque, solicitações, fornecedores e cotações.
// Regras puras: quem busca (useInventory) só entrega as linhas que o Supabase devolveu.

import type {
  Product,
  ProductChangeLog,
  Quotation,
  QuotationItem,
  Request,
  StockLocation,
  StockMovement,
  Supplier,
} from '../../../types';
import { camposEpiDaLinha, type CamposEpi } from '../../../utils/epi';

type Anexo = { url: string; name: string };

export interface LinhaProduto {
  id: string;
  name: string;
  code: string;
  category: string;
  quantity: number;
  unit: string;
  supplier: string;
  batch: string;
  entry_date: string;
  expiration_date: string;
  location: string;
  min_stock: number;
  status: string;
  unit_price?: number | null;
  invoicenumber?: string | null;
  iswithholding?: boolean | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  is_epi?: boolean | null;
  epi_identificacao_tipo?: string | null;
  epi_identificacao_numero?: string | null;
  epi_identificacao_validade?: string | null;
}

export function mapProductRow(linha: LinhaProduto): Product {
  const unitPrice = linha.unit_price || 0;
  return {
    id: linha.id,
    name: linha.name,
    code: linha.code,
    category: linha.category as Product['category'],
    quantity: linha.quantity,
    unit: linha.unit,
    supplier: linha.supplier,
    batch: linha.batch,
    entryDate: linha.entry_date,
    expirationDate: linha.expiration_date,
    location: linha.location,
    minStock: linha.min_stock,
    status: linha.status as Product['status'],
    unitPrice,
    totalValue: linha.quantity * unitPrice,
    invoiceNumber: linha.invoicenumber || '',
    isWithholding: linha.iswithholding || false,
    supplierId: linha.supplier_id || '',
    supplierName: linha.supplier_name || '',
    ...camposEpiDaLinha(linha),
  };
}

export interface LinhaMovimentacao {
  id: string;
  product_id: string;
  product_name: string;
  type: string;
  reason: string;
  quantity: number;
  date: string;
  request_id?: string | null;
  authorized_by?: string | null;
  notes?: string | null;
  from_location_id?: string | null;
  to_location_id?: string | null;
  unit_price?: number | null;
}

export function mapMovementRow(linha: LinhaMovimentacao): StockMovement {
  const unitPrice = linha.unit_price || 0;
  return {
    id: linha.id,
    productId: linha.product_id,
    productName: linha.product_name,
    type: linha.type as StockMovement['type'],
    reason: linha.reason as StockMovement['reason'],
    quantity: linha.quantity,
    date: linha.date,
    requestId: linha.request_id,
    authorizedBy: linha.authorized_by,
    notes: linha.notes,
    fromLocationId: linha.from_location_id ?? undefined,
    toLocationId: linha.to_location_id ?? undefined,
    unitPrice,
    totalValue: linha.quantity * unitPrice,
  };
}

export interface LinhaSolicitacao {
  id: string;
  type: string;
  items?: unknown;
  reason: string;
  requested_by: string;
  requested_by_user_id?: string | null;
  request_date: string;
  status: string;
  priority?: string | null;
  approved_by?: string | null;
  approval_date?: string | null;
  notes?: string | null;
  department?: string | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  received_by?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachments?: unknown;
  approver_id?: string | null;
  decided_without_approver?: boolean | null;
  rejection_comment?: string | null;
  /** FK para uma linha: vem objeto, não lista (database.types não tem as Relationships). */
  approver?: unknown;
}

/**
 * `idsComAssinatura`: ids das solicitações com `receiver_signature`, lidos à parte para a lista
 * não carregar a assinatura (PNG em base64). Sem lista de anexos, usa o anexo único legado
 * (`attachment_url`).
 */
export function mapRequestRow(linha: LinhaSolicitacao, idsComAssinatura: ReadonlySet<string>): Request {
  const anexos = linha.attachments as Anexo[] | null | undefined;
  return {
    id: linha.id,
    type: linha.type as Request['type'],
    items: (linha.items as Request['items']) || [],
    reason: linha.reason,
    requestedBy: linha.requested_by,
    requestedByUserId: linha.requested_by_user_id ?? null,
    requestDate: linha.request_date,
    status: linha.status as Request['status'],
    priority: (linha.priority as Request['priority']) || 'standard',
    approvedBy: linha.approved_by,
    approvalDate: linha.approval_date,
    approverId: linha.approver_id ?? null,
    approverName: (linha.approver as { name: string } | null | undefined)?.name ?? null,
    decidedWithoutApprover: linha.decided_without_approver ?? false,
    rejectionComment: linha.rejection_comment ?? null,
    notes: linha.notes,
    department: linha.department,
    supplierId: linha.supplier_id,
    supplierName: linha.supplier_name,
    hasReceiverSignature: idsComAssinatura.has(linha.id),
    received_by: linha.received_by,
    attachmentUrl: linha.attachment_url,
    attachmentName: linha.attachment_name,
    attachments: Array.isArray(anexos) && anexos.length > 0
      ? anexos
      : linha.attachment_url
        ? [{ url: linha.attachment_url, name: linha.attachment_name || '' }]
        : [],
  };
}

export interface LinhaFornecedor {
  id: string;
  name: string;
  cnpj: string;
  email: string;
  phone: string;
  address?: string | null;
  /** Coluna antiga; a nova é `contact_person`. */
  contactperson?: string | null;
  contact_person?: string | null;
  products?: string[] | null;
  status: 'active' | 'inactive' | string;
  created_at: string;
  updated_at: string;
}

export function mapSupplierRow(linha: LinhaFornecedor): Supplier {
  return {
    id: linha.id,
    name: linha.name,
    cnpj: linha.cnpj,
    email: linha.email,
    phone: linha.phone,
    address: linha.address,
    contactPerson: linha.contactperson || linha.contact_person,
    products: linha.products,
    status: linha.status as Supplier['status'],
    createdAt: linha.created_at,
    updatedAt: linha.updated_at,
  };
}

/** Converte as linhas tirando fornecedores repetidos pelo id (fica o primeiro). */
export function mapSupplierRows(linhas: LinhaFornecedor[]): Supplier[] {
  const vistos = new Set<string>();
  const fornecedores: Supplier[] = [];
  for (const linha of linhas) {
    if (vistos.has(linha.id)) continue;
    vistos.add(linha.id);
    fornecedores.push(mapSupplierRow(linha));
  }
  return fornecedores;
}

export interface LinhaCotacao {
  id: string;
  request_id: string;
  product_id: string;
  product_name: string;
  requested_quantity: number;
  status: string;
  selected_supplier_id?: string | null;
  selected_price?: number | null;
  selected_delivery_time?: string | number | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface LinhaItemCotacao {
  id: string;
  quotation_id: string;
  supplier_id: string;
  supplier_name: string;
  unit_price?: number | null;
  total_price?: number | null;
  delivery_time?: string | number | null;
  notes?: string | null;
  status: string;
  submitted_at?: string | null;
  created_at: string;
}

function mapQuotationItemRow(linha: LinhaItemCotacao): QuotationItem {
  return {
    id: linha.id,
    quotationId: linha.quotation_id,
    supplierId: linha.supplier_id,
    supplierName: linha.supplier_name,
    unitPrice: linha.unit_price,
    totalPrice: linha.total_price,
    deliveryTime: linha.delivery_time as QuotationItem['deliveryTime'],
    notes: linha.notes,
    status: linha.status as QuotationItem['status'],
    submittedAt: linha.submitted_at,
    createdAt: linha.created_at,
  };
}

/** Cotações com os seus itens (quotation_items), na ordem das cotações. */
export function mapQuotationRows(cotacoes: LinhaCotacao[], itens: LinhaItemCotacao[]): Quotation[] {
  return cotacoes.map(q => ({
    id: q.id,
    requestId: q.request_id,
    productId: q.product_id,
    productName: q.product_name,
    requestedQuantity: q.requested_quantity,
    status: q.status as Quotation['status'],
    selectedSupplierId: q.selected_supplier_id,
    selectedPrice: q.selected_price,
    selectedDeliveryTime: q.selected_delivery_time as Quotation['selectedDeliveryTime'],
    createdBy: q.created_by,
    createdAt: q.created_at,
    updatedAt: q.updated_at,
    items: itens.filter(item => item.quotation_id === q.id).map(mapQuotationItemRow),
  }));
}

export interface LinhaAlteracaoProduto {
  id: string;
  product_id: string;
  product_name: string;
  changed_by: string;
  change_reason: string;
  change_date: string;
  change_time: string;
  field_changes: unknown;
  created_at: string;
}

export function mapChangeLogRow(linha: LinhaAlteracaoProduto): ProductChangeLog {
  return {
    id: linha.id,
    productId: linha.product_id,
    productName: linha.product_name,
    changedBy: linha.changed_by,
    changeReason: linha.change_reason,
    changeDate: linha.change_date,
    changeTime: linha.change_time,
    fieldChanges: linha.field_changes as ProductChangeLog['fieldChanges'],
    createdAt: linha.created_at,
  };
}

export interface LinhaLocal {
  id: string;
  nome: string;
  department?: string | null;
  posto_id?: string | null;
  is_principal: boolean;
  rastreavel: boolean;
  controla_consumo: boolean;
  ativo: boolean;
}

export function mapLocationRow(linha: LinhaLocal): StockLocation {
  return {
    id: linha.id,
    nome: linha.nome,
    department: linha.department ?? undefined,
    postoId: linha.posto_id ?? undefined,
    isPrincipal: linha.is_principal,
    rastreavel: linha.rastreavel,
    controlaConsumo: linha.controla_consumo,
    ativo: linha.ativo,
  };
}

/** Campos de EPI presentes em `dados` → colunas de products ('' vira NULL). */
export function colunasEpi(dados: Partial<CamposEpi>): Record<string, unknown> {
  const colunas: Record<string, unknown> = {};
  if (dados.isEpi !== undefined) colunas.is_epi = dados.isEpi;
  if (dados.epiTipo !== undefined) colunas.epi_identificacao_tipo = dados.epiTipo || null;
  if (dados.epiNumero !== undefined) colunas.epi_identificacao_numero = dados.epiNumero || null;
  if (dados.epiValidade !== undefined) colunas.epi_identificacao_validade = dados.epiValidade || null;
  return colunas;
}

const MARCA_DO_BUCKET_DE_ANEXOS = '/request-attachments/';

/** Caminho do arquivo no bucket `request-attachments` a partir da URL pública; null se não for dele. */
export function extrairCaminhoAnexo(url: string): string | null {
  const caminho = url.split(MARCA_DO_BUCKET_DE_ANEXOS)[1];
  return caminho ? decodeURIComponent(caminho) : null;
}
