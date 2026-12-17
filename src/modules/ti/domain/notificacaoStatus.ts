// Regras puras para o aviso (sino + e-mail `it_ticket_resolved`) ao mudar o status de um chamado
// de TI, incluindo o cooldown anti-spam de 5 minutos por chamado.

import type { SendNotificationInput } from '../../../hooks/useNotificationCenter';
import { IT_REQUESTS_PATH, itRequestUrl } from '../../../utils/itRequestLink';
import { blocoResolucaoEmail } from '../../../utils/itResolucao';
import type { ITRequestStatus } from '../types';

/** Cooldown anti-spam: no máximo 1 e-mail de mudança de status a cada 5 min por chamado. */
export const COOLDOWN_EMAIL_STATUS_MS = 5 * 60 * 1000;

const ROTULO_STATUS: Record<ITRequestStatus, string> = {
  pending: 'Pendente',
  in_progress: 'Em Andamento',
  resolved: 'Resolvido',
  cancelled: 'Cancelado',
};

export interface DadosAvisoStatusChamado {
  chamadoId: string;
  codigo: string;
  titulo: string;
  solicitanteId: string;
  solicitanteNome?: string | null;
  solicitanteEmail?: string | null;
  novoStatus: ITRequestStatus;
  lastStatusEmailAt?: string | null;
  /** Quando preenchida (fluxo do ITResolucaoModal), entra no texto do sino e no bloco do e-mail. */
  resolucao?: string | null;
  qtdAnexosResolucao?: number;
  agoraMs?: number;
}

/** Confere se já passaram pelo menos 5 minutos desde o último e-mail de status do chamado. */
export function podeEnviarEmailStatus(
  lastStatusEmailAt: string | null | undefined,
  agoraMs: number = Date.now(),
): boolean {
  if (!lastStatusEmailAt) return true;
  const ultimo = new Date(lastStatusEmailAt).getTime();
  if (Number.isNaN(ultimo)) return true;
  return agoraMs - ultimo >= COOLDOWN_EMAIL_STATUS_MS;
}

/**
 * Monta o payload de `sendNotification` (in-app + e-mail `it_ticket_resolved` quando aplicável).
 * E-mail só sai ao marcar como `resolved`, com e-mail válido e fora do cooldown de 5 min.
 */
export function montarAvisoStatusChamado({
  chamadoId,
  codigo,
  titulo,
  solicitanteId,
  solicitanteNome,
  solicitanteEmail,
  novoStatus,
  lastStatusEmailAt,
  resolucao,
  qtdAnexosResolucao = 0,
  agoraMs = Date.now(),
}: DadosAvisoStatusChamado): SendNotificationInput {
  const resolvido = novoStatus === 'resolved';
  const statusLabel = ROTULO_STATUS[novoStatus] ?? String(novoStatus);
  const textoResolucao = resolucao?.trim() ?? '';
  const enviarEmail =
    resolvido && Boolean(solicitanteEmail) && podeEnviarEmailStatus(lastStatusEmailAt, agoraMs);

  let content: string;
  if (resolvido && textoResolucao) {
    const trecho =
      textoResolucao.length > 140 ? `${textoResolucao.slice(0, 140).trimEnd()}…` : textoResolucao;
    content = `O chamado ${codigo} foi resolvido: ${trecho}`;
  } else if (resolvido) {
    content = `O chamado ${codigo} foi concluído e marcado como resolvido.`;
  } else {
    content = `O status do chamado ${codigo} mudou para ${statusLabel}.`;
  }

  const variables: Record<string, string> = {
    user_name: solicitanteNome || 'Usuário',
    ticket_code: codigo,
    ticket_title: titulo,
    status_label: statusLabel,
    action_url: itRequestUrl(chamadoId),
  };
  if (textoResolucao) {
    variables.resolution_block = blocoResolucaoEmail(textoResolucao, qtdAnexosResolucao);
  }

  return {
    userId: solicitanteId,
    title: resolvido ? 'Chamado de TI resolvido' : 'Status do chamado atualizado',
    content,
    module: 'IT',
    type: resolvido ? 'success' : novoStatus === 'cancelled' ? 'warning' : 'info',
    link: IT_REQUESTS_PATH,
    sendEmail: enviarEmail,
    emailData: enviarEmail
      ? {
          to: solicitanteEmail!,
          templateSlug: 'it_ticket_resolved',
          variables,
        }
      : undefined,
  };
}
