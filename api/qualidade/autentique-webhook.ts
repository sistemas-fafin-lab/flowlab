/**
 * API Route: POST /api/qualidade/autentique-webhook
 *
 * Webhook do Autentique (eventos signature.accepted, signature.rejected e
 * document.finished, cadastrados no painel de desenvolvedor). Fica fora do
 * dispatcher /api/qualidade/[action] porque precisa do corpo cru: o HMAC-SHA256
 * do header X-Autentique-Signature é sobre os bytes recebidos, e o parser JSON
 * da Vercel os perderia (mesmo motivo de analises-clinicas/upload-documento.ts).
 *
 * O corpo só diz qual documento mudou: o estado vem sempre da API do
 * Autentique (sincronizarDocumento), e a aplicação no banco é idempotente,
 * porque o Autentique repete e entrega fora de ordem. Erro → 500, para ele
 * tentar de novo.
 *
 * Envs: AUTENTIQUE_WEBHOOK_SECRET, AUTENTIQUE_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../_lib/errors.js';
import { assinaturaWebhookValida, idDocumentoDoEvento } from '../_lib/qualidade/autentique.js';
import { sincronizarDocumento } from '../_lib/qualidade/ocorrenciaDocumentos.js';
import { getSupabaseAdminClient } from '../_lib/supabase.js';

export const config = { api: { bodyParser: false }, maxDuration: 60 };

const TAMANHO_MAX_BYTES = 1024 * 1024;

async function lerCorpoCru(req: VercelRequest, limite: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    total += b.length;
    if (total > limite) return null;
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, error: 'Use POST.' });
    return;
  }
  const segredo = process.env.AUTENTIQUE_WEBHOOK_SECRET;
  if (!segredo) {
    res.status(503).json({ success: false, error: 'Webhook do Autentique não configurado (AUTENTIQUE_WEBHOOK_SECRET).' });
    return;
  }
  const cru = await lerCorpoCru(req, TAMANHO_MAX_BYTES);
  if (!cru) {
    res.status(413).json({ success: false, error: 'Corpo grande demais.' });
    return;
  }
  const header = req.headers['x-autentique-signature'];
  if (!assinaturaWebhookValida(cru, Array.isArray(header) ? header[0] : header, segredo)) {
    res.status(401).json({ success: false, error: 'Não autorizado.' });
    return;
  }

  let corpo: unknown;
  try {
    corpo = JSON.parse(cru.toString('utf8'));
  } catch {
    res.status(400).json({ success: false, error: 'JSON inválido.' });
    return;
  }
  const documentoId = idDocumentoDoEvento(corpo);
  if (!documentoId) {
    res.status(200).json({ success: true, ignorado: 'evento sem documento' });
    return;
  }

  try {
    const r = await sincronizarDocumento(getSupabaseAdminClient(), documentoId);
    res.status(200).json({ success: true, ...r });
  } catch (e) {
    console.error(`[qualidade/autentique-webhook] documento ${documentoId}:`, describeError(e));
    res.status(500).json({ success: false, error: 'Falha ao aplicar o evento.' });
  }
}
