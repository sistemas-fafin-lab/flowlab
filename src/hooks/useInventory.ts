// Estoque, solicitações, fornecedores e cotações pelo react-query (ADR 0002, issue 15).
// Cada conjunto é uma query própria, ligada só quando a tela o pede em `include`, e
// compartilhada por todas as telas montadas ao mesmo tempo. As gravações invalidam as
// chaves que afetam (inclusive de outros módulos); as regras puras ficam em src/modules/estoque.

import { useCallback, type SetStateAction } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import type {
  Product,
  StockMovement,
  Request,
  DashboardData,
  FinancialMetrics,
  Supplier,
  Quotation,
  QuotationItem,
  ProductChangeLog,
  StockLocation,
  ProductStock,
} from '../types';
import type { CamposEpi } from '../utils/epi';
import { chavesInventario } from '../modules/estoque/chaves';
import {
  colunasEpi,
  extrairCaminhoAnexo,
  mapChangeLogRow,
  mapLocationRow,
  mapMovementRow,
  mapProductRow,
  mapQuotationRows,
  mapRequestRow,
  mapSupplierRow,
  mapSupplierRows,
} from '../modules/estoque/domain/mapeadores';
import { calcularDadosDashboard, calcularMetricasFinanceiras } from '../modules/estoque/domain/metricas';
import { locaisCentrais, quantidadeReposicaoSugerida } from '../modules/estoque/domain/reposicao';
import { chavesCategoriasDeProduto } from '../modules/produtos/hooks/useCategoriasDeProduto';
import { chavesContadoresDaHome } from '../modules/home/hooks/useContadoresDaHome';
import { chavesPrevisaoDeEntrega } from '../modules/solicitacoes/hooks/usePrevisaoDeEntrega';

type CampoEpi = keyof CamposEpi;

export type InventoryDataset =
  | 'products' | 'movements' | 'requests' | 'suppliers' | 'quotations' | 'changeLogs' | 'locations';

const ALL_DATASETS: InventoryDataset[] = [
  'products', 'movements', 'requests', 'suppliers', 'quotations', 'changeLogs', 'locations',
];

const CHAVE_DO_CONJUNTO: Record<InventoryDataset, QueryKey> = {
  products: chavesInventario.produtos,
  movements: chavesInventario.movimentacoes,
  requests: chavesInventario.solicitacoes,
  suppliers: chavesInventario.fornecedores,
  quotations: chavesInventario.cotacoes,
  changeLogs: chavesInventario.alteracoes,
  locations: chavesInventario.locais,
};

// Listas vazias estáveis: telas põem estes arrays em useEffect/useMemo, e um `[]` novo a
// cada render (ex.: `data ?? []`) faria o efeito rodar sem parar.
const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_MOVEMENTS: StockMovement[] = [];
const EMPTY_REQUESTS: Request[] = [];
const EMPTY_SUPPLIERS: Supplier[] = [];
const EMPTY_QUOTATIONS: Quotation[] = [];
const EMPTY_CHANGE_LOGS: ProductChangeLog[] = [];
const EMPTY_LOCATIONS: StockLocation[] = [];

// Colunas da lista de solicitações. `receiver_signature` (PNG em base64) fica de
// fora: é a coluna mais pesada e só é lida ao abrir "Ver assinatura".
const REQUEST_LIST_COLUMNS = `id, type, items, reason, requested_by, requested_by_user_id,
  request_date, status, priority, approved_by, approval_date, notes, department, supplier_id,
  supplier_name, received_by, attachment_url, attachment_name, attachments,
  approver_id, decided_without_approver, rejection_comment,
  approver:user_profiles!requests_approver_id_fkey (name)` as const;

const BUCKET_DE_ANEXOS = 'request-attachments';

// ─── Leituras ────────────────────────────────────────────────────────────────

async function lerProdutos(): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(mapProductRow);
}

// Sem paginação: o PostgREST corta em 1.000 linhas (comportamento mantido do legado).
async function lerMovimentacoes(): Promise<StockMovement[]> {
  const { data, error } = await supabase
    .from('stock_movements')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(mapMovementRow);
}

async function lerSolicitacoes(): Promise<Request[]> {
  const [{ data, error }, { data: signed, error: signedError }] = await Promise.all([
    supabase
      .from('requests')
      .select(REQUEST_LIST_COLUMNS)
      .order('created_at', { ascending: false }),
    supabase
      .from('requests')
      .select('id')
      .not('receiver_signature', 'is', null)
      .order('created_at', { ascending: false }),
  ]);
  if (error) throw error;
  if (signedError) throw signedError;

  const idsComAssinatura = new Set((signed ?? []).map(r => r.id));
  return data.map(linha => mapRequestRow(linha, idsComAssinatura));
}

