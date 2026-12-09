// Avisos por e-mail das Solicitações, enviados pela API. Nunca lançam: falha no envio
// não pode afetar a criação nem a rejeição.

import { supabase } from '../../../lib/supabase';

async function postarAviso(rota: string, requestId: string, acao: string): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return;

    const res = await fetch(`/api/notifications/${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: requestId }),
    });
    if (!res.ok) console.warn(`[notifications/${rota}] falha ao ${acao}:`, res.status);
  } catch (err) {
    console.warn(`[notifications/${rota}] falha ao ${acao}:`, err);
  }
}

/**
 * Avisa o estoque de uma SC/SM recém-criada. O servidor lê a solicitação pelo id e
 * resolve o destinatário (api/_lib/handlers/notifications-request-created.ts).
 */
export async function avisarEstoqueDaNovaSolicitacao(requestId: string | undefined): Promise<void> {
  if (!requestId) return;
  await postarAviso('request-created', requestId, 'avisar o estoque');
}

/** Avisa quem pediu de que a SC foi rejeitada, com o motivo (notifications-sc-rejected.ts). */
export async function avisarRejeicaoAQuemPediu(requestId: string): Promise<void> {
  await postarAviso('sc-rejected', requestId, 'avisar quem pediu da rejeição');
}
