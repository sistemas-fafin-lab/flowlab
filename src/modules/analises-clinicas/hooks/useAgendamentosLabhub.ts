// Agendamentos do LAB-HUB via react-query (ADR 0002):
// - recentes (limit 50) para ApoioImportarAgendamentoModal
// - resumo ativo (limit 200) para a varredura de pendentes em EnvioApoioPage

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import type {
  AgendamentoApoioResumo,
  AgendamentoLabhubResumo,
} from '../domain/apoioImportacao';

export const chavesAgendamentosLabhub = {
  recentes: ['analises-clinicas', 'agendamentos-labhub', 'recentes'] as const,
  apoioResumo: ['analises-clinicas', 'agendamentos-apoio'] as const,
};

async function listarAgendamentosLabhubRecentes(): Promise<AgendamentoLabhubResumo[]> {
  // Só agendamentos vindos do LAB-HUB podem ter documentos (labhub_id é a chave
  // do bucket de lá); nativos do FlowLab ficariam sempre vazios.
  const { data, error } = await supabase
    .from('ac_agendamentos')
    .select('id, paciente_nome, data_hora, status, local_posto')
    .not('labhub_id', 'is', null)
    .order('data_hora', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as AgendamentoLabhubResumo[];
}

async function listarAgendamentosApoioResumo(): Promise<AgendamentoApoioResumo[]> {
  const { data, error } = await supabase
    .from('ac_agendamentos')
    .select('id, apoio_status, status, labhub_id')
    .not('labhub_id', 'is', null)
    .in('status', ['recebido', 'em_coleta', 'coletado'])
    .order('data_hora', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as AgendamentoApoioResumo[];
}

export function useAgendamentosLabhubRecentes() {
  return useQuery({
    queryKey: chavesAgendamentosLabhub.recentes,
    queryFn: listarAgendamentosLabhubRecentes,
  });
}

export function useAgendamentosApoioResumo({ enabled = true } = {}) {
  return useQuery({
    queryKey: chavesAgendamentosLabhub.apoioResumo,
    queryFn: listarAgendamentosApoioResumo,
    enabled,
  });
}