async function lerFornecedores(): Promise<Supplier[]> {
  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw error;
  return mapSupplierRows(data);
}

async function lerCotacoes(): Promise<Quotation[]> {
  const [{ data: cotacoes, error: cotacoesError }, { data: itens, error: itensError }] = await Promise.all([
    supabase.from('quotations').select('*').order('created_at', { ascending: false }),
    supabase.from('quotation_items').select('*').order('created_at', { ascending: false }),
  ]);
  if (cotacoesError) throw cotacoesError;
  if (itensError) throw itensError;
  return mapQuotationRows(cotacoes, itens);
}

async function lerAlteracoes(): Promise<ProductChangeLog[]> {
  const { data, error } = await supabase
    .from('product_change_logs')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(mapChangeLogRow);
}

async function lerLocais(): Promise<StockLocation[]> {
  const { data, error } = await supabase
    .from('stock_locations')
    .select('*')
    .eq('ativo', true)
    .order('is_principal', { ascending: false })
    .order('nome', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapLocationRow);
}

// Envia os arquivos ao bucket de anexos; arquivo que falha é pulado (bucket ausente aborta).
async function enviarAnexos(arquivos: File[]): Promise<{ url: string; name: string }[]> {
  const enviados: { url: string; name: string }[] = [];
  for (const arquivo of arquivos) {
    const fileExt = arquivo.name.split('.').pop();
    const filePath = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET_DE_ANEXOS)
      .upload(filePath, arquivo, { cacheControl: '3600', upsert: false });

    if (uploadError) {
      console.error('Erro ao fazer upload do anexo:', uploadError);
      if (uploadError.message.includes('Bucket not found') || uploadError.message.includes('bucket')) {
        throw new Error('O bucket de storage não está configurado. Por favor, contate o administrador do sistema.');
      }
      continue;
    }

    const { data: { publicUrl } } = supabase.storage.from(BUCKET_DE_ANEXOS).getPublicUrl(filePath);
    enviados.push({ url: publicUrl, name: arquivo.name });
  }
  return enviados;
}

function mensagemDoErro(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'An error occurred';
}

const hoje = () => new Date().toISOString().split('T')[0];

interface UseInventoryOptions {
  /**
   * Conjuntos que a tela realmente usa. Só eles são buscados (e rebuscados após
   * mutações); os demais só têm a chave invalidada, para a próxima tela que os use
   * buscar dados novos. Padrão: todos.
   */
  include?: InventoryDataset[];
}

