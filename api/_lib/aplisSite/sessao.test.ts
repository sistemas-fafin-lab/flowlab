import { afterEach, describe, expect, it, vi } from 'vitest';
import { aplisSiteConfigurado, urlDoSite } from './sessao.js';
import { dependenciasPadrao } from './criarUsuarioAplis.js';

describe('aplisSiteConfigurado', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('com APLIS_USUARIO e APLIS_SENHA, está configurado', () => {
    vi.stubEnv('APLIS_USUARIO', 'integracao');
    vi.stubEnv('APLIS_SENHA', 'x');
    expect(aplisSiteConfigurado()).toBe(true);
  });

  it('só usuário sem senha (ou o contrário, ou em branco) não conta como configurado', () => {
    vi.stubEnv('APLIS_USUARIO', 'integracao');
    vi.stubEnv('APLIS_SENHA', '  ');
    expect(aplisSiteConfigurado()).toBe(false);
    vi.stubEnv('APLIS_USUARIO', '');
    vi.stubEnv('APLIS_SENHA', 'x');
    expect(aplisSiteConfigurado()).toBe(false);
  });

  it('a criação de usuário do apLIS depende dessas mesmas variáveis', () => {
    vi.stubEnv('APLIS_USUARIO', '');
    vi.stubEnv('APLIS_SENHA', '');
    expect(dependenciasPadrao.siteConfigurado()).toBe(false);
    vi.stubEnv('APLIS_USUARIO', 'integracao');
    vi.stubEnv('APLIS_SENHA', 'x');
    expect(dependenciasPadrao.siteConfigurado()).toBe(true);
  });
});

describe('urlDoSite', () => {
  it('usa a origem de APLIS_BASE_URL', () => {
    expect(urlDoSite('https://lab.aplis.inf.br/api/integracao.php')).toBe('https://lab.aplis.inf.br');
    expect(urlDoSite(' https://outro.aplis.inf.br/api/integracao.php ')).toBe('https://outro.aplis.inf.br');
  });

  it('sem APLIS_BASE_URL (ou inválida), o site padrão', () => {
    expect(urlDoSite(undefined)).toBe('https://lab.aplis.inf.br');
    expect(urlDoSite('')).toBe('https://lab.aplis.inf.br');
    expect(urlDoSite('lixo')).toBe('https://lab.aplis.inf.br');
  });
});
