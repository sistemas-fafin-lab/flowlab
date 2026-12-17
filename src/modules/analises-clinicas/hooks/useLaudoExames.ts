// Consultas e mutação da tela de Laudos via react-query (ADR 0002):
// - exames do agendamento no modal do laudo (ac_agendamento_exames)
// - alternar concluido (dispara trigger trg_ac_exame_concluido_sync em ac_laudos)
// - agendamentos elegíveis para novo laudo (ac_agendamentos × ac_laudos × contagem de exames)

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import {
  cruzamentoAgendamentosParaLaudo,
  type AgendamentoBaseParaLaudo,
  type AgendamentoParaLaudo,
  type ExameDoAgendamento,
} from '../domain/laudos';

export const chavesLaudoExames = {
  agendamentoExames: (agendamentoId: string) =>
    ['analises-clinicas', 'agendamento-exames', agendamentoId] as const,
  agendamentosParaLaudo: ['analises-clinicas', 'agendamentos-para-laudo'] as const,
};

// Status do agendamento que já passaram pelo check-in (liberados na recepção).
const AGENDAMENTO_STATUS_CHECKIN = ['em_coleta', 'coletado'];

async function listarExamesDoAgendamento(agendamentoId: string): Promise<ExameDoAgendamento[]> {
  const { data, error } = await supabase
    .from('ac_agendamento_exames')
    .select('id, exame_nome, is_cultura, concluido')
    // created_at empata (a RPC insere todos na mesma transação); o nome
    // desempata para a lista não dançar a cada abertura.
    .order('created_at', { ascending: true })
    .order('exame_nome', { ascending: true })
    .eq('agendamento_id', agendamentoId);
  if (error) throw new Error(error.message);
  return (data ?? []) as ExameDoAgendamento[];
}

export interface AlternarExameConcluidoEntrada {
  exameId: string;
  concluido: boolean;
}

async function alternarExameConcluido({
  exameId,
  concluido,
}: AlternarExameConcluidoEntrada): Promise<void> {
  const { error } = await supabase
    .from('ac_agendamento_exames')
    .update({ concluido, concluido_em: concluido ? new Date().toISOString() : null })
    .eq('id', exameId);
  if (error) throw new Error(error.message);
}

async function listarAgendamentosParaNovoLaudo(): Promise<AgendamentoParaLaudo[]> {
  // Só agendamentos liberados na recepção (em_coleta ou coletado) e não cancelados.
  const { data, error } = await supabase
    .from('ac_agendamentos')
    .select('id, paciente_nome, local_posto, data_hora, status')
    .in('status', AGENDAMENTO_STATUS_CHECKIN)
    .order('data_hora', { ascending: false });
  if (error) throw new Error(error.message);

  const todos = (data ?? []) as AgendamentoBaseParaLaudo[];
  if (todos.length === 0) return [];

  const ids = todos.map((a) => a.id);
  const [
    { data: laudosExistentes, error: laudosErr },
    { data: examesRows, error: examesErr },
  ] = await Promise.all([
    supabase.from('ac_laudos').select('agendamento_id').in('agendamento_id', ids),
    supabase.from('ac_agendamento_exames').select('agendamento_id').in('agendamento_id', ids),
  ]);
  if (laudosErr) throw new Error(laudosErr.message);
  if (examesErr) throw new Error(examesErr.message);

  return cruzamentoAgendamentosParaLaudo(
    todos,
    (laudosExistentes ?? []) as { agendamento_id: string }[],
    (examesRows ?? []) as { agendamento_id: string }[],
  );
}

export function useExamesDoAgendamento(agendamentoId: string, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesLaudoExames.agendamentoExames(agendamentoId),
    queryFn: () => listarExamesDoAgendamento(agendamentoId),
    enabled: enabled && Boolean(agendamentoId),
  });
}

export function useAlternarExameConcluido(
  agendamentoId: string,
  opcoes?: { onRefetch?: () => void | Promise<void> },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: alternarExameConcluido,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: chavesLaudoExames.agendamentoExames(agendamentoId),
      });
      // O trigger trg_ac_exame_concluido_sync atualiza ac_laudos.exames_concluidos
      // no banco; recarrega a lista de laudos para manter os cards sincronizados.
      await opcoes?.onRefetch?.();
    },
  });
}

export function useAgendamentosParaNovoLaudo() {
  return useQuery({
    queryKey: chavesLaudoExames.agendamentosParaLaudo,
    queryFn: listarAgendamentosParaNovoLaudo,
  });
}

// Encapsula a invalidação da lista de agendamentos elegíveis enquanto
// createLaudo/deleteLaudo ainda vivem no hook legado useLaudos.
export function useInvalidarAgendamentosParaNovoLaudo() {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: chavesLaudoExames.agendamentosParaLaudo }),
    [queryClient],
  );
}
