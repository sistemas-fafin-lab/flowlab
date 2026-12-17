// Solicitações de pagamento pelo react-query (ADR 0002, issue 16). A lista é uma query
// compartilhada; as gravações invalidam ['pagamentos', 'solicitacoes']. A contagem do
// dia, que numera o código do pedido, é lida sempre do banco, nunca do cache.

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import {
  PaymentRequest,
  PaymentRequestFormValues,
  PaymentRequestStatus
} from '../../../types';
import {
  normalizeDate,
  generatePedidoCode,
  validatePaymentDate,
  preparePayload,
  getNextValidDate
} from '../../../utils/paymentUtils';
import { notificarPagamento } from '../notificarPagamento';
import { mensagemDoErro } from '../../../utils/mensagemDoErro';
import { mapPaymentRequestRow, montarPatchStatusPagamento } from '../domain/pedidos';

export const chavesPagamentos = {
  solicitacoes: ['pagamentos', 'solicitacoes'] as const,
};

// Lista vazia estável: um `[]` novo a cada render dispararia efeitos de quem a usa.
const EMPTY_PAYMENT_REQUESTS: PaymentRequest[] = [];

interface CreatePedidoResult {
  success: boolean;
  message?: string;
  pdfUrl?: string;
  codigo?: string;
  suggestedDate?: Date;
  error?: string;
}

