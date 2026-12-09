// Leituras e gravação da baixa no estoque de uma solicitação. Vão sempre ao banco, na
// hora: as travas contra baixa duplicada não podem usar dado em cache (ADR 0002), e a
// Identificação do EPI é copiada do cadastro como está no momento da entrega.

import { supabase } from '../../../lib/supabase';
import type { RequestItem } from '../../../types';
import { camposEpiDaLinha, COLUNAS_EPI_PRODUTO } from '../../../utils/epi';
import { finalizableStatuses } from '../../../utils/requestActions';
import type { ProdutoComIdentificacaoEpi } from '../../qualidade/domain/epiRelatorioMensal';
import type { SituacaoParaBaixa } from '../domain/baixa';

export interface AssinaturaDeQuemRetirou {
  nome: string;
  assinatura: string;
}

/**
 * Assinatura de quem retirou, buscada só quando se pede para ver: a lista não traz a
 * assinatura, que é pesada. `null` se a solicitação não tem assinatura.
 */
export async function lerAssinaturaDeQuemRetirou(requestId: string): Promise<AssinaturaDeQuemRetirou | null> {
  const { data, error } = await supabase
    .from('requests')
    .select('receiver_signature, received_by')
    .eq('id', requestId)
    .single();
  if (error) throw error;
  if (!data?.receiver_signature) return null;
  return { nome: data.received_by || 'Não informado', assinatura: data.receiver_signature };
}

/**
 * Situação atual da solicitação para a trava antes de abrir a baixa: status, assinatura e
 * movimentações já registradas. Se a leitura das movimentações falhar, conta zero (a
 * confirmação ainda confere o status de novo).
 */
export async function lerSituacaoParaBaixa(requestId: string): Promise<SituacaoParaBaixa> {
  const { data, error } = await supabase
    .from('requests')
    .select('status, receiver_signature')
    .eq('id', requestId)
    .single();
  if (error) throw error;

  const { data: movimentacoes, error: erroMovimentacoes } = await supabase
    .from('stock_movements')
    .select('id')
    .eq('request_id', requestId);

  return {
    status: data.status,
    temAssinatura: !!data.receiver_signature,
    movimentacoes: erroMovimentacoes ? 0 : (movimentacoes ?? []).length,
  };
}

export interface SolicitacaoNaConfirmacao {
  status: string;
  itens: RequestItem[];
}

/** Status e itens atuais da solicitação, lidos ao confirmar a baixa. */
export async function lerSolicitacaoNaConfirmacao(requestId: string): Promise<SolicitacaoNaConfirmacao> {
  const { data, error } = await supabase
    .from('requests')
    .select('status, items')
    .eq('id', requestId)
    .single();
  if (error) throw error;
  return { status: data.status, itens: data.items || [] };
}

/** Identificação do EPI atual dos produtos cadastrados dos itens, para a cópia na finalização da SM. */
export async function lerIdentificacaoEpiDosProdutos(itens: RequestItem[]): Promise<ProdutoComIdentificacaoEpi[]> {
  const ids = [...new Set(itens.map(i => i.productId).filter((id): id is string => !!id))];
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('products')
    .select(`id, ${COLUNAS_EPI_PRODUTO}`)
    .in('id', ids);
  if (error) {
    console.error('Erro ao ler a identificação dos EPIs:', error);
    throw new Error('Erro ao ler a identificação dos EPIs. A solicitação não foi finalizada.');
  }
  return (data || []).map(p => ({ id: p.id, ...camposEpiDaLinha(p) }));
}

export interface RetiradaAGravar {
  requestId: string;
  tipo: 'SC' | 'SM';
  assinatura: string;
  nomeDeQuemRetirou: string;
  itens: RequestItem[];
}

/**
 * Grava quem retirou, a assinatura e os itens (com a Identificação do EPI copiada). Só grava
 * se a solicitação ainda estiver numa situação que pode ser finalizada; devolve se gravou
 * (falha no banco também devolve `false`: a tela trata as duas do mesmo jeito).
 *
 * É função de serviço e não mutação do react-query: faz parte da sequência da retirada, e a
 * lista de solicitações ainda vem do useInventory, que a tela atualiza ao concluir. Vira
 * mutação com invalidação quando a lista passar para o react-query (issue 15).
 */
export async function gravarRetirada({
  requestId,
  tipo,
  assinatura,
  nomeDeQuemRetirou,
  itens,
}: RetiradaAGravar): Promise<boolean> {
  const { data, error } = await supabase
    .from('requests')
    .update({ receiver_signature: assinatura, received_by: nomeDeQuemRetirou, items: itens })
    .eq('id', requestId)
    .in('status', finalizableStatuses(tipo))
    .select('id');
  if (error) {
    console.error('Erro ao gravar recebedor e assinatura:', error);
    return false;
  }
  return !!data?.length;
}
