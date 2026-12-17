// Solicitações de manutenção pelo react-query (ADR 0002, issue 16). A lista é uma query
// compartilhada por todas as telas montadas; as gravações devolvem `{ success, error }`
// sem lançar e invalidam as chaves que afetam. Regras puras em src/modules/manutencao.

import { useCallback } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import {
  MaintenanceRequest,
  MaintenanceRequestFormValues,
  MaintenanceStatus,
  MaintenanceInventoryItem
} from '../types';
import {
  chavesManutencao,
  mapMaintenanceInventoryItemRow,
  mapMaintenanceRequestRow,
  montarPatchStatusManutencao,
  type DadosDaTrocaDeStatus,
} from '../modules/manutencao';
import { chavesInventario } from '../modules/estoque';
import { chavesContadoresDaHome } from '../modules/home';

interface CreateMaintenanceResult {
  success: boolean;
  message?: string;
  codigo?: string;
  error?: string;
}

interface UpdateStatusResult {
  success: boolean;
  message?: string;
  error?: string;
}

// Lista vazia estável: um `[]` novo a cada render dispararia efeitos de quem a usa.
const EMPTY_MAINTENANCE_REQUESTS: MaintenanceRequest[] = [];

async function lerSolicitacoesDeManutencao(): Promise<MaintenanceRequest[]> {
  const { data, error } = await supabase
    .from('maintenance_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapMaintenanceRequestRow);
}

export const useMaintenanceRequest = () => {
  const queryClient = useQueryClient();
  const consulta = useQuery({
    queryKey: chavesManutencao.solicitacoes,
    queryFn: lerSolicitacoesDeManutencao,
  });

  const maintenanceRequests = consulta.data ?? EMPTY_MAINTENANCE_REQUESTS;
  // Só a primeira carga mostra o Skeleton: rebusca (foco, pós-gravação) não.
  const loading = consulta.isPending;
  const error = consulta.error
    ? (consulta.error instanceof Error ? consulta.error.message : 'Erro ao carregar solicitações de manutenção')
    : null;

  // Invalida e espera a rebusca do que está em tela.
  const invalidar = (...chaves: QueryKey[]) =>
    Promise.all(chaves.map(queryKey => queryClient.invalidateQueries({ queryKey }))).then(() => undefined);
  const invalidarSolicitacoes = () => invalidar(chavesManutencao.solicitacoes);

  // Busca de novo, na hora (não lança: o erro fica em `error`, como antes).
  const fetchMaintenanceRequests = useCallback(
    () => queryClient.refetchQueries({ queryKey: chavesManutencao.solicitacoes, exact: true }),
    [queryClient],
  );

  // ============================================
  // UPLOAD: Fazer upload de imagens
  // ============================================
  const uploadImages = async (files: File[], codigo: string): Promise<string[]> => {
    const uploadedUrls: string[] = [];

    for (const file of files) {
      try {
        const fileExt = file.name.split('.').pop()?.toLowerCase();
        const fileName = `${codigo.replace(/[/\s]/g, '-')}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${fileExt}`;
        const filePath = `maintenance/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('maintenance-images')
          .upload(filePath, file, {
            cacheControl: '3600',
            upsert: false
          });

        if (uploadError) {
          console.error('Erro no upload da imagem:', uploadError.message);
          continue;
        }

        const { data: urlData } = supabase.storage
          .from('maintenance-images')
          .getPublicUrl(filePath);

        if (urlData?.publicUrl) {
          uploadedUrls.push(urlData.publicUrl);
        }
      } catch (err) {
        console.error('Erro ao fazer upload da imagem:', err);
      }
    }

    return uploadedUrls;
  };

  // ============================================
  // CREATE: Criar nova solicitação de manutenção
  // ============================================
  const createMaintenanceRequest = async (
    formValues: MaintenanceRequestFormValues,
    userId: string,
    userName: string,
    userEmail: string,
    department: string
  ): Promise<CreateMaintenanceResult> => {
    try {
      // 1. Fazer upload das imagens (se houver)
      let imageUrls: string[] = [];
      if (formValues.images && formValues.images.length > 0) {
        const tempCodigo = `MNT-TEMP-${Date.now()}`;
        imageUrls = await uploadImages(formValues.images, tempCodigo);
      }

      // 2. Formatar data de identificação
      const dataIdentificacao = formValues.dataIdentificacao instanceof Date
        ? formValues.dataIdentificacao.toISOString()
        : new Date(formValues.dataIdentificacao).toISOString();

      // 3. Inserir no banco
      const { data, error: insertError } = await supabase
        .from('maintenance_requests')
        .insert({
          requester_id: userId,
          requester_name: userName,
          requester_email: userEmail,
          department: department,
          local_ocorrencia: formValues.localOcorrencia,
          descricao: formValues.descricao,
          impacto_operacional: formValues.impactoOperacional,
          data_identificacao: dataIdentificacao,
          prioridade: formValues.prioridade,
          status: 'pending',
          images: imageUrls
        })
        .select()
        .single();

      if (insertError) {
        console.error('Erro ao criar solicitação:', insertError);
        return {
          success: false,
          error: 'Erro ao criar solicitação de manutenção.'
        };
      }

      // 4. Atualizar a lista
      await invalidarSolicitacoes();

      return {
        success: true,
        message: 'Solicitação de manutenção criada com sucesso!',
        codigo: data.codigo
      };
    } catch (err) {
      console.error('Erro ao criar solicitação:', err);
      return {
        success: false,
        error: 'Erro inesperado ao criar solicitação.'
      };
    }
  };

  // ============================================
  // UPDATE STATUS: Atualizar status da solicitação
  // ============================================
  const updateMaintenanceStatus = async (
    id: string,
    newStatus: MaintenanceStatus,
    additionalData?: DadosDaTrocaDeStatus
  ): Promise<UpdateStatusResult> => {
    try {
      const updateData = montarPatchStatusManutencao(newStatus, additionalData, new Date().toISOString());

      const { error: updateError } = await supabase
        .from('maintenance_requests')
        .update(updateData)
        .eq('id', id);

      if (updateError) {
        console.error('Erro ao atualizar status:', updateError);
        return {
          success: false,
          error: 'Erro ao atualizar status da solicitação.'
        };
      }

      await invalidarSolicitacoes();

      return {
        success: true,
        message: 'Status atualizado com sucesso!'
      };
    } catch (err) {
      console.error('Erro ao atualizar status:', err);
      return {
        success: false,
        error: 'Erro inesperado ao atualizar status.'
      };
    }
  };

  // ============================================
  // DELETE: Excluir solicitação
  // ============================================
  const deleteMaintenanceRequest = async (id: string): Promise<UpdateStatusResult> => {
    try {
      const { error: deleteError } = await supabase
        .from('maintenance_requests')
        .delete()
        .eq('id', id);

      if (deleteError) {
        console.error('Erro ao excluir solicitação:', deleteError);
        return {
          success: false,
          error: 'Erro ao excluir solicitação.'
        };
      }

      await invalidarSolicitacoes();

      return {
        success: true,
        message: 'Solicitação excluída com sucesso!'
      };
    } catch (err) {
      console.error('Erro ao excluir solicitação:', err);
      return {
        success: false,
        error: 'Erro inesperado ao excluir solicitação.'
      };
    }
  };

  // ============================================
  // INVENTORY: Criar movimentação de estoque para manutenção
  // ============================================
  const createMaintenanceInventoryMovement = async (
    maintenanceRequestId: string,
    productId: string,
    productName: string,
    quantity: number,
    authorizedBy: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      // 1. Criar movimentação de estoque
      const { data: movementData, error: movementError } = await supabase
        .from('stock_movements')
        .insert({
          product_id: productId,
          product_name: productName,
          type: 'out',
          reason: 'manutencao',
          quantity: quantity,
          date: new Date().toISOString().split('T')[0],
          authorized_by: authorizedBy,
          notes: `Consumo para manutenção - Solicitação vinculada`,
          unit_price: 0,
          total_value: 0
        })
        .select()
        .single();

      if (movementError) {
        console.error('Erro ao criar movimentação:', movementError);
        return {
          success: false,
          error: 'Erro ao registrar movimentação de estoque.'
        };
      }

      // 2. Criar vínculo na tabela maintenance_inventory_items
      const { error: linkError } = await supabase
        .from('maintenance_inventory_items')
        .insert({
          maintenance_request_id: maintenanceRequestId,
          product_id: productId,
          product_name: productName,
          movement_id: movementData.id,
          quantity: quantity
        });

      if (linkError) {
        console.error('Erro ao vincular item:', linkError);
        return {
          success: false,
          error: 'Erro ao vincular material à manutenção.'
        };
      }

      // A saída mexe no saldo do produto e nos contadores da Home.
      await invalidar(chavesInventario.movimentacoes, chavesInventario.produtos, chavesContadoresDaHome.todos);

      return {
        success: true
      };
    } catch (err) {
      console.error('Erro ao criar movimentação:', err);
      return {
        success: false,
        error: 'Erro inesperado ao registrar consumo de material.'
      };
    }
  };

  // ============================================
  // GET INVENTORY ITEMS: Buscar itens de inventário de uma manutenção
  // ============================================
  const getMaintenanceInventoryItems = async (
    maintenanceRequestId: string
  ): Promise<MaintenanceInventoryItem[]> => {
    try {
      const { data, error } = await supabase
        .from('maintenance_inventory_items')
        .select('*')
        .eq('maintenance_request_id', maintenanceRequestId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Erro ao buscar itens:', error);
        return [];
      }

      return (data || []).map(mapMaintenanceInventoryItemRow);
    } catch (err) {
      console.error('Erro ao buscar itens:', err);
      return [];
    }
  };

  return {
    maintenanceRequests,
    loading,
    error,
    fetchMaintenanceRequests,
    createMaintenanceRequest,
    updateMaintenanceStatus,
    deleteMaintenanceRequest,
    createMaintenanceInventoryMovement,
    getMaintenanceInventoryItems,
    uploadImages
  };
};
