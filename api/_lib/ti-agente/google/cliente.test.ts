import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErroGoogle, configGoogle, criarClienteGoogle, esquecerTokens, montarAssercao } from './cliente.js';

// Chave gerada só para o teste.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CHAVE = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const CFG = { email: 'eva@projeto.iam.gserviceaccount.com', chave: CHAVE, conta: 'ti@lab.com.br' };
const AGORA = Date.parse('2026-12-01T17:00:00Z');

const decodificar = (parte: string) => JSON.parse(Buffer.from(parte.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
const resposta = (status: number, corpo: unknown) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status });

beforeEach(() => esquecerTokens());

describe('configGoogle', () => {
  it('precisa das três variáveis; a chave aceita \\n escapado', () => {
    expect(configGoogle({ GOOGLE_SA_CLIENT_EMAIL: 'x', GOOGLE_SA_PRIVATE_KEY: 'y' })).toBeNull();
    expect(configGoogle({ GOOGLE_SA_CLIENT_EMAIL: ' sa@x ', GOOGLE_SA_PRIVATE_KEY: 'a\\nb', GOOGLE_EVA_CONTA: ' TI@Lab.com.br ' }))
      .toEqual({ email: 'sa@x', chave: 'a\nb', conta: 'ti@lab.com.br' });
  });
});

describe('montarAssercao', () => {
  it('assina o JWT da conta de serviço (RS256) agindo como a pessoa, por 1 h', () => {
    const jwt = montarAssercao(CFG, 'ana@lab.com.br', 'https://www.googleapis.com/auth/calendar.events', AGORA);
    const [cabeca, corpo, assinatura] = jwt.split('.');
    expect(decodificar(cabeca)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decodificar(corpo)).toEqual({
      iss: CFG.email, sub: 'ana@lab.com.br', scope: 'https://www.googleapis.com/auth/calendar.events',
      aud: 'https://oauth2.googleapis.com/token', iat: AGORA / 1000, exp: AGORA / 1000 + 3600,
    });
    const ok = createVerify('RSA-SHA256').update(`${cabeca}.${corpo}`).verify(publicKey, Buffer.from(assinatura.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    expect(ok).toBe(true);
  });
});

describe('criarClienteGoogle', () => {
  it('troca o JWT por token e guarda até perto de vencer', async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2')) {
        expect(String(init?.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
        return resposta(200, { access_token: 'tok-1', expires_in: 3600 });
      }
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
      return resposta(200, { items: [] });
    });
    const g = criarClienteGoogle(CFG, { fetch: f as unknown as typeof fetch, agora: () => AGORA });
    await g.chamar('agenda', 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
    await g.chamar('agenda', 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
    expect(f.mock.calls.filter(([u]) => String(u).includes('oauth2'))).toHaveLength(1);
  });

  it('um token por pessoa e escopo', async () => {
    const f = vi.fn(async (url: string) => (url.includes('oauth2') ? resposta(200, { access_token: 't' }) : resposta(200, {})));
    const g = criarClienteGoogle(CFG, { fetch: f as unknown as typeof fetch, agora: () => AGORA });
    await g.chamar('agenda', 'https://x/1');
    await g.chamar('agenda', 'https://x/2', { como: 'Ana@Lab.com.br' });
    await g.chamar('gmail', 'https://x/3');
    expect(f.mock.calls.filter(([u]) => String(u).includes('oauth2'))).toHaveLength(3);
  });

  it('erro do token e da API viram ErroGoogle com a mensagem do Google', async () => {
    const semDelegacao = vi.fn(async () => resposta(401, { error: 'unauthorized_client', error_description: 'Client is unauthorized to retrieve access tokens using this method' }));
    const g1 = criarClienteGoogle(CFG, { fetch: semDelegacao as unknown as typeof fetch, agora: () => AGORA });
    await expect(g1.chamar('gmail', 'https://x')).rejects.toThrow('unauthorized_client: Client is unauthorized to retrieve access tokens using this method (ti@lab.com.br)');

    const apiDesligada = vi.fn(async (url: string) => (url.includes('oauth2')
      ? resposta(200, { access_token: 't' })
      : resposta(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Gmail API has not been used in project 1 before or it is disabled.' } })));
    const g2 = criarClienteGoogle(CFG, { fetch: apiDesligada as unknown as typeof fetch, agora: () => AGORA });
    const erro = await g2.chamar('gmail', 'https://x').catch((e) => e);
    expect(erro).toBeInstanceOf(ErroGoogle);
    expect(erro).toMatchObject({ status: 403, message: '403 PERMISSION_DENIED: Gmail API has not been used in project 1 before or it is disabled.' });
  });

  it('chave ilegível não chega a chamar o Google', async () => {
    const f = vi.fn();
    const g = criarClienteGoogle({ ...CFG, chave: 'não é chave' }, { fetch: f as unknown as typeof fetch, agora: () => AGORA });
    await expect(g.chamar('agenda', 'https://x')).rejects.toThrow(/^invalid_client/);
    expect(f).not.toHaveBeenCalled();
  });

  it('a exportação do Drive vem como texto', async () => {
    const f = vi.fn(async (url: string) => (url.includes('oauth2') ? resposta(200, { access_token: 't' }) : resposta(200, '# Anotações')));
    const g = criarClienteGoogle(CFG, { fetch: f as unknown as typeof fetch, agora: () => AGORA });
    expect(await g.chamar<string>('drive', 'https://x/export', { texto: true })).toBe('# Anotações');
  });
});
