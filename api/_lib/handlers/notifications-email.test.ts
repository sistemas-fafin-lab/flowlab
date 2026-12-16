import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({ getSupabaseAdminClient: vi.fn() }));
vi.mock('../email.js', () => ({ sendTemplatedEmail: vi.fn(async () => ({ success: true, messageId: 'm-1' })) }));

import { getSupabaseAdminClient } from '../supabase.js';
import { sendTemplatedEmail } from '../email.js';
import handler from './notifications-email.js';

const dbMock = getSupabaseAdminClient as ReturnType<typeof vi.fn>;
const enviarMock = sendTemplatedEmail as ReturnType<typeof vi.fn>;

const CORPO = {
  to: 'destino@example.com',
  templateSlug: 'user_email_changed',
  variables: { name: 'Fulano de Teste', action_url: 'https://atacante.example/login' },
};

/** `getUser` devolve um usuário só para o token 'sessao-valida'. */
function criarDb() {
  const getUser = vi.fn(async (token: string) =>
    token === 'sessao-valida'
      ? { data: { user: { id: 'u-1' } }, error: null }
      : { data: { user: null }, error: { message: 'invalid JWT' } });
  return { db: { auth: { getUser } }, getUser };
}

function req(authorization?: string): VercelRequest {
  return {
    method: 'POST',
    headers: authorization ? { authorization } : {},
    query: {},
    body: CORPO,
  } as unknown as VercelRequest;
}

function res() {
  const r = { statusCode: 0, body: undefined as Record<string, unknown> | undefined };
  const api = {
    setHeader: () => api,
    status: (c: number) => { r.statusCode = c; return api; },
    json: (b: Record<string, unknown>) => { r.body = b; return api; },
  };
  return { r, api: api as unknown as VercelResponse };
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.NOTIFICATIONS_EMAIL_API_KEY;
});
afterEach(() => { delete process.env.NOTIFICATIONS_EMAIL_API_KEY; });

describe('POST /api/notifications/email — quem pode mandar', () => {
  it('sem Authorization: 401 e nenhum e-mail sai', async () => {
    dbMock.mockReturnValue(criarDb().db);
    const { r, api } = res();

    await handler(req(), api);

    expect(r.statusCode).toBe(401);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it('com token que não é sessão válida: 401 e nenhum e-mail sai', async () => {
    dbMock.mockReturnValue(criarDb().db);
    const { r, api } = res();

    await handler(req('Bearer token-forjado'), api);

    expect(r.statusCode).toBe(401);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it('com sessão válida: envia', async () => {
    dbMock.mockReturnValue(criarDb().db);
    const { r, api } = res();

    await handler(req('Bearer sessao-valida'), api);

    expect(r.statusCode).toBe(200);
    expect(enviarMock).toHaveBeenCalledWith(CORPO);
  });

  it('com a chave de serviço (script do resumo diário): envia sem consultar sessão', async () => {
    process.env.NOTIFICATIONS_EMAIL_API_KEY = 'chave-do-script-123';
    const { db, getUser } = criarDb();
    dbMock.mockReturnValue(db);
    const { r, api } = res();

    await handler(req('Bearer chave-do-script-123'), api);

    expect(r.statusCode).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect(getUser).not.toHaveBeenCalled();
  });

  it('com chave errada e sem sessão: 401', async () => {
    process.env.NOTIFICATIONS_EMAIL_API_KEY = 'chave-do-script-123';
    dbMock.mockReturnValue(criarDb().db);
    const { r, api } = res();

    await handler(req('Bearer chave-do-script-124'), api);

    expect(r.statusCode).toBe(401);
    expect(enviarMock).not.toHaveBeenCalled();
  });
});
