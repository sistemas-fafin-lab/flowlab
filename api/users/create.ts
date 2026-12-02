/**
 * API Route: POST /api/users/create
 *
 * Vercel Serverless Function — Cadastro de novo usuário operado por um admin
 * com permissão `canManageUsers`. Cria a conta de acesso (Supabase Auth),
 * completa o perfil (o trigger cria o colaborador do RH) e envia um e-mail de
 * boas-vindas com a senha temporária e o convite do Slack.
 *
 * Com o bloco `aplis` no corpo, cria também o usuário do apLIS copiando o acesso
 * de um usuário-modelo (`modo`: 'criar' | 'previa' | 'somente_aplis'; ver
 * api/_lib/createUser.ts e api/_lib/aplisSite/criarUsuarioAplis.ts).
 *
 * Autorização: header `Authorization: Bearer <access_token>` da sessão do admin.
 *
 * Variáveis de ambiente: ver api/_lib/createUser.ts e email.ts. Para o apLIS:
 * APLIS_BASE_URL, APLIS_USUARIO e APLIS_SENHA (site; a conta precisa de
 * apl_cad_usuario e apl_cad_usuario_I no apLIS) e DB_HOST/DB_PORT/DB_USER/
 * DB_PASSWORD/DB_NAME (backup MySQL, só leitura, para ler o modelo).
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createUserFlow } from '../_lib/createUser.js';
import { describeError } from '../_lib/errors.js';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, error: 'Método não permitido' });
    return;
  }

  const authHeader = req.headers.authorization ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  try {
    const { status, payload } = await createUserFlow(token, req.body ?? {});
    res.status(status).json(payload);
  } catch (err) {
    console.error('[users/create] Falha inesperada:', describeError(err));
    res.status(500).json({ success: false, error: 'Erro interno ao cadastrar usuário.' });
  }
}
