// Auditoria de segurança de 02/12/2026, S-12: as imagens digitalizadas do legado
// (pedidos, guias, documentos com CPF) só saem para requisições que estão na foto de
// Glosas e Recursos (glosa_recurso_requisicoes), a mesma regra do card de detalhe.
// Antes, quem tinha a permissão da tela percorria qualquer IdRequisicao ou
// IdRequisicaoImagem sequencial e baixava as imagens de todos os pacientes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({
  getSupabaseAdminClient: vi.fn(),
  getSupabaseUserClient: vi.fn(),
}));
vi.mock('../faturamento/autorizacao.js', () => ({
  autorizarFaturamento: vi.fn(async () => null),
  tokenDoHeader: (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : null),
}));
vi.mock('../faturamento/bdLab/tarefasImagensRequisicao.js', () => ({
  listarImagensRequisicaoLegado: vi.fn(),
  buscarImagemRequisicaoLegado: vi.fn(),
}));
vi.mock('../faturamento/s3Aplis.js', () => ({
  s3AplisConfigurado: vi.fn(() => false),
  lerArquivoAplisS3: vi.fn(),
}));

import { getSupabaseUserClient } from '../supabase.js';
import {
  buscarImagemRequisicaoLegado,
  listarImagensRequisicaoLegado,
} from '../faturamento/bdLab/tarefasImagensRequisicao.js';
import handlerLista from './faturamento-imagens-legado.js';
import handlerArquivo from './faturamento-imagem-legado-arquivo.js';

const userClientMock = getSupabaseUserClient as ReturnType<typeof vi.fn>;
const listarMock = listarImagensRequisicaoLegado as ReturnType<typeof vi.fn>;
const buscarMock = buscarImagemRequisicaoLegado as ReturnType<typeof vi.fn>;

const NA_FOTO = 1001;
const FORA_DA_FOTO = 2002;

/** glosa_recurso_requisicoes com só a requisição NA_FOTO; erro opcional na leitura. */
function prepararFoto(erro: string | null = null) {
  userClientMock.mockReturnValue({
    from: vi.fn(() => {
      let id: unknown;
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = (_coluna: string, valor: unknown) => {
        id = valor;
        return builder;
      };
      builder.maybeSingle = async () =>
        erro
          ? { data: null, error: { message: erro } }
          : { data: id === NA_FOTO ? { id_requisicao: NA_FOTO } : null, error: null };
      return builder;
    }),
  });
}

function chamar(handler: (req: VercelRequest, res: VercelResponse) => Promise<void>, query: Record<string, string>) {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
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
    send(b: unknown) {
      this.body = b;
      return this;
    },
  };
  const req = { method: 'GET', query, headers: { authorization: 'Bearer tok' } } as unknown as VercelRequest;
  return handler(req, res as unknown as VercelResponse).then(() => res);
}

afterEach(() => vi.clearAllMocks());

describe('GET /api/faturamento/imagens-legado', () => {
  it('lista as imagens de uma requisição que está na foto de glosas', async () => {
    prepararFoto();
    listarMock.mockResolvedValue({ imagens: [{ id: 1, nomeArquivo: 'a', extensao: 'PNG', tipo: 10, data: null, disponivel: true }] });

    const res = await chamar(handlerLista, { idRequisicao: String(NA_FOTO) });

    expect(res.statusCode).toBe(200);
    expect(listarMock).toHaveBeenCalledWith(NA_FOTO);
  });

  it('recusa requisição fora da foto de glosas, sem consultar o legado', async () => {
    prepararFoto();
    listarMock.mockResolvedValue({ imagens: [{ id: 9, nomeArquivo: 'cpf', extensao: 'PDF', tipo: 3, data: null, disponivel: true }] });

    const res = await chamar(handlerLista, { idRequisicao: String(FORA_DA_FOTO) });

    expect(res.statusCode).toBe(404);
    expect(listarMock).not.toHaveBeenCalled();
  });

  it('falha fechada quando a foto não pode ser lida', async () => {
    prepararFoto('boom');

    const res = await chamar(handlerLista, { idRequisicao: String(NA_FOTO) });

    expect(res.statusCode).toBe(502);
    expect(listarMock).not.toHaveBeenCalled();
  });
});

describe('GET /api/faturamento/imagem-legado-arquivo', () => {
  const bytes = Buffer.from('conteudo');

  it('entrega a imagem de uma requisição que está na foto de glosas', async () => {
    prepararFoto();
    buscarMock.mockResolvedValue({ arquivo: { bytes, extensao: 'PNG', nomeArquivo: 'img', idRequisicao: NA_FOTO } });

    const res = await chamar(handlerArquivo, { id: '50' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(bytes);
  });

  it('não entrega imagem de requisição fora da foto de glosas (id sequencial)', async () => {
    prepararFoto();
    buscarMock.mockResolvedValue({ arquivo: { bytes, extensao: 'PDF', nomeArquivo: 'doc', idRequisicao: FORA_DA_FOTO } });

    const res = await chamar(handlerArquivo, { id: '51' });

    expect(res.statusCode).toBe(404);
    expect(res.body).not.toBe(bytes);
  });

  it('falha fechada quando a foto não pode ser lida', async () => {
    prepararFoto('boom');
    buscarMock.mockResolvedValue({ arquivo: { bytes, extensao: 'PNG', nomeArquivo: 'img', idRequisicao: NA_FOTO } });

    const res = await chamar(handlerArquivo, { id: '50' });

    expect(res.statusCode).toBe(502);
    expect(res.body).not.toBe(bytes);
  });
});
