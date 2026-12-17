// A lista da Central de notificações (o sino): regras puras que o Realtime e as ações de
// marcar como lida aplicam ao cache, sem buscar a lista de novo.

export type NotificationModule = 'IT' | 'PURCHASING' | 'SYSTEM' | string;
export type NotificationType = 'info' | 'success' | 'warning' | 'error';

export interface UserNotification {
  id: string;
  user_id: string;
  title: string;
  content: string;
  module: NotificationModule;
  type: NotificationType;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

/** Quantas notificações o sino mostra (as mais recentes). */
export const LIMITE_DA_CENTRAL = 50;

/**
 * Junta uma notificação nova à lista, da mais recente para a mais antiga. Se já está na
 * lista (o mesmo evento chega a cada sino montado), troca pela nova. Fica só com as
 * `limite` mais recentes, como a busca.
 */
export function inserirNotificacao(
  lista: UserNotification[],
  nova: UserNotification,
  limite = LIMITE_DA_CENTRAL,
): UserNotification[] {
  if (lista.some(n => n.id === nova.id)) return atualizarNotificacao(lista, nova);
  // Pelo instante, não pelo texto: o REST e o Realtime podem formatar a data diferente.
  const instante = Date.parse(nova.created_at);
  const antes = lista.findIndex(n => Date.parse(n.created_at) < instante);
  const juntas = antes === -1 ? [...lista, nova] : [...lista.slice(0, antes), nova, ...lista.slice(antes)];
  return juntas.slice(0, limite);
}

/** Troca a notificação de mesmo `id`; se ela não está na lista, a lista fica igual. */
export function atualizarNotificacao(lista: UserNotification[], atualizada: UserNotification): UserNotification[] {
  if (!lista.some(n => n.id === atualizada.id)) return lista;
  return lista.map(n => (n.id === atualizada.id ? atualizada : n));
}

export function marcarNotificacaoComoLida(lista: UserNotification[], id: string): UserNotification[] {
  if (!lista.some(n => n.id === id && !n.is_read)) return lista;
  return lista.map(n => (n.id === id ? { ...n, is_read: true } : n));
}

export function marcarTodasComoLidas(lista: UserNotification[]): UserNotification[] {
  if (!lista.some(n => !n.is_read)) return lista;
  return lista.map(n => (n.is_read ? n : { ...n, is_read: true }));
}

export function contarNaoLidas(lista: UserNotification[]): number {
  return lista.filter(n => !n.is_read).length;
}
