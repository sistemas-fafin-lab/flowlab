/**
 * API Route: POST /api/notifications/email
 *
 * Envio de email via SMTP (nodemailer) com suporte a templates dinâmicos
 * armazenados no Supabase. Servido pelo dispatcher api/notifications/[action].ts.
 *
 * Variáveis de ambiente necessárias:
 *   SMTP_HOST                → ex: smtp.gmail.com
 *   SMTP_PORT                → ex: 587
 *   SMTP_USER                → ex: no-reply@empresa.com
 *   SMTP_PASS                → senha / app password
 *   SMTP_FROM                → ex: "Sistema FlowLab <no-reply@empresa.com>"
 *   SUPABASE_URL             → URL do projeto Supabase
 *   SUPABASE_SERVICE_ROLE_KEY → chave de service role (nunca expor no cliente)
 *   NOTIFICATIONS_EMAIL_API_KEY → opcional; chave dos scripts de servidor
 *                                 (tools/quotation-approval-digest)
 *
 * Autorização: `Authorization: Bearer <token>`, em que o token é a sessão do
 * usuário (SPA) ou a NOTIFICATIONS_EMAIL_API_KEY (scripts). Sem isso a rota era
 * um relay aberto: qualquer pessoa mandava e-mail pelo SMTP do laboratório para
 * qualquer endereço, com o link que quisesse.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sendTemplatedEmail } from '../email.js';
import { getSupabaseAdminClient } from '../supabase.js';
import { isBearerApiKeyValid } from '../bearerAuth.js';

const CHAVE_SCRIPTS = 'NOTIFICATIONS_EMAIL_API_KEY';

async function chamadorAutorizado(req: VercelRequest): Promise<boolean> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return false;

  if (process.env[CHAVE_SCRIPTS] && isBearerApiKeyValid(req, CHAVE_SCRIPTS)) return true;

  const { data, error } = await getSupabaseAdminClient().auth.getUser(token);
  return !error && !!data?.user;
}

interface EmailRequestBody {
  to: string;
  templateSlug: string;
  variables: Record<string, string>;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  // Só aceita POST
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, error: 'Método não permitido' });
    return;
  }

  let autorizado: boolean;
  try {
    autorizado = await chamadorAutorizado(req);
  } catch {
    autorizado = false;
  }
  if (!autorizado) {
    res.status(401).json({ success: false, error: 'Não autorizado' });
    return;
  }

  const { to, templateSlug, variables } = (req.body ?? {}) as Partial<EmailRequestBody>;

  // Validação de entrada
  if (!to || !templateSlug || !variables) {
    res.status(400).json({
      success: false,
      error: 'Campos obrigatórios ausentes: to, templateSlug, variables',
    });
    return;
  }

  if (typeof variables !== 'object' || Array.isArray(variables)) {
    res.status(400).json({ success: false, error: 'O campo variables deve ser um objeto chave-valor' });
    return;
  }

  const result = await sendTemplatedEmail({ to, templateSlug, variables });

  if (result.success) {
    res.status(200).json({ success: true, messageId: result.messageId });
    return;
  }

  const status =
    result.errorCode === 'invalid_email' ? 400 :
    result.errorCode === 'template_not_found' ? 404 : 500;

  res.status(status).json({ success: false, error: result.error });
}
