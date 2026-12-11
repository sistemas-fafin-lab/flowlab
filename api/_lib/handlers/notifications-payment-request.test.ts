import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({ getSupabaseAdminClient: vi.fn() }));
vi.mock('../email.js', () => ({ sendTemplatedEmail: vi.fn() }));

import { getSupabaseAdminClient } from '../supabase.js';
import { sendTemplatedEmail } from '../email.js';
import handler from './notifications-payment-request.js';

const getSupabaseAdminClientMock = getSupabaseAdminClient as ReturnType<typeof vi.fn>;
const sendTemplatedEmailMock = sendTemplatedEmail as ReturnType<typeof vi.fn>;

type Linha = Record<string, unknown>;
type Resultado = { data: unknown; error: { code?: string; message: string } | null };

interface Banco {
  payment_requests: Linha[];
  user_profiles: Linha[];
  custom_roles: Linha[];
  /** Erro devolvido por qualquer leitura de custom_roles (falha do banco). */
  erroEmCargos?: { message: string };
}

type Tabela = Exclude<keyof Banco, 'erroEmCargos'>;

/**
 * Banco falso com o que o handler lê e grava. `contains` em `custom_roles.permissions`
 * se comporta como o PostgREST com uma coluna jsonb: aceita o valor em JSON (string) e
 * recusa o literal de array do Postgres, que é o que o supabase-js gera para um array JS.
 */
function criarBanco(banco: Banco) {
  const gravados: { tabela: string; linhas: Linha[] }[] = [];

  function consulta(tabela: Tabela) {
    const filtros: ((l: Linha) => boolean)[] = [];
    let erro: Resultado['error'] = null;
    const resolver = (): Resultado => {
      if (erro) return { data: null, error: erro };
      if (tabela === 'custom_roles' && banco.erroEmCargos) return { data: null, error: banco.erroEmCargos };
      const linhas = banco[tabela].filter((l) => filtros.every((f) => f(l)));
      return { data: linhas, error: null };
    };
    const builder = {
      select: () => builder,
      eq: (col: string, v: unknown) => (filtros.push((l) => l[col] === v), builder),
      in: (col: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[col])), builder),
      is: (col: string, v: unknown) => (filtros.push((l) => (l[col] ?? null) === v), builder),
      contains: (col: string, valor: unknown) => {
        if (typeof valor !== 'string') {
          erro = { code: '22P02', message: 'invalid input syntax for type json' };
          return builder;
        }
        const procuradas = JSON.parse(valor) as unknown[];
        filtros.push((l) => procuradas.every((p) => (l[col] as unknown[]).includes(p)));
        return builder;
      },
      maybeSingle: async () => {
        const r = resolver();
        return { data: r.error ? null : ((r.data as Linha[])[0] ?? null), error: r.error };
      },
      then: (ok: (r: Resultado) => unknown, falha?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, falha),
    };
    return builder;
  }

  const cliente = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'autorizador-1' } }, error: null })) },
    from: vi.fn((tabela: string) => {
      if (tabela === 'user_notifications') {
        return {
          insert: async (linhas: Linha[]) => {
            gravados.push({ tabela, linhas });
            return { error: null };
          },
        };
      }
      return consulta(tabela as Tabela);
    }),
  };
  getSupabaseAdminClientMock.mockReturnValue(cliente);
  return { sinos: () => gravados.flatMap((g) => g.linhas) };
}

function criarReq(body: Linha): VercelRequest {
  return { method: 'POST', headers: { authorization: 'Bearer token-teste' }, body } as unknown as VercelRequest;
}

