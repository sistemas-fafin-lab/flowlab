// Regra pura da importação de produtos por planilha (Excel/CSV): normaliza cabeçalhos,
// valida campos obrigatórios, converte datas seriais do Excel e números pt-BR, pula
// códigos já cadastrados e separa a quantidade inicial para dar entrada via product_stock.

import { lerMoeda } from '../../../components/CostControl/domain/moeda';

export interface ProdutoParaInserir {
  name: string;
  code: string;
  category: string;
  quantity: 0;
  unit: string | null;
  supplier: string | null;
  batch: string | null;
  entry_date: string | null;
  expiration_date: string | null;
  location: string | null;
  min_stock: number;
  unit_price: number;
  invoicenumber: string | null;
  iswithholding: boolean;
  supplier_name: string | null;
}

export interface ItemImportacaoProduto {
  registro: ProdutoParaInserir;
  quantidadeInicial: number;
}

export type ResultadoPreparacaoImportacao =
  | { ok: false; motivo: 'campos_obrigatorios' }
  | { ok: true; itens: ItemImportacaoProduto[] };

// Célula numérica da planilha: o .xlsx já entrega número; o .csv entrega texto
// pt-BR ("12,50", "1.234"), que Number() leria errado.
function numeroDaPlanilha(v: unknown): number {
  return typeof v === 'number' ? v : lerMoeda(String(v));
}

/** Converte número serial de data do Excel para ISO (`YYYY-MM-DD`). */
export function dataSerialExcelParaIso(serial: number): string {
  const utcDays = Math.floor(serial - 25569);
  const date = new Date(utcDays * 86400 * 1000);
  return date.toISOString().split('T')[0];
}

/** Normaliza cabeçalhos (sem espaços, minúsculos) e converte vazio/undefined/NaN em `null`. */
export function normalizarLinhaDaPlanilha(linha: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const key in linha) {
    const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '');
    const value = linha[key];
    normalized[cleanKey] =
      value === '' || value === undefined || Number.isNaN(value) ? null : value;
  }
  return normalized;
}

/** Confere se uma linha normalizada traz os campos obrigatórios (`name`, `code`, `category`, `quantity`). */
export function linhaTemCamposObrigatorios(linha: Record<string, unknown>): boolean {
  return Boolean(linha.name && linha.code && linha.category && linha.quantity != null);
}

/**
 * Monta os registros prontos para inserção em `products` (sempre com `quantity: 0`,
 * guardando a `quantidadeInicial` à parte para a movimentação inicial no estoque principal).
 * Pula códigos que já existem no cadastro.
 */
export function prepararImportacaoDeProdutos(
  linhasBrutas: readonly Record<string, unknown>[],
  codigosExistentes: readonly string[],
): ResultadoPreparacaoImportacao {
  const normalizadas = linhasBrutas.map(normalizarLinhaDaPlanilha);

  if (normalizadas.some(item => !linhaTemCamposObrigatorios(item))) {
    return { ok: false, motivo: 'campos_obrigatorios' };
  }

  const existentes = new Set(codigosExistentes);

  const itens: ItemImportacaoProduto[] = normalizadas
    .filter(item => !existentes.has(String(item.code)))
    .map(item => ({
      quantidadeInicial: numeroDaPlanilha(item.quantity),
      registro: {
        name: String(item.name),
        code: String(item.code),
        category: String(item.category),
        quantity: 0,
        unit: (item.unit as string) || null,
        supplier: (item.supplier as string) || null,
        batch: (item.batch as string) || null,
        entry_date:
          typeof item.entry_date === 'number'
            ? dataSerialExcelParaIso(item.entry_date)
            : (item.entry_date as string) || null,
        expiration_date:
          typeof item.expiration_date === 'number'
            ? dataSerialExcelParaIso(item.expiration_date)
            : (item.expiration_date as string) || null,
        location: (item.location as string) || null,
        min_stock: item.minstock != null ? numeroDaPlanilha(item.minstock) : 0,
        unit_price: item.unitprice != null ? numeroDaPlanilha(item.unitprice) : 0,
        invoicenumber: (item.invoicenumber as string) || null,
        iswithholding:
          item.iswithholding === true ||
          (typeof item.iswithholding === 'string' &&
            item.iswithholding.toLowerCase() === 'sim'),
        supplier_name: (item.supplier_name as string) || null,
      },
    }));

  return { ok: true, itens };
}
