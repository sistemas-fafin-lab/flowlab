// Auditoria de segurança de 02/12/2026, S-15: o nome do paciente só sai do LIS para
// códigos de requisição que estão na tabela da tela (qa_requisicoes, qa_cortesias,
// qa_ihq_solicitacoes), como buscar-pii-ihq já fazia. Antes, quem tinha
// canViewQualidade mandava até 500 códigos quaisquer por chamada e recebia o nome
// de cada paciente do LIS inteiro.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

vi.mock('../supabase.js', () => ({
  getSupabaseAdminClient: vi.fn(),
  getSupabaseUserClient: vi.fn(),
}));
vi.mock('../qualidade/autorizacao.js', () => ({
  autorizarQualidade: vi.fn(async () => null),
  tokenDoHeader: (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : null),
}));
vi.mock('../qualidade/bdLabQualidade.js', () => ({
  buscarNomesPacientesPorRequisicoesLis: vi.fn(),
  buscarCodPacientePorRequisicaoLis: vi.fn(),
  buscarCandidatasVinculoIhqLis: vi.fn(),
  ehErroConsulta: (r: unknown) => typeof r === 'object' && r !== null && 'erro' in r,
}));

import { getSupabaseAdminClient, getSupabaseUserClient } from '../supabase.js';
import {
  buscarCandidatasVinculoIhqLis,
  buscarCodPacientePorRequisicaoLis,
  buscarNomesPacientesPorRequisicoesLis,
} from '../qualidade/bdLabQualidade.js';
import handlerRequisicoes from './qualidade-buscar-pii-requisicoes.js';
import handlerCortesias from './qualidade-buscar-pii-cortesias.js';
import handlerDetalheIhq from './qualidade-buscar-detalhe-ihq.js';

const userClientMock = getSupabaseUserClient as ReturnType<typeof vi.fn>;
const adminClientMock = getSupabaseAdminClient as ReturnType<typeof vi.fn>;
const nomesMock = buscarNomesPacientesPorRequisicoesLis as ReturnType<typeof vi.fn>;
const codPacienteMock = buscarCodPacientePorRequisicaoLis as ReturnType<typeof vi.fn>;
const candidatasMock = buscarCandidatasVinculoIhqLis as ReturnType<typeof vi.fn>;

type Linha = Record<string, unknown>;

/** Cliente do usuário com as tabelas dadas; `.in`/`.eq` filtram, `erroEm` falha a leitura. */
function prepararTabelas(tabelas: Record<string, Linha[]>, erroEm?: string) {
  userClientMock.mockReturnValue({
    from: vi.fn((tabela: string) => {
      let linhas = tabelas[tabela] ?? [];
      const erro = tabela === erroEm ? { message: 'boom' } : null;
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.in = (coluna: string, valores: unknown[]) => {
        linhas = linhas.filter((l) => valores.includes(l[coluna]));
        return builder;
      };
      builder.eq = (coluna: string, valor: unknown) => {
        linhas = linhas.filter((l) => l[coluna] === valor);
        return builder;
      };
      builder.maybeSingle = async () => ({ data: erro ? null : (linhas[0] ?? null), error: erro });
      builder.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve({ data: erro ? null : linhas, error: erro }).then(ok, falha);
      return builder;
    }),
  });
  // qa_parametros do detalhe de IHQ (janela de vínculo): sem linha, vale o padrão.
  adminClientMock.mockReturnValue({
    from: vi.fn(() => {
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.maybeSingle = async () => ({ data: null, error: null });
      return builder;
    }),
  });
}

function chamar(handler: (req: VercelRequest, res: VercelResponse) => Promise<void>, body: unknown) {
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
  const req = { method: 'POST', body, headers: { authorization: 'Bearer tok' } } as unknown as VercelRequest;
  return handler(req, res as unknown as VercelResponse).then(() => res as { statusCode: number; body: { success: boolean; data?: unknown } });
}

/** O LIS devolve nome para qualquer código pedido: é o handler que precisa filtrar. */
function lisResponde() {
  nomesMock.mockImplementation(async (codigos: string[]) => ({
    nomes: Object.fromEntries(codigos.map((c) => [c, `Paciente ${c}`])),
  }));
}

afterEach(() => vi.clearAllMocks());

describe.each([
  ['buscar-pii-requisicoes', handlerRequisicoes, 'qa_requisicoes'],
  ['buscar-pii-cortesias', handlerCortesias, 'qa_cortesias'],
] as const)('%s', (_nome, handler, tabela) => {
  it('devolve o nome só dos códigos que estão na tabela da tela', async () => {
    prepararTabelas({ [tabela]: [{ cod_requisicao: 'R1' }, { cod_requisicao: 'R2' }] });
    lisResponde();

    const res = await chamar(handler, { codigosRequisicao: ['R1', 'R2', 'ALHEIO'] });

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual({ R1: 'Paciente R1', R2: 'Paciente R2' });
    expect(nomesMock).toHaveBeenCalledWith(['R1', 'R2']);
  });

  it('não consulta o LIS quando nenhum código está na tabela', async () => {
    prepararTabelas({ [tabela]: [{ cod_requisicao: 'R1' }] });
    lisResponde();

    const res = await chamar(handler, { codigosRequisicao: ['ALHEIO-1', 'ALHEIO-2'] });

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual({});
    expect(nomesMock).not.toHaveBeenCalled();
  });

  it('falha fechada quando a tabela não pode ser lida', async () => {
    prepararTabelas({ [tabela]: [{ cod_requisicao: 'R1' }] }, tabela);
    lisResponde();

    const res = await chamar(handler, { codigosRequisicao: ['R1'] });

    expect(res.statusCode).toBe(502);
    expect(nomesMock).not.toHaveBeenCalled();
  });
});

describe('buscar-detalhe-ihq', () => {
  const LINHA = { id: 'ihq-1', cod_requisicao_ihq: 'IHQ1', dta_admissao: '2026-11-10' };

  it('usa o código e a data da própria linha de qa_ihq_solicitacoes', async () => {
    prepararTabelas({ qa_ihq_solicitacoes: [LINHA] });
    lisResponde();
    codPacienteMock.mockResolvedValue({ codPaciente: 77 });
    candidatasMock.mockResolvedValue({ candidatas: [] });

    const res = await chamar(handlerDetalheIhq, { id: 'ihq-1', codRequisicaoIhq: 'ALHEIO', dtaAdmissao: '2020-01-01' });

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toMatchObject({ nomePacienteLis: 'Paciente IHQ1' });
    expect(nomesMock).toHaveBeenCalledWith(['IHQ1']);
    expect(candidatasMock).toHaveBeenCalledWith(77, '2026-11-10', 'IHQ1', expect.any(Number));
  });

  it('recusa id que não está em qa_ihq_solicitacoes, sem consultar o LIS', async () => {
    prepararTabelas({ qa_ihq_solicitacoes: [LINHA] });
    lisResponde();

    const res = await chamar(handlerDetalheIhq, { id: 'outro', codRequisicaoIhq: 'ALHEIO', dtaAdmissao: '2026-11-10' });

    expect(res.statusCode).toBe(404);
    expect(nomesMock).not.toHaveBeenCalled();
  });

  it('recusa chamada sem id', async () => {
    prepararTabelas({ qa_ihq_solicitacoes: [LINHA] });
    lisResponde();

    const res = await chamar(handlerDetalheIhq, { codRequisicaoIhq: 'ALHEIO', dtaAdmissao: '2026-11-10' });

    expect(res.statusCode).toBe(400);
    expect(nomesMock).not.toHaveBeenCalled();
  });
});