function criarRes() {
  const res = {
    statusCode: undefined as number | undefined,
    body: undefined as Linha | undefined,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(corpo: Linha) {
      res.body = corpo;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return res;
}

const AGORA = new Date('2026-12-11T15:00:00.000Z');

// Pedido que o autorizador acabou de autorizar: vai para o Financeiro (status pending).
const pedidoAutorizado: Linha = {
  id: 'pedido-1',
  codigo: 'PED-11/12/2026-001',
  codigo_compacto: '111226001',
  fornecedor: 'ACME',
  valor_total: 150,
  tipo_solicitacao: 'PAGAMENTO',
  forma_pagamento: 'PIX',
  data_pagamento: '2026-12-15',
  department: 'TI',
  solicitado_por: 'Ana',
  solicitante_id: 'solicitante-1',
  email_usuario: 'ana@exemplo.com',
  autorizado_por: 'Bruno',
  autorizado_por_id: 'autorizador-1',
  descricao_detalhada: 'Compra',
  status: 'pending',
  rejection_reason: null,
  rejeitado_por: null,
  created_at: '2026-12-11T14:00:00.000Z',
  updated_at: '2026-12-11T14:59:00.000Z',
  autorizado_em: '2026-12-11T14:59:00.000Z',
};

const pessoas: Linha[] = [
  { id: 'solicitante-1', email: 'ana@exemplo.com', custom_role_id: 'cargo-comum' },
  { id: 'financeiro-1', email: 'carla@exemplo.com', custom_role_id: 'cargo-financeiro' },
  { id: 'financeiro-2', email: 'davi@exemplo.com', custom_role_id: 'cargo-financeiro' },
  { id: 'outro-1', email: 'eva@exemplo.com', custom_role_id: 'cargo-comum' },
];

const cargos: Linha[] = [
  { id: 'cargo-financeiro', permissions: ['canViewPayments', 'canApprovePayments'] },
  { id: 'cargo-comum', permissions: ['canViewPayments'] },
];

describe('POST /api/notifications/payment-request, evento decidido', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    sendTemplatedEmailMock.mockResolvedValue({ success: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sendTemplatedEmailMock.mockReset();
  });

  it('autorizado: avisa por e-mail e no sino quem pediu e quem aprova pagamentos', async () => {
    const banco = criarBanco({ payment_requests: [pedidoAutorizado], user_profiles: pessoas, custom_roles: cargos });
    const res = criarRes();

    await handler(criarReq({ id: 'pedido-1', evento: 'decidido' }), res as unknown as VercelResponse);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, sent: 3 });
    const emails = sendTemplatedEmailMock.mock.calls.map(([e]) => [e.to, e.templateSlug]);
    expect(emails).toEqual([
      ['ana@exemplo.com', 'payment_authorized'],
      ['carla@exemplo.com', 'payment_ready_for_approval'],
      ['davi@exemplo.com', 'payment_ready_for_approval'],
    ]);
    expect(banco.sinos().map((s) => [s.user_id, s.title])).toEqual([
      ['solicitante-1', 'Pedido de pagamento autorizado'],
      ['financeiro-1', 'Pedido de pagamento para aprovar'],
      ['financeiro-2', 'Pedido de pagamento para aprovar'],
    ]);
  });

  it('se não dá para achar quem aprova, quem pediu ainda recebe e-mail e sino, e a resposta é 500', async () => {
    const banco = criarBanco({
      payment_requests: [pedidoAutorizado],
      user_profiles: pessoas,
      custom_roles: cargos,
      erroEmCargos: { message: 'connection reset' },
    });
    const res = criarRes();

    await handler(criarReq({ id: 'pedido-1', evento: 'decidido' }), res as unknown as VercelResponse);

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false, sent: 1, failed: 1 });
    expect(sendTemplatedEmailMock.mock.calls.map(([e]) => e.to)).toEqual(['ana@exemplo.com']);
    expect(banco.sinos().map((s) => [s.user_id, s.title])).toEqual([
      ['solicitante-1', 'Pedido de pagamento autorizado'],
    ]);
  });

});

describe('POST /api/notifications/payment-request, evento criado', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    sendTemplatedEmailMock.mockResolvedValue({ success: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sendTemplatedEmailMock.mockReset();
  });

  it('pedido que já nasce autorizado (quem pede é o autorizador) avisa quem aprova pagamentos', async () => {
    // O gestor autorizador pede para o próprio departamento: o pedido nasce pending.
    const pedido = {
      ...pedidoAutorizado,
      solicitante_id: 'autorizador-1',
      autorizado_em: null,
      created_at: '2026-12-11T14:59:00.000Z',
    };
    const banco = criarBanco({ payment_requests: [pedido], user_profiles: pessoas, custom_roles: cargos });
    const res = criarRes();

    await handler(criarReq({ id: 'pedido-1', evento: 'criado' }), res as unknown as VercelResponse);

    expect(res.statusCode).toBe(200);
    expect(sendTemplatedEmailMock.mock.calls.map(([e]) => [e.to, e.templateSlug])).toEqual([
      ['carla@exemplo.com', 'payment_ready_for_approval'],
      ['davi@exemplo.com', 'payment_ready_for_approval'],
    ]);
    expect(banco.sinos().map((s) => s.user_id)).toEqual(['financeiro-1', 'financeiro-2']);
  });
});
