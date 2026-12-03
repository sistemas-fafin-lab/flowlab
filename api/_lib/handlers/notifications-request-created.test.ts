// Auditoria de segurança de 02/12/2026, S-19: o aviso ao estoque de uma solicitação
// nova só é disparado por quem a criou e logo depois da criação. Antes, qualquer
// usuário logado mandava o e-mail de qualquer solicitação, quantas vezes quisesse.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({ getSupabaseAdminClient: vi.fn() }));
vi.mock('../email.js', () => ({ sendTemplatedEmail: vi.fn(async () => ({ success: true })) }));

import { getSupabaseAdminClient } from '../supabase.js';
import { sendTemplatedEmail } from '../email.js';
import handler from './notifications-request-created.js';

const adminMock = getSupabaseAdminClient as ReturnType<typeof vi.fn>;
const enviarMock = sendTemplatedEmail as ReturnType<typeof vi.fn>;

const CRIADOR = 'user-criador';
const AGORA = new Date('2026-12-03T13:00:00Z');

function solicitacao(extra: Record<string, unknown> = {}) {
  return {
    type: 'SM',
    items: [{ productId: null, productName: 'Luva', quantity: 2 }],
    reason: 'Uso',
    priority: 'standard',
    requested_by: 'Maria',
    request_date: '2026-12-03',
    department: 'ATENDIMENTO',
    supplier_name: null,
    requested_by_user_id: CRIADOR,
    created_at: new Date(AGORA.getTime() - 60_000).toISOString(),
    ...extra,
  };
}

function prepararBanco(quemChama: string, linha: Record<string, unknown> | null) {
  adminMock.mockReturnValue({
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: quemChama } }, error: null })) },
    from: vi.fn(() => {
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.in = () => builder;
      builder.maybeSingle = async () => ({ data: linha, error: null });
      builder.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return builder;
    }),
  });
}

function chamar() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    setHeader() {
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(b: unknown) {
      this.body = b;
      return this;
    },
  };
  const req = { method: 'POST', body: { id: 'REQ1' }, headers: { authorization: 'Bearer tok' } } as unknown as VercelRequest;
  return handler(req, res as unknown as VercelResponse).then(() => res);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AGORA);
  process.env.REQUESTS_STOCK_ALERT_TO = 'estoque@lab.com';
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('POST /api/notifications/request-created', () => {
  it('quem criou a solicitação, logo depois de criar, avisa o estoque', async () => {
    prepararBanco(CRIADOR, solicitacao());

    const res = await chamar();

    expect(res.statusCode).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });

  it('outro usuário não dispara o aviso de uma solicitação alheia', async () => {
    prepararBanco('outro-usuario', solicitacao());

    const res = await chamar();

    expect(res.statusCode).toBe(403);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it('o criador não reenvia o aviso depois da janela da criação', async () => {
    prepararBanco(CRIADOR, solicitacao({ created_at: new Date(AGORA.getTime() - 60 * 60_000).toISOString() }));

    const res = await chamar();

    expect(res.statusCode).toBe(409);
    expect(enviarMock).not.toHaveBeenCalled();
  });
});
