/**
 * useNotificationCenter
 *
 * Central de notificações in-app pelo react-query (ADR 0002, issue 16). Todos os sinos
 * montados ao mesmo tempo leem a mesma query, `['notificacoes', 'central', userId]`, e o
 * Realtime grava nela com `setQueryData` pelas regras puras de
 * src/modules/notificacoes/domain/central, sem buscar a lista de novo.
 *
 * Sem `userId` não busca nem abre canal: serve para quem só usa `sendNotification`.
 * `sendNotification` também envia e-mail, opcionalmente, via /api/notifications/email.
 */

import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { assinar, mudarNoCache } from '../lib/realtimeNoCache';
import {
  contarNaoLidas,
  inserirNotificacao,
  atualizarNotificacao,
  marcarNotificacaoComoLida,
  marcarTodasComoLidas,
  LIMITE_DA_CENTRAL,
  type NotificationModule,
  type NotificationType,
  type UserNotification,
} from '../modules/notificacoes/domain/central';
import { chavesPainelDeNotificacoes } from '../modules/notificacoes/hooks/usePainelDeNotificacoes';

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type { NotificationModule, NotificationType, UserNotification };

export interface SendNotificationInput {
  /** UUID do usuário destinatário */
  userId: string;
  title: string;
  content: string;
  module: NotificationModule;
  type?: NotificationType;
  /** Rota de redirecionamento ao clicar, ex: /dashboard/it/123 */
  link?: string;
  /** Se true, também envia email via /api/notifications/email */
  sendEmail?: boolean;
  /** Obrigatório quando sendEmail = true */
  emailData?: {
    to: string;
    templateSlug: string;
    variables: Record<string, string>;
  };
}

export const chavesCentralDeNotificacoes = {
  todas: ['notificacoes', 'central'] as const,
  doUsuario: (userId: string) => ['notificacoes', 'central', userId] as const,
};

// Lista vazia estável: um `[]` novo a cada render dispararia efeitos de quem a usa.
const EMPTY_NOTIFICATIONS: UserNotification[] = [];

async function lerNotificacoes(userId: string): Promise<UserNotification[]> {
  const { data, error } = await supabase
    .from('user_notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(LIMITE_DA_CENTRAL);
  if (error) throw error;
  return (data as UserNotification[]) ?? [];
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useNotificationCenter(userId?: string) {
  const queryClient = useQueryClient();
  const chave = chavesCentralDeNotificacoes.doUsuario(userId ?? '');

  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => lerNotificacoes(userId!),
    enabled: Boolean(userId),
  });

  const notifications = consulta.data ?? EMPTY_NOTIFICATIONS;
  // isLoading (= isPending && isFetching): sem userId a query fica pendente para
  // sempre, mas não busca, e o sino não deve ficar carregando.
  const loading = consulta.isLoading;
  const error = consulta.error
    ? (consulta.error instanceof Error ? consulta.error.message : 'Erro ao carregar notificações')
    : null;

  // ── Supabase Realtime ────────────────────────────────────────────────────────

  useEffect(() => {
    if (!userId) return;
    const chaveDoUsuario = chavesCentralDeNotificacoes.doUsuario(userId);
    const filtro = { schema: 'public', table: 'user_notifications', filter: `user_id=eq.${userId}` };
    return assinar(`user_notifications-${userId}`, canal =>
      canal
        .on<UserNotification>('postgres_changes', { event: 'INSERT', ...filtro }, payload =>
          mudarNoCache<UserNotification>(queryClient, chaveDoUsuario, lista => inserirNotificacao(lista, payload.new)),
        )
        .on<UserNotification>('postgres_changes', { event: 'UPDATE', ...filtro }, payload =>
          mudarNoCache<UserNotification>(queryClient, chaveDoUsuario, lista => atualizarNotificacao(lista, payload.new)),
        ),
    );
  }, [userId, queryClient]);

  // ── Ações ────────────────────────────────────────────────────────────────────

  const invalidarUltimasEnviadas = useCallback(
    () => queryClient.invalidateQueries({ queryKey: chavesPainelDeNotificacoes.ultimasEnviadas }),
    [queryClient],
  );

  /**
   * Insere uma notificação no banco (e opcionalmente envia email).
   */
  const sendNotification = useCallback(
    async (input: SendNotificationInput): Promise<void> => {
      const { userId: targetUserId, title, content, module, type = 'info', link, sendEmail, emailData } = input;

      try {
        // 1. Persistir no Supabase
        const { error: insertError } = await supabase
          .from('user_notifications')
          .insert({
            user_id: targetUserId,
            title,
            content,
            module,
            type,
            link: link ?? null,
            is_read: false,
          });

        if (insertError) throw insertError;

        void invalidarUltimasEnviadas();

        // 2. Envio de email (opcional)
        if (sendEmail && emailData) {
          const { data: { session } } = await supabase.auth.getSession();
          const response = await fetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
            body: JSON.stringify({
              to: emailData.to,
              templateSlug: emailData.templateSlug,
              variables: emailData.variables,
            }),
          });

          if (!response.ok) {
            const payload = await response.json().catch(() => ({} as Record<string, unknown>));
            // Não lança — notificação in-app já foi salva com sucesso
            console.warn('[sendNotification] Falha no envio de email — HTTP', response.status, payload);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao enviar notificação';
        console.error('[sendNotification]', message);
        throw new Error(message);
      }
    },
    [invalidarUltimasEnviadas]
  );

  /**
   * Marca uma notificação como lida.
   */
  const markAsRead = useCallback(async (notificationId: string): Promise<void> => {
    try {
      const { error: err } = await supabase
        .from('user_notifications')
        .update({ is_read: true })
        .eq('id', notificationId);

      if (err) throw err;

      // O UPDATE do Realtime também chega; grava já, para todos os sinos.
      if (userId) {
        mudarNoCache<UserNotification>(queryClient, chavesCentralDeNotificacoes.doUsuario(userId), lista =>
          marcarNotificacaoComoLida(lista, notificationId),
        );
      }
      void invalidarUltimasEnviadas();
    } catch (err) {
      console.error('[markAsRead]', err instanceof Error ? err.message : err);
      throw err;
    }
  }, [userId, queryClient, invalidarUltimasEnviadas]);

  /**
   * Marca todas as notificações do usuário como lidas.
   */
  const markAllAsRead = useCallback(async (): Promise<void> => {
    if (!userId) return;

    try {
      const { error: err } = await supabase
        .from('user_notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (err) throw err;

      mudarNoCache<UserNotification>(queryClient, chavesCentralDeNotificacoes.doUsuario(userId), marcarTodasComoLidas);
      void invalidarUltimasEnviadas();
    } catch (err) {
      console.error('[markAllAsRead]', err instanceof Error ? err.message : err);
      throw err;
    }
  }, [userId, queryClient, invalidarUltimasEnviadas]);

  /** Busca de novo, na hora. */
  const refetch = useCallback(async (): Promise<void> => {
    if (!userId) return;
    await queryClient.refetchQueries({ queryKey: chavesCentralDeNotificacoes.doUsuario(userId), exact: true });
  }, [userId, queryClient]);

  // ── Valores derivados ────────────────────────────────────────────────────────

  const unreadCount = contarNaoLidas(notifications);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    sendNotification,
    markAsRead,
    markAllAsRead,
    refetch,
  };
}
