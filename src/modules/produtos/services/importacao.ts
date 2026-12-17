// Importação em massa de produtos por planilha: confere campos obrigatórios, lê os
// códigos que já existem no banco, insere os novos com quantity = 0 e dá a entrada
// inicial no estoque principal (product_stock), igual ao cadastro manual.

import type { Database } from '../../../lib/database.types';
import { supabase } from '../../../lib/supabase';
import {
  linhaTemCamposObrigatorios,
  normalizarLinhaDaPlanilha,
  prepararImportacaoDeProdutos,
} from '../domain/importacaoPlanilha';

export type ReceberEstoqueInicial = (
  productId: string,
  locationId: string,
  quantity: number,
  options: {
    productName: string;
    unitPrice?: number;
    authorizedBy: string;
    notes?: string;
  },
) => Promise<void>;

export interface EntradaImportarProdutos {
  linhasBrutas: readonly Record<string, unknown>[];
  localPrincipalId?: string;
  autorizadoPor: string;
  receberEstoque: ReceberEstoqueInicial;
}

export type ResultadoImportarProdutos =
  | { status: 'campos_obrigatorios' }
  | { status: 'erro_insert'; erro: unknown }
  | { status: 'estoque_parcial'; codigosComFalha: string[] }
  | { status: 'sucesso' };

export async function importarProdutos({
  linhasBrutas,
  localPrincipalId,
  autorizadoPor,
  receberEstoque,
}: EntradaImportarProdutos): Promise<ResultadoImportarProdutos> {
  // Valida antes de ir ao banco: evita uma consulta à toa se a planilha estiver incompleta.
  const normalizadas = linhasBrutas.map(normalizarLinhaDaPlanilha);
  if (normalizadas.some(item => !linhaTemCamposObrigatorios(item))) {
    return { status: 'campos_obrigatorios' };
  }

  const { data: existingProducts } = await supabase.from('products').select('code');
  const codigosExistentes = existingProducts?.map(p => p.code) ?? [];

  const preparacao = prepararImportacaoDeProdutos(linhasBrutas, codigosExistentes);
  if (!preparacao.ok) {
    return { status: 'campos_obrigatorios' };
  }

  if (preparacao.itens.length === 0) {
    return { status: 'sucesso' };
  }

  // Envia para o Supabase (quantity sempre 0 no insert; o saldo vem do receiveStock).
  // database.types.ts ainda marca colunas opcionais da planilha como obrigatórias.
  const registros = preparacao.itens.map(
    i => i.registro,
  ) as unknown as Database['public']['Tables']['products']['Insert'][];
  const { data: insertedProducts, error } = await supabase
    .from('products')
    .insert(registros)
    .select('id, code');

  if (error) {
    return { status: 'erro_insert', erro: error };
  }

  // Recebimento inicial via movimentação (type: 'in') no estoque principal, para cada
  // produto importado com quantidade > 0. Erros são coletados por produto em vez de
  // propagados: o insert em "products" já foi confirmado.
  const codigosComFalha: string[] = [];
  if (localPrincipalId) {
    for (const { registro, quantidadeInicial } of preparacao.itens) {
      if (quantidadeInicial <= 0) continue;
      const inserted = insertedProducts?.find(p => p.code === registro.code);
      if (!inserted) continue;
      try {
        await receberEstoque(inserted.id, localPrincipalId, quantidadeInicial, {
          productName: registro.name,
          unitPrice: registro.unit_price,
          authorizedBy: autorizadoPor,
          notes: 'Entrada inicial de importação em massa (planilha)',
        });
      } catch (stockErr) {
        console.error(`Erro ao dar entrada de estoque para ${registro.code}:`, stockErr);
        codigosComFalha.push(registro.code);
      }
    }
  }

  if (codigosComFalha.length > 0) {
    return { status: 'estoque_parcial', codigosComFalha };
  }

  return { status: 'sucesso' };
}