async function lerPedidos(): Promise<PaymentRequest[]> {
  const { data, error } = await supabase
    .from('payment_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapPaymentRequestRow);
}

export const usePaymentRequest = () => {
  const queryClient = useQueryClient();
  const consulta = useQuery({ queryKey: chavesPagamentos.solicitacoes, queryFn: lerPedidos });

  const paymentRequests = consulta.data ?? EMPTY_PAYMENT_REQUESTS;
  // Só a primeira carga mostra o Skeleton: rebusca (foco, pós-gravação) não.
  const loading = consulta.isPending;
  const error = consulta.error
    ? (consulta.error instanceof Error ? consulta.error.message : 'Erro ao carregar solicitações de pagamento')
    : null;

  // Invalida e espera a rebusca do que está em tela.
  const invalidarPedidos = () => queryClient.invalidateQueries({ queryKey: chavesPagamentos.solicitacoes });

  // Busca de novo, na hora (não lança: o erro fica em `error`, como antes).
  const fetchPaymentRequests = useCallback(
    () => queryClient.refetchQueries({ queryKey: chavesPagamentos.solicitacoes, exact: true }),
    [queryClient],
  );

  // Get count of pedidos for today
  // Pela função do banco: a leitura de payment_requests é recortada por setor, e o código do
  // pedido numera os pedidos do dia de todos os setores.
  const getPedidosCountToday = async (): Promise<number> => {
    const today = normalizeDate(new Date());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const { data, error } = await supabase.rpc('payment_requests_criados_entre', {
      p_inicio: today.toISOString(),
      p_fim: tomorrow.toISOString()
    });

    if (error) {
      console.error('Erro ao contar pedidos:', error);
      return 0;
    }

    return data || 0;
  };

  // Upload múltiplos anexos para o Supabase Storage
  const uploadAttachments = async (files: File[], codigo: string): Promise<{ url: string; name: string }[]> => {
    const results: { url: string; name: string }[] = [];

    for (const file of files) {
      try {
        const fileExt = file.name.split('.').pop()?.toLowerCase();
        const fileName = `${codigo.replace(/[/\s]/g, '-')}-${Date.now()}-${Math.random().toString(36).substr(2, 6)}.${fileExt}`;
        const filePath = `attachments/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('payment-attachments')
          .upload(filePath, file, { cacheControl: '3600', upsert: false });

        if (uploadError) {
          console.error('Erro no upload:', uploadError);
          continue;
        }

        const { data: urlData } = supabase.storage
          .from('payment-attachments')
          .getPublicUrl(filePath);

        results.push({ url: urlData.publicUrl, name: file.name });
      } catch (err) {
        console.error('Erro ao fazer upload do anexo:', err);
      }
    }

    return results;
  };

  // Create new payment request
  const createPedido = async (
    formValues: PaymentRequestFormValues,
    department: string
  ): Promise<CreatePedidoResult> => {
    try {
      // 1. Obter data atual
      const today = normalizeDate(new Date());

      // 2. Validar a data de pagamento
      const dateValidation = validatePaymentDate(formValues.dataPagamento);
      if (!dateValidation.valid) {
        return {
          success: false,
          suggestedDate: dateValidation.suggestedDate,
          message: dateValidation.message
        };
      }

      // 3. Consultar quantidade de pedidos do dia
      const existingCount = await getPedidosCountToday();

      // 4. Gerar código do pedido
      const { codigoCompleto, codigoCompacto } = generatePedidoCode(today, existingCount);

      // 5. Preparar payload
      const payload = preparePayload(formValues, codigoCompleto, codigoCompacto, department);

      // 5.1 Upload dos anexos se existirem
      let attachmentsData: { url: string; name: string }[] = [];
      if (formValues.attachments && formValues.attachments.length > 0) {
        attachmentsData = await uploadAttachments(formValues.attachments, codigoCompleto);
      }

      // 6. Inserir no banco de dados
      const { data, error: insertError } = await supabase
        .from('payment_requests')
        .insert({
          codigo: payload.codigo,
          codigo_compacto: payload.codigoCompacto,
          tipo_solicitacao: payload.tipoSolicitacao,
          documento_numero: payload.documentoNumero,
          fornecedor: payload.fornecedor,
          cpf_cnpj: payload.cpfCnpj,
          valor_total: payload.valorTotal,
          forma_pagamento: payload.formaPagamento,
          dados_pagamento: payload.dadosPagamento,
          descricao_detalhada: payload.descricaoDetalhada,
          solicitado_por: payload.solicitadoPor,
          // O trigger payment_request_guard confere a permissão e grava o nome do perfil.
          autorizado_por: payload.autorizadoPor,
          autorizado_por_id: payload.autorizadoPorId,
          data_pagamento: payload.dataPagamento,
          email_usuario: payload.emailUsuario,
          department: payload.department,
          status: payload.status,
          attachments: attachmentsData
        })
        .select()
        .single();

      if (insertError) throw insertError;

      // 7. Avisar o autorizador (ou, se quem pede é o autorizador, o Financeiro)
      void notificarPagamento(data?.id, 'criado');

      // 8. Atualizar a lista
      await invalidarPedidos();

      return {
        success: true,
        message: data?.status === 'awaiting_authorization'
          ? `Pedido criado. ${data?.autorizado_por ?? 'O autorizador'} foi avisado por e-mail para autorizar.`
          : 'Pedido criado e já autorizado: ele segue para a aprovação do Financeiro.',
        codigo: codigoCompleto,
        pdfUrl: data?.pdf_url
      };
    } catch (err) {
      console.error('Erro ao criar pedido:', err);
      return { success: false, error: mensagemDoErro(err, 'Erro ao criar pedido de pagamento') };
    }
  };

  // Update payment request status
  const updatePaymentRequestStatus = async (
    id: string,
    status: PaymentRequestStatus,
    approvedBy?: string,
    rejectionReason?: string,
    rejeitadoPor?: string
  ) => {
    try {
      const updateData = montarPatchStatusPagamento(
        status,
        { approvedBy, rejectionReason, rejeitadoPor },
        new Date().toISOString()
      );

      const { error: updateError } = await supabase
        .from('payment_requests')
        .update(updateData)
        .eq('id', id);

      if (updateError) throw updateError;

      await invalidarPedidos();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Erro ao atualizar status');
    }
  };

  // Decisão do autorizador escolhido no pedido: autoriza (vai para o Financeiro) ou rejeita
  // com motivo. Pela função do banco, que confere quem decide (20261020150000).
  const decidirAutorizacao = async (id: string, autorizar: boolean, motivo?: string) => {
    const { error: rpcError } = await supabase.rpc('payment_request_decidir_autorizacao', {
      p_id: id,
      p_autorizar: autorizar,
      p_motivo: motivo ?? null
    });
    if (rpcError) throw new Error(rpcError.message);
    void notificarPagamento(id, 'decidido');
    await invalidarPedidos();
  };

  // Vários pedidos de uma vez (ações em lote). Só muda os que ainda estão em `de`: se outra
  // pessoa decidiu no meio-tempo, a decisão dela fica. Devolve quantos mudaram.
  const updatePaymentRequestsStatus = async (
    ids: string[],
    de: PaymentRequestStatus,
    para: PaymentRequestStatus,
    approvedBy?: string
  ): Promise<number> => {
    const agora = new Date().toISOString();
    const { data, error: updateError } = await supabase
      .from('payment_requests')
      .update(montarPatchStatusPagamento(para, { approvedBy }, agora))
      .in('id', ids)
      .eq('status', de)
      .select('id');

    if (updateError) throw new Error(updateError.message);
    await invalidarPedidos();
    return data?.length ?? 0;
  };

  // Delete payment request
  const deletePaymentRequest = async (id: string) => {
    try {
      const { error: deleteError } = await supabase
        .from('payment_requests')
        .delete()
        .eq('id', id);

      if (deleteError) throw deleteError;

      await invalidarPedidos();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Erro ao excluir pedido');
    }
  };

  // Get next valid payment date
  const getNextPaymentDate = (): Date => {
    return getNextValidDate(new Date());
  };

  return {
    paymentRequests,
    loading,
    error,
    fetchPaymentRequests,
    createPedido,
    updatePaymentRequestStatus,
    updatePaymentRequestsStatus,
    decidirAutorizacao,
    deletePaymentRequest,
    getNextPaymentDate,
    getPedidosCountToday
  };
};
