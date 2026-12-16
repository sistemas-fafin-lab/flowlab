import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({ getSupabaseAdminClient: vi.fn() }));
vi.mock('./autentique.js', async (original) => ({
  ...(await original<typeof import('./autentique.js')>()),
  buscarDocumento: vi.fn(),
  baixarPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  apagarDocumento: vi.fn(async () => undefined),
  criarDocumento: vi.fn(),
}));

import { getSupabaseAdminClient } from '../supabase.js';
import { apagarDocumento, baixarPdf, buscarDocumento, criarDocumento } from './autentique.js';
import { gerarDocumento } from './ocorrenciaDocumentos.js';
import handler from '../../qualidade/autentique-webhook.js';

const SEGREDO = 'segredo-teste';

function banco(aplicar: Record<string, unknown>) {
  const rpc = vi.fn(async (nome: string) => (nome === 'qa_oc_aplicar_documento' ? { data: aplicar, error: null } : { data: null, error: null }));
  const upload = vi.fn(async () => ({ error: null }));
  return { rpc, upload, db: { rpc, storage: { from: () => ({ upload }) } } };
}

function pedir(corpo: string, assinatura?: string) {
  const req = {
    method: 'POST',
    headers: assinatura === undefined ? {} : { 'x-autentique-signature': assinatura },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(corpo);
    },
  } as unknown as VercelRequest;
  const res = { statusCode: 0, body: null as unknown, setHeader: vi.fn() } as unknown as VercelResponse & { statusCode: number; body: unknown };
  res.status = vi.fn((s: number) => { res.statusCode = s; return res; }) as never;
  res.json = vi.fn((b: unknown) => { res.body = b; return res; }) as never;
  return { req, res };
}

const assinar = (corpo: string) => createHmac('sha256', SEGREDO).update(corpo).digest('hex');
const evento = JSON.stringify({ event: { id: 'ev1', type: 'signature.accepted', data: { document: 'doc-1', public_id: 'sig-1' } } });

describe('webhook do Autentique', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTENTIQUE_WEBHOOK_SECRET = SEGREDO;
  });

  it('assinatura inválida: 401 e não toca em nada', async () => {
    const { req, res } = pedir(evento, assinar(evento + ' '));
    await handler(req, res);
    expect(res.statusCode).toBe(401);
    expect(buscarDocumento).not.toHaveBeenCalled();
  });

  it('evento válido relê o documento na API, aplica e guarda o PDF assinado', async () => {
    const b = banco({ ignorado: false, registro_id: 'r1', documento_id: 'd1', status: 'assinado', precisa_pdf: true });
    vi.mocked(getSupabaseAdminClient).mockReturnValue(b.db as never);
    vi.mocked(buscarDocumento).mockResolvedValue({
      id: 'doc-1',
      urlPdfAssinado: 'https://autentique.test/assinado.pdf',
      assinaturas: [{ publicId: 'sig-1', email: 'fernanda@lab.test', link: null, assinadoEm: '2026-12-14T10:00:00Z', recusadoEm: null, motivo: null }],
    });
    const { req, res } = pedir(evento, assinar(evento));
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(buscarDocumento).toHaveBeenCalledWith('doc-1');
    expect(b.rpc).toHaveBeenCalledWith('qa_oc_aplicar_documento', {
      p_autentique_id: 'doc-1',
      p_signatarios: [{ public_id: 'sig-1', email: 'fernanda@lab.test', assinado_em: '2026-12-14T10:00:00Z', recusado_em: null, motivo: null }],
    });
    expect(baixarPdf).toHaveBeenCalledWith('https://autentique.test/assinado.pdf');
    expect(b.upload).toHaveBeenCalledWith('r1/assinados/d1.pdf', expect.any(Uint8Array), { contentType: 'application/pdf', upsert: true });
    expect(b.rpc).toHaveBeenCalledWith('qa_oc_gravar_pdf_assinado', { p_documento_id: 'd1', p_caminho: 'r1/assinados/d1.pdf' });
  });

  it('evento repetido de documento já com PDF não baixa de novo', async () => {
    const b = banco({ ignorado: false, registro_id: 'r1', documento_id: 'd1', status: 'assinado', precisa_pdf: false });
    vi.mocked(getSupabaseAdminClient).mockReturnValue(b.db as never);
    vi.mocked(buscarDocumento).mockResolvedValue({ id: 'doc-1', urlPdfAssinado: 'https://autentique.test/assinado.pdf', assinaturas: [] });
    const { req, res } = pedir(evento, assinar(evento));
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(baixarPdf).not.toHaveBeenCalled();
  });

  it('evento sem documento é ignorado com 200', async () => {
    const outro = JSON.stringify({ event: { type: 'member.created', data: {} } });
    const { req, res } = pedir(outro, assinar(outro));
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(buscarDocumento).not.toHaveBeenCalled();
  });
});

describe('gerar documento', () => {
  it('apaga no Autentique quando o banco recusa o registro (já foi e-mail aos signatários)', async () => {
    const preparo = {
      registro_id: 'r1', envolvido_id: 'e1', numero: 'OC-2026-0001', data_fato: null, motivo_nome: null, descricao: null,
      orientacao: null, supervisor_nome: 'Ana', colaborador_nome: 'Fernanda', manifestacao: 'Ok.',
      signatarios: [
        { papel: 'colaborador', user_profile_id: 'u1', nome: 'Fernanda', email: 'fernanda@lab.test' },
        { papel: 'supervisor', user_profile_id: 'u2', nome: 'Ana', email: 'ana@lab.test' },
      ],
    };
    const usuario = { rpc: vi.fn(async () => ({ data: preparo, error: null })) };
    const admin = { rpc: vi.fn(async () => ({ data: null, error: { code: '55000', message: 'Já existe um termo em andamento para este colaborador.' } })) };
    vi.mocked(criarDocumento).mockResolvedValue({
      id: 'doc-novo',
      urlPdfAssinado: null,
      assinaturas: [
        { publicId: 'p1', email: 'fernanda@lab.test', link: 'https://assina.ae/1', assinadoEm: null, recusadoEm: null, motivo: null },
        { publicId: 'p2', email: 'ana@lab.test', link: 'https://assina.ae/2', assinadoEm: null, recusadoEm: null, motivo: null },
      ],
    });
    await expect(gerarDocumento(usuario as never, admin as never, 'u1', 'termo_ciencia', 'r1', null)).rejects.toMatchObject({ status: 409 });
    expect(apagarDocumento).toHaveBeenCalledWith('doc-novo');
    expect(vi.mocked(criarDocumento).mock.calls[0][0]).toMatchObject({ emails: ['fernanda@lab.test', 'ana@lab.test'], ordenado: true });
    expect((admin.rpc.mock.calls[0] as unknown[])[1]).toMatchObject({
      p_tipo: 'termo_ciencia', p_manifestacao: 'Ok.',
      p_signatarios: [expect.objectContaining({ public_id: 'p1', link: 'https://assina.ae/1' }), expect.objectContaining({ public_id: 'p2' })],
    });
  });

  it('documento em andamento: devolve o link sem criar outro', async () => {
    vi.mocked(criarDocumento).mockClear();
    const usuario = { rpc: vi.fn(async () => ({ data: { documento_id: 'd1', link: 'https://assina.ae/1' }, error: null })) };
    expect(await gerarDocumento(usuario as never, {} as never, 'u1', 'termo_ciencia', 'r1', null)).toEqual({ link: 'https://assina.ae/1' });
    expect(criarDocumento).not.toHaveBeenCalled();
  });
});