export const useInventory = ({ include = ALL_DATASETS }: UseInventoryOptions = {}) => {
  const queryClient = useQueryClient();
  const usa = (dataset: InventoryDataset) => include.includes(dataset);

  const productsQuery = useQuery({ queryKey: chavesInventario.produtos, queryFn: lerProdutos, enabled: usa('products') });
  const movementsQuery = useQuery({ queryKey: chavesInventario.movimentacoes, queryFn: lerMovimentacoes, enabled: usa('movements') });
  const requestsQuery = useQuery({ queryKey: chavesInventario.solicitacoes, queryFn: lerSolicitacoes, enabled: usa('requests') });
  const suppliersQuery = useQuery({ queryKey: chavesInventario.fornecedores, queryFn: lerFornecedores, enabled: usa('suppliers') });
  const quotationsQuery = useQuery({ queryKey: chavesInventario.cotacoes, queryFn: lerCotacoes, enabled: usa('quotations') });
  const changeLogsQuery = useQuery({ queryKey: chavesInventario.alteracoes, queryFn: lerAlteracoes, enabled: usa('changeLogs') });
  const locationsQuery = useQuery({ queryKey: chavesInventario.locais, queryFn: lerLocais, enabled: usa('locations') });

  const products = productsQuery.data ?? EMPTY_PRODUCTS;
  const movements = movementsQuery.data ?? EMPTY_MOVEMENTS;
  const requests = requestsQuery.data ?? EMPTY_REQUESTS;
  const suppliers = suppliersQuery.data ?? EMPTY_SUPPLIERS;
  const quotations = quotationsQuery.data ?? EMPTY_QUOTATIONS;
  const changeLogs = changeLogsQuery.data ?? EMPTY_CHANGE_LOGS;
  const locations = locationsQuery.data ?? EMPTY_LOCATIONS;

  const consultas: [InventoryDataset, { isPending: boolean; error: unknown }][] = [
    ['products', productsQuery],
    ['movements', movementsQuery],
    ['requests', requestsQuery],
    ['suppliers', suppliersQuery],
    ['quotations', quotationsQuery],
    ['changeLogs', changeLogsQuery],
    ['locations', locationsQuery],
  ];
  const ativas = consultas.filter(([dataset]) => usa(dataset)).map(([, consulta]) => consulta);
  // Só a primeira carga bloqueia a tela: rebusca (foco, pós-gravação) não volta ao Skeleton.
  const loading = ativas.some(consulta => consulta.isPending);
  const primeiroErro = ativas.find(consulta => consulta.error)?.error;
  const error = primeiroErro ? mensagemDoErro(primeiroErro) : null;

  // Leitura do cache na hora da gravação (não da renderização), para não usar lista velha.
  const doCache = <T,>(chave: QueryKey, vazio: T): T => queryClient.getQueryData<T>(chave) ?? vazio;

  // Invalida as chaves e espera a rebusca das que estão em tela.
  const invalidar = (...chaves: QueryKey[]) =>
    Promise.all(chaves.map(queryKey => queryClient.invalidateQueries({ queryKey }))).then(() => undefined);

  const invalidarProdutos = () =>
    invalidar(chavesInventario.produtos, chavesCategoriasDeProduto.lista, chavesContadoresDaHome.todos);
  const invalidarMovimentacoes = () =>
    invalidar(chavesInventario.movimentacoes, chavesInventario.produtos, chavesContadoresDaHome.todos);
  const invalidarSolicitacoes = () =>
    invalidar(chavesInventario.solicitacoes, chavesContadoresDaHome.todos, chavesPrevisaoDeEntrega.todas);
  const invalidarFornecedores = () => invalidar(chavesInventario.fornecedores);
  const invalidarCotacoes = () => invalidar(chavesInventario.cotacoes, chavesPrevisaoDeEntrega.todas);
  const invalidarAlteracoes = () => invalidar(chavesInventario.alteracoes);

  // Busca de novo, na hora, o que está em tela (lança o erro, como a busca antiga).
  const rebuscar = useCallback(
    (chave: QueryKey) => queryClient.refetchQueries({ queryKey: chave, exact: true }, { throwOnError: true }),
    [queryClient],
  );
  const fetchProducts = useCallback(() => rebuscar(chavesInventario.produtos), [rebuscar]);
  const fetchLocations = useCallback(() => rebuscar(chavesInventario.locais), [rebuscar]);
  const refreshData = async () => {
    try {
      await Promise.all(include.map(dataset => rebuscar(CHAVE_DO_CONJUNTO[dataset])));
    } catch (err) {
      console.error('Erro ao recarregar o estoque:', err);
    }
  };

  // Mantido para quem ajusta a lista na hora (ProductList, ao excluir).
  const setProducts = useCallback((acao: SetStateAction<Product[]>) => {
    queryClient.setQueryData<Product[]>(chavesInventario.produtos, anterior =>
      typeof acao === 'function' ? acao(anterior ?? EMPTY_PRODUCTS) : acao,
    );
  }, [queryClient]);

  const getFinancialMetrics = (): FinancialMetrics =>
    calcularMetricasFinanceiras(products, movements, new Date());

  const getDashboardData = (): DashboardData =>
    calcularDadosDashboard(products, movements, new Date());

  // ─── Produtos ──────────────────────────────────────────────────────────────

  const addProductChangeLog = async (changeLog: Omit<ProductChangeLog, 'id' | 'createdAt'>) => {
    try {
      const { error } = await supabase
        .from('product_change_logs')
        .insert({
          product_id: changeLog.productId,
          product_name: changeLog.productName,
          changed_by: changeLog.changedBy,
          change_reason: changeLog.changeReason,
          field_changes: changeLog.fieldChanges,
          change_date: changeLog.changeDate,
          change_time: changeLog.changeTime,
        });

      if (error) throw error;

      await invalidarAlteracoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add change log');
    }
  };

  const deleteProduct = async (id: string) => {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Erro ao excluir produto:', error);
      throw error;
    }

    await invalidarProdutos();
  };

  // §6.1: quantity nasce derivada (0). O recebimento inicial é feito via receiveStock
  // pelo chamador, para manter a trilha de auditoria.
  // Retorna o id do produto criado.
  // Os campos de EPI só vão quando informados: sem "Gerir EPI" o chamador os retira
  // (respeitarPermissaoEpi) e o banco usa o padrão (não é EPI, sem identificação).
  const addProduct = async (product: Omit<Product, 'id' | CampoEpi> & Partial<CamposEpi>): Promise<string | undefined> => {
    try {
      const { data, error } = await supabase
        .from('products')
        .insert({
          ...colunasEpi(product),
          name: product.name,
          code: product.code,
          category: product.category,
          quantity: 0,
          unit: product.unit,
          supplier: product.supplier,
          batch: product.batch,
          entry_date: product.entryDate,
          expiration_date: product.expirationDate,
          location: product.location,
          min_stock: product.minStock,
          unit_price: product.unitPrice,
          invoicenumber: product.invoiceNumber,
          iswithholding: product.isWithholding,
        })
        .select()
        .single();

      if (error) throw error;

      await invalidarProdutos();
      return data?.id as string | undefined;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add product');
    }
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    try {
      const updateData: Record<string, unknown> = {};

      if (updates.name !== undefined) updateData.name = updates.name;
      if (updates.code !== undefined) updateData.code = updates.code;
      if (updates.category !== undefined) updateData.category = updates.category;
      if (updates.quantity !== undefined) updateData.quantity = updates.quantity;
      if (updates.unit !== undefined) updateData.unit = updates.unit;
      if (updates.supplier !== undefined) updateData.supplier = updates.supplier;
      if (updates.supplierName !== undefined) updateData.supplier_name = updates.supplierName;
      if (updates.batch !== undefined) updateData.batch = updates.batch;
      if (updates.entryDate !== undefined) updateData.entry_date = updates.entryDate;
      if (updates.expirationDate !== undefined) updateData.expiration_date = updates.expirationDate;
      if (updates.location !== undefined) updateData.location = updates.location;
      if (updates.minStock !== undefined) updateData.min_stock = updates.minStock;
      if (updates.unitPrice !== undefined) updateData.unit_price = updates.unitPrice;
      if (updates.invoiceNumber !== undefined) updateData.invoicenumber = updates.invoiceNumber;
      if (updates.isWithholding !== undefined) updateData.iswithholding = updates.isWithholding;
      Object.assign(updateData, colunasEpi(updates));

      const { error } = await supabase
        .from('products')
        .update(updateData)
        .eq('id', id);

      if (error) throw error;

      await invalidarProdutos();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to update product');
    }
  };

  // ─── Movimentações e estoque por local (Fase 5) ────────────────────────────

  const addMovement = async (movement: Omit<StockMovement, 'id'>) => {
    try {
      const { error } = await supabase
        .from('stock_movements')
        .insert({
          product_id: movement.productId,
          product_name: movement.productName,
          type: movement.type,
          reason: movement.reason,
          quantity: movement.quantity,
          date: movement.date,
          request_id: movement.requestId,
          authorized_by: movement.authorizedBy,
          notes: movement.notes,
          from_location_id: movement.fromLocationId ?? null,
          to_location_id: movement.toLocationId ?? null,
          unit_price: movement.unitPrice,
        });

      if (error) throw error;

      await invalidarMovimentacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add movement');
    }
  };

  // Saldo por local de um produto (só locais rastreáveis têm linha). Sob demanda.
  const fetchProductStock = useCallback(async (productId: string): Promise<ProductStock[]> => {
    const { data, error } = await supabase
      .from('product_stock')
      .select('*')
      .eq('product_id', productId);

    if (error) throw error;

    return (data || []).map(r => ({
      productId: r.product_id,
      locationId: r.location_id,
      quantity: r.quantity,
      updatedAt: r.updated_at ?? undefined,
    }));
  }, []);

  // Saldo agregado de um conjunto de locais, por produto (ex: Estoque + Depósito).
  // Pagina em blocos de 1000 porque o PostgREST corta a resposta nesse limite.
  const fetchStockByLocations = useCallback(async (
    locationIds: string[],
  ): Promise<Record<string, number>> => {
    const totals: Record<string, number> = {};
    if (locationIds.length === 0) return totals;

    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('product_stock')
        .select('product_id, quantity')
        .in('location_id', locationIds)
        .range(from, from + PAGE - 1);

      if (error) throw error;

      for (const r of data || []) {
        totals[r.product_id] = (totals[r.product_id] ?? 0) + (r.quantity ?? 0);
      }
      if (!data || data.length < PAGE) break;
    }

    return totals;
  }, []);

  // Estoque de um local (o que o setor recebeu e ainda não usou), com dados do produto.
  // Inclui `minStock` por local (product_stock.min_stock). Mostra também insumo zerado que
  // tenha mínimo definido (quantity 0 + min > 0) — é o pior caso de "abaixo do mínimo".
  const fetchLocationStock = useCallback(async (
    locationId: string,
  ): Promise<{ productId: string; productName: string; unit: string; code: string; quantity: number; minStock: number }[]> => {
    const { data, error } = await supabase
      .from('product_stock')
      .select('product_id, quantity, min_stock, products(name, unit, code)')
      .eq('location_id', locationId)
      .or('quantity.gt.0,min_stock.gt.0');

    if (error) throw error;

    type LinhaEstoqueDoLocal = {
      product_id: string;
      quantity: number;
      min_stock: number | null;
      products: { name: string; unit: string; code: string } | null;
    };
    return ((data || []) as unknown as LinhaEstoqueDoLocal[]).map(r => ({
      productId: r.product_id,
      productName: r.products?.name ?? '',
      unit: r.products?.unit ?? '',
      code: r.products?.code ?? '',
      quantity: r.quantity,
      minStock: r.min_stock ?? 0,
    }));
  }, []);

  // Define o mínimo por local de um insumo (product_stock.min_stock). A linha já existe
  // (o insumo está no local); RLS de UPDATE já libera authenticated.
  const updateLocationMinStock = useCallback(async (
    productId: string,
    locationId: string,
    minStock: number,
  ): Promise<void> => {
    const { error } = await supabase
      .from('product_stock')
      .update({ min_stock: minStock, updated_at: new Date().toISOString() })
      .match({ product_id: productId, location_id: locationId });
    if (error) throw error;
  }, []);

  // Recebimento (entrada): stock_movements type 'in' → o trigger credita o destino.
  const receiveStock = async (
    productId: string,
    locationId: string,
    quantity: number,
    opts?: { reason?: StockMovement['reason']; notes?: string; authorizedBy?: string; date?: string; productName?: string; unitPrice?: number },
  ) => {
    const product = doCache(chavesInventario.produtos, EMPTY_PRODUCTS).find(p => p.id === productId);
    // Overrides via opts p/ produto recém-criado (pode ainda não estar no cache)
    const productName = opts?.productName ?? product?.name ?? '';
    const unitPrice = opts?.unitPrice ?? product?.unitPrice ?? 0;
    await addMovement({
      productId,
      productName,
      type: 'in',
      reason: opts?.reason ?? 'purchase',
      quantity,
      date: opts?.date ?? hoje(),
      toLocationId: locationId,
      authorizedBy: opts?.authorizedBy,
      notes: opts?.notes,
      unitPrice,
      totalValue: quantity * unitPrice,
    });
  };

  // Transferência entre locais: stock_movements type 'transfer'. O trigger debita a
  // origem e credita o destino (se rastreável; se não, só debita — §4.1).
  const transferStock = async (
    productId: string,
    fromLocationId: string,
    toLocationId: string,
    quantity: number,
    opts?: { notes?: string; authorizedBy?: string; requestId?: string; date?: string },
  ) => {
    const product = doCache(chavesInventario.produtos, EMPTY_PRODUCTS).find(p => p.id === productId);
    await addMovement({
      productId,
      productName: product?.name ?? '',
      type: 'transfer',
      reason: 'internal-transfer',
      quantity,
      date: opts?.date ?? hoje(),
      fromLocationId,
      toLocationId,
      requestId: opts?.requestId,
      authorizedBy: opts?.authorizedBy,
      notes: opts?.notes,
      unitPrice: product?.unitPrice ?? 0,
      totalValue: quantity * (product?.unitPrice ?? 0),
    });
  };

  // ─── Solicitações ──────────────────────────────────────────────────────────

  const addRequest = async (request: Omit<Request, 'id'>, attachments?: File[] | null) => {
    try {
      const attachmentsData = attachments && attachments.length > 0 ? await enviarAnexos(attachments) : [];

      // Quem criou a SC vira o gestor do pedido sugerido na cotação.
      const { data: { session } } = await supabase.auth.getSession();

      const { data, error } = await supabase
        .from('requests')
        .insert({
          type: request.type,
          items: request.items,
          reason: request.reason,
          priority: request.priority,
          requested_by: request.requestedBy,
          requested_by_user_id: session?.user.id ?? null,
          request_date: request.requestDate,
          department: request.department,
          supplier_id: request.supplierId,
          supplier_name: request.supplierName,
          attachments: attachmentsData,
        })
        .select()
        .single();

      if (error) throw error;

      await invalidarSolicitacoes();
      return data;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add request');
    }
  };

  const addAttachmentToRequest = async (requestId: string, files: File[]) => {
    try {
      if (!files.length) return;

      const uploadedData = await enviarAnexos(files);

      if (!uploadedData.length) {
        throw new Error('Não foi possível enviar o(s) anexo(s). Tente novamente.');
      }

      const { data: currentRequest, error: fetchError } = await supabase
        .from('requests')
        .select('attachments')
        .eq('id', requestId)
        .single();

      if (fetchError) throw fetchError;

      const existingAttachments = (currentRequest?.attachments as { url: string; name: string }[] | null) ?? [];

      const { error: updateError } = await supabase
        .from('requests')
        .update({ attachments: [...existingAttachments, ...uploadedData] })
        .eq('id', requestId);

      if (updateError) throw updateError;

      await invalidarSolicitacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add attachment to request');
    }
  };

  const removeAttachmentFromRequest = async (requestId: string, attachmentUrl: string) => {
    try {
      const { data: currentRequest, error: fetchError } = await supabase
        .from('requests')
        .select('attachments')
        .eq('id', requestId)
        .single();

      if (fetchError) throw fetchError;

      const existingAttachments = (currentRequest?.attachments as { url: string; name: string }[] | null) ?? [];
      const remainingAttachments = existingAttachments.filter(att => att.url !== attachmentUrl);

      const { error: updateError } = await supabase
        .from('requests')
        .update({ attachments: remainingAttachments })
        .eq('id', requestId);

      if (updateError) throw updateError;

      // Best-effort: remove the file from storage too. Does not block the
      // DB update above (which is what the UI reflects) if this fails.
      const filePath = extrairCaminhoAnexo(attachmentUrl);
      if (filePath) {
        await supabase.storage.from(BUCKET_DE_ANEXOS).remove([filePath]);
      }

      await invalidarSolicitacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to remove attachment from request');
    }
  };

  const updateRequestStatus = async (id: string, status: Request['status'], approvedBy?: string) => {
    try {
      const updateData: Record<string, unknown> = { status };

      if (status === 'approved' && approvedBy) {
        updateData.approved_by = approvedBy;
        updateData.approval_date = hoje();
      }

      const { error } = await supabase
        .from('requests')
        .update(updateData)
        .eq('id', id);

      if (error) throw error;

      await invalidarSolicitacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to update request status');
    }
  };

  // Decisão da SC pelo aprovador (ou por quem tem canApproveRequests, se ela não
  // tem aprovador). A RPC autoriza e grava; devolve se foi no lugar do aprovador.
  const decideRequest = async (id: string, decision: 'approved' | 'rejected', comment?: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc('requests_decidir_sc', {
      p_request_id: id,
      p_decisao: decision,
      p_comentario: comment ?? null,
    });
    if (error) throw new Error(error.message);
    await invalidarSolicitacoes();
    return data === true;
  };

  // ─── Fornecedores ──────────────────────────────────────────────────────────

  const addSupplier = async (supplier: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>): Promise<Supplier> => {
    try {
      const { data, error } = await supabase
        .from('suppliers')
        .insert({
          name: supplier.name,
          cnpj: supplier.cnpj,
          email: supplier.email,
          phone: supplier.phone,
          address: supplier.address,
          contact_person: supplier.contactPerson,
          products: supplier.products,
          status: supplier.status,
        })
        .select()
        .single();

      if (error) throw error;

      await invalidarFornecedores();
      return mapSupplierRow(data);
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to add supplier');
    }
  };

  const updateSupplier = async (id: string, updates: Partial<Supplier>) => {
    try {
      const updateData: Record<string, unknown> = {};

      if (updates.name !== undefined) updateData.name = updates.name;
      if (updates.cnpj !== undefined) updateData.cnpj = updates.cnpj;
      if (updates.email !== undefined) updateData.email = updates.email;
      if (updates.phone !== undefined) updateData.phone = updates.phone;
      if (updates.address !== undefined) updateData.address = updates.address;
      if (updates.contactPerson !== undefined) updateData.contact_person = updates.contactPerson;
      if (updates.products !== undefined) updateData.products = updates.products;
      if (updates.status !== undefined) updateData.status = updates.status;

      const { error } = await supabase
        .from('suppliers')
        .update(updateData)
        .eq('id', id);

      if (error) throw error;

      await invalidarFornecedores();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to update supplier');
    }
  };

  const deleteSupplier = async (id: string) => {
    try {
      const { error } = await supabase
        .from('suppliers')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Erro ao excluir fornecedor:', error);
        throw error;
      }

      await invalidarFornecedores();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to delete supplier');
    }
  };

  // ─── Cotações ──────────────────────────────────────────────────────────────
  // Modelo: 1 quotation = 1 ou mais produtos sendo cotados
  // quotation_items = produtos/itens a serem cotados
  // quotation_proposals = respostas dos fornecedores (criadas quando respondem)

  const createQuotation = async (quotationData: {
    requestId: string;
    productId: string;
    productName: string;
    requestedQuantity: number;
  }) => {
    try {
      // Verificar se já existe cotação ativa para este request + produto
      // (canceladas/rejeitadas não bloqueiam uma nova cotação)
      // Item sem produto do catálogo (productId vazio) é identificado pelo nome:
      // `.eq('product_id', null)` nunca casa e deixava a duplicata passar.
      let consultaExistente = supabase
        .from('quotations')
        .select('id')
        .eq('request_id', quotationData.requestId)
        .not('status', 'in', '(cancelled,rejected)');
      consultaExistente = quotationData.productId
        ? consultaExistente.eq('product_id', quotationData.productId)
        : consultaExistente.is('product_id', null).eq('product_name', quotationData.productName);
      const { data: existingQuotation } = await consultaExistente.limit(1).maybeSingle();

      if (existingQuotation) {
        console.log('Cotação já existe para este produto:', existingQuotation.id);
        return existingQuotation;
      }

      const { data: quotation, error: quotationError } = await supabase
        .from('quotations')
        .insert({
          request_id: quotationData.requestId,
          product_id: quotationData.productId || null,
          product_name: quotationData.productName,
          requested_quantity: quotationData.requestedQuantity,
          status: 'open',
          created_by: 'Sistema',
        })
        .select()
        .single();

      if (quotationError) {
        // Clique duplo: a outra chamada inseriu entre a consulta e o insert; o índice
        // único barrou esta. A cotação que já existe é a que vale.
        if (quotationError.code === '23505') {
          const { data: jaCriada } = await consultaExistente.limit(1).maybeSingle();
          if (jaCriada) return jaCriada;
        }
        throw quotationError;
      }

      // Criar ONE quotation_item para o produto sendo cotado
      // Isso é necessário para o workflow avançar (requer hasItems)
      const { error: itemError } = await supabase
        .from('quotation_items')
        .insert({
          quotation_id: quotation.id,
          product_id: quotationData.productId || null,
          product_name: quotationData.productName,
          quantity: quotationData.requestedQuantity,
          unit: 'un',
          status: 'pending',
        });

      if (itemError) {
        console.error('Erro ao criar quotation_item:', itemError);
        // Não falhar a criação da cotação, apenas logar
      }

      // Convidar TODOS os fornecedores ativos para a cotação
      // Isso é necessário para o workflow avançar (requer hasSuppliers)
      const activeSuppliers = doCache(chavesInventario.fornecedores, EMPTY_SUPPLIERS).filter(s => s.status === 'active');
      if (activeSuppliers.length > 0) {
        const invitations = activeSuppliers.map(supplier => ({
          quotation_id: quotation.id,
          supplier_id: supplier.id,
          supplier_name: supplier.name,
          supplier_email: supplier.email,
          supplier_phone: supplier.phone || null,
          status: 'invited',
        }));

        const { error: suppliersError } = await supabase
          .from('quotation_invited_suppliers')
          .insert(invitations);

        if (suppliersError) {
          console.error('Erro ao convidar fornecedores:', suppliersError);
          // Não falhar a criação da cotação, apenas logar
        } else {
          console.log(`${activeSuppliers.length} fornecedores convidados para cotação ${quotation.id}`);
        }
      }

      console.log(`Cotação ${quotation.id} criada com 1 item para produto: ${quotationData.productName}`);

      await invalidarCotacoes();
      return quotation;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to create quotation');
    }
  };

  const updateQuotationItem = async (itemId: string, updates: Partial<QuotationItem>) => {
    try {
      const updateData: Record<string, unknown> = {};

      if (updates.unitPrice !== undefined) {
        updateData.unit_price = updates.unitPrice;
        // Calculate total price if quantity is available
        const cotacoes = doCache(chavesInventario.cotacoes, EMPTY_QUOTATIONS);
        const quotationItem = cotacoes
          .flatMap(q => q.items)
          .find(item => item.id === itemId);
        if (quotationItem) {
          const quotation = cotacoes.find(q => q.id === quotationItem.quotationId);
          if (quotation) {
            updateData.total_price = updates.unitPrice * quotation.requestedQuantity;
          }
        }
      }
      if (updates.deliveryTime !== undefined) updateData.delivery_time = updates.deliveryTime;
      if (updates.notes !== undefined) updateData.notes = updates.notes;
      if (updates.status !== undefined) {
        updateData.status = updates.status;
        if (updates.status === 'submitted') {
          updateData.submitted_at = new Date().toISOString();
        }
      }

      const { error } = await supabase
        .from('quotation_items')
        .update(updateData)
        .eq('id', itemId);

      if (error) throw error;

      await invalidarCotacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to update quotation item');
    }
  };

  const selectQuotationWinner = async (quotationId: string, selectedItemId: string) => {
    try {
      const quotation = doCache(chavesInventario.cotacoes, EMPTY_QUOTATIONS).find(q => q.id === quotationId);
      const selectedItem = quotation?.items.find(item => item.id === selectedItemId);

      if (!quotation || !selectedItem) {
        throw new Error('Quotation or item not found');
      }

      // Update quotation with selected supplier
      const { error: quotationError } = await supabase
        .from('quotations')
        .update({
          status: 'completed',
          selected_supplier_id: selectedItem.supplierId,
          selected_price: selectedItem.unitPrice,
          selected_delivery_time: selectedItem.deliveryTime,
        })
        .eq('id', quotationId);

      if (quotationError) throw quotationError;

      // Update all items status
      const { error: itemsError } = await supabase
        .from('quotation_items')
        .update({ status: 'rejected' })
        .eq('quotation_id', quotationId);

      if (itemsError) throw itemsError;

      // Update selected item status
      const { error: selectedError } = await supabase
        .from('quotation_items')
        .update({ status: 'selected' })
        .eq('id', selectedItemId);

      if (selectedError) throw selectedError;

      await invalidarCotacoes();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to select quotation winner');
    }
  };

  // ─── Monitor de Validade ───────────────────────────────────────────────────

  // Dar baixa em produto (zerar estoque). Legado: a saída vai sem local de origem e a
  // quantidade do produto é zerada à parte.
  const writeOffProduct = async (productId: string, reason: string, authorizedBy: string) => {
    try {
      const product = doCache(chavesInventario.produtos, EMPTY_PRODUCTS).find(p => p.id === productId);
      if (!product) throw new Error('Produto não encontrado');

      // Registrar movimentação de saída
      await addMovement({
        productId: product.id,
        productName: product.name,
        type: 'out',
        reason: 'other',
        quantity: product.quantity,
        date: hoje(),
        authorizedBy,
        notes: `Baixa por ${reason}`,
        unitPrice: product.unitPrice,
        totalValue: product.quantity * product.unitPrice,
      });

      // Atualizar produto para quantidade zero
      await updateProduct(productId, { quantity: 0 });
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to write off product');
    }
  };

  // Solicitar reposição automaticamente
  const requestReplenishment = async (productId: string, requestedBy: string) => {
    try {
      const product = doCache(chavesInventario.produtos, EMPTY_PRODUCTS).find(p => p.id === productId);
      if (!product) throw new Error('Produto não encontrado');

      const suggestedQuantity = quantidadeReposicaoSugerida(product.minStock);

      // Estoque atual só do almoxarifado central (Estoque/Depósito), não o total
      // do produto somando todos os departamentos.
      const centralStock = await fetchStockByLocations(
        locaisCentrais(doCache(chavesInventario.locais, EMPTY_LOCATIONS)),
      );
      const currentStock = centralStock[product.id] ?? 0;

      await addRequest({
        items: [{
          id: Date.now().toString(),
          productId: product.id,
          productName: product.name,
          quantity: suggestedQuantity,
          category: product.category,
        }],
        reason: `Solicitação automática de reposição - Produto próximo ao vencimento. Estoque atual: ${currentStock} ${product.unit}`,
        priority: 'priority',
        requestedBy,
        requestDate: hoje(),
        type: 'SC',
        status: 'pending',
      });
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to request replenishment');
    }
  };

  return {
    products,
    movements,
    requests,
    suppliers,
    quotations,
    changeLogs,
    locations,
    loading,
    error,
    fetchLocations,
    fetchProductStock,
    fetchStockByLocations,
    fetchLocationStock,
    updateLocationMinStock,
    receiveStock,
    transferStock,
    getDashboardData,
    getFinancialMetrics,
    addProduct,
    updateProduct,
    addMovement,
    addRequest,
    addAttachmentToRequest,
    removeAttachmentFromRequest,
    updateRequestStatus,
    decideRequest,
    addSupplier,
    updateSupplier,
    createQuotation,
    updateQuotationItem,
    selectQuotationWinner,
    writeOffProduct,
    requestReplenishment,
    addProductChangeLog,
    refreshData,
    deleteSupplier,
    deleteProduct,
    setProducts,
    fetchProducts,
  };
};
