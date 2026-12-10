import { describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ErroConferencia, erroDaRpc, fichaDosDados } from './conferencia.js';
import { criarAcaoGuias } from './handler.js';
import type { autorizarGuias } from './autorizacao.js';

function resposta() {
  const r = { statusCode: 0, corpo: undefined as unknown, headers: {} as Record<string, string> };
  const res = {
    setHeader: (k: string, v: string) => { r.headers[k] = v; },
    status(c: number) { r.statusCode = c; return res; },
    json(b: unknown) { r.corpo = b; return res; },
  };
  return { r, res: res as unknown as VercelResponse };
}

const req = (method: string, body: unknown = {}) =>
  ({ method, body, headers: { authorization: 'Bearer t' }, query: {} }) as unknown as VercelRequest;

const operador = { id: 'u1', nome: 'Raquel', permissoes: ['canConferirGuias'] };
const permitir = (async () => ({ ok: true, operador })) as unknown as typeof autorizarGuias;

describe('criarAcaoGuias', () => {
  it('recusa outro método', async () => {
    const { r, res } = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 't' }, async () => ({}), permitir)(req('GET'), res);
    expect(r.statusCode).toBe(405);
  });

  it('sem permissão devolve o status da autorização e não executa', async () => {
    const executar = vi.fn();
    const negar = (async () => ({ ok: false, status: 403, payload: { success: false, error: 'Sem permissão' } })) as unknown as typeof autorizarGuias;
    const { r, res } = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 't' }, executar, negar)(req('POST'), res);
    expect(r.statusCode).toBe(403);
    expect(executar).not.toHaveBeenCalled();
  });

  it('confere a chave pedida pela ação', async () => {
    const autorizar = vi.fn(permitir);
    const { res } = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canGerenciarGuias'], rotulo: 't' }, async () => ({}), autorizar as never)(req('POST'), res);
    expect(autorizar).toHaveBeenCalledWith('t', ['canGerenciarGuias']);
  });

  it('ErroConferencia vira o status dela; outro erro vira 500 genérico', async () => {
    const a = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 't' }, async () => { throw new ErroConferencia(409, 'mudou'); }, permitir)(req('POST'), a.res);
    expect(a.r).toMatchObject({ statusCode: 409, corpo: { success: false, error: 'mudou' } });
    const b = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 't' }, async () => { throw new Error('segredo do banco'); }, permitir)(req('POST'), b.res);
    expect(b.r).toMatchObject({ statusCode: 500, corpo: { success: false, error: 'Erro interno' } });
  });

  it('sucesso devolve success + resultado, com o operador da sessão', async () => {
    const { r, res } = resposta();
    await criarAcaoGuias({ metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 't' }, async ({ operador: o, corpo }) => ({ quem: o.id, corpo }), permitir)(req('POST', { a: 1 }), res);
    expect(r).toMatchObject({ statusCode: 200, corpo: { success: true, quem: 'u1', corpo: { a: 1 } } });
  });
});

describe('erroDaRpc', () => {
  it('traduz o SQLSTATE das RPCs guia_*', () => {
    expect(erroDaRpc({ code: 'PT409', message: 'mudou' })).toMatchObject({ status: 409, message: 'mudou' });
    expect(erroDaRpc({ code: '42501', message: 'x' }).status).toBe(403);
    expect(erroDaRpc({ code: 'P0002', message: 'x' }).status).toBe(404);
    expect(erroDaRpc({ code: '22023', message: 'Informe o motivo.' })).toMatchObject({ status: 422, message: 'Informe o motivo.' });
    expect(erroDaRpc({ code: 'XX000', message: 'detalhe interno' })).toMatchObject({ status: 500, message: 'Não foi possível gravar a conferência.' });
  });
});

describe('fichaDosDados (dadosRequisicao)', () => {
  it('lê fonte, convênio e paciente da ficha ao vivo', () => {
    expect(
      fichaDosDados('0085012345678', { IdRequisicao: '9', CodRequisicao: '0085012345678', NomPaciente: 'Fulano', IdFontePagadora: '1009', NomFontePagadora: 'CASSI', IdConvenio: 3, NomConvenio: '', IdLocalOrigem: '412', NomLocalOrigem: 'CLAFS' }),
    ).toEqual({ idRequisicao: 9, codRequisicao: '0085012345678', paciente: 'Fulano', idFontePagadora: 1009, fontePagadora: 'CASSI', idConvenio: 3, convenio: null, clinicaId: 412, clinica: 'CLAFS' });
  });
});
