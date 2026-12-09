// O que o painel de notificações busca além dos templates: os destinatários e as
// últimas notificações enviadas. Pelo react-query (ADR 0002).

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import type { NotificationType } from '../../../hooks/useNotificationCenter';

export interface Destinatario {
  id: string;
  name: string;
  email: string;
}

export interface NotificacaoEnviada {
  id: string;
  user_id: string;
  title: string;
  module: string;
  type: NotificationType;
  is_read: boolean;
  created_at: string;
}

export const ULTIMAS_ENVIADAS = 10;

export const chavesPainelDeNotificacoes = {
  destinatarios: ['notificacoes', 'destinatarios'] as const,
  ultimasEnviadas: ['notificacoes', 'ultimas-enviadas'] as const,
};

async function listarDestinatarios(): Promise<Destinatario[]> {
  const { data, error } = await supabase.from('user_profiles').select('id, name, email').order('name');
  if (error) throw error;
  return data ?? [];
}

async function listarUltimasEnviadas(): Promise<NotificacaoEnviada[]> {
  const { data, error } = await supabase
    .from('user_notifications')
    .select('id, user_id, title, module, type, is_read, created_at')
    .order('created_at', { ascending: false })
    .limit(ULTIMAS_ENVIADAS);
  if (error) throw error;
  return (data ?? []) as NotificacaoEnviada[];
}

/** Usuários que podem receber a notificação, em ordem de nome. */
export function useDestinatarios() {
  return useQuery({ queryKey: chavesPainelDeNotificacoes.destinatarios, queryFn: listarDestinatarios });
}

/** As notificações enviadas mais recentes, da mais nova para a mais antiga. */
export function useUltimasNotificacoesEnviadas() {
  return useQuery({ queryKey: chavesPainelDeNotificacoes.ultimasEnviadas, queryFn: listarUltimasEnviadas });
}
