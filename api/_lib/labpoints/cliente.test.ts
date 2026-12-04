import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dependenciasLabpoints, validarSetorLabpoints, type DependenciasLabpoints } from './cliente.js';
import { montarBlocoLabpoints, urlAppLabpoints } from './blocoEmail.js';

const URL_FUNCAO = 'https://abc.supabase.co/functions/v1/create-account';
const CHAVE = 'chave-de-integracao-com-mais-de-32-caracteres';
const PEDIDO = { email: 'maria@lab.com', nome: 'Maria da Silva', department: 'ti', password: 'Senha-Temp-9x!' };

const resposta = (status: number, corpo: unknown) =>
  new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status });

let fetchFalso: ReturnType<typeof vi.fn>;
let erros: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('LABPOINTS_API_URL', URL_FUNCAO);
  vi.stubEnv('LABPOINTS_API_KEY', CHAVE);
  fetchFalso = vi.fn();
  vi.stubGlobal('fetch', fetchFalso);
  erros = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('configuração', () => {
  it('sem URL ou chave: nao_configurado, sem chamar a rede', async () => {
    vi.stubEnv('LABPOINTS_API_KEY', '');
    expect(await dependenciasLabpoints.listarSetores()).toMatchObject({ ok: false, status: 'nao_configurado' });
    expect(await dependenciasLabpoints.criarConta(PEDIDO)).toMatchObject({ status: 'nao_configurado' });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('URL em http (fora localhost) é recusada: o segredo só sai em https', async () => {
    vi.stubEnv('LABPOINTS_API_URL', 'http://abc.supabase.co/functions/v1/create-account');
    expect(await dependenciasLabpoints.criarConta(PEDIDO)).toMatchObject({ status: 'nao_configurado' });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('http em localhost é aceito (desenvolvimento)', async () => {
    vi.stubEnv('LABPOINTS_API_URL', 'http://localhost:54321/functions/v1/create-account');
    fetchFalso.mockResolvedValue(resposta(200, { success: true, departments: [] }));
    expect(await dependenciasLabpoints.listarSetores()).toEqual({ ok: true, setores: [] });
  });

  it('URL inválida: nao_configurado', async () => {
    vi.stubEnv('LABPOINTS_API_URL', 'isto não é url');
    expect(await dependenciasLabpoints.listarSetores()).toMatchObject({ ok: false, status: 'nao_configurado' });
  });
});

describe('listarSetores', () => {
  it('GET com Bearer e devolve só slug/label', async () => {
    fetchFalso.mockResolvedValue(
      resposta(200, { success: true, departments: [{ slug: 'ti', label: 'TI', extra: 1 }, { slug: 5 }, { slug: 'rh', label: 'RH' }] }),
    );
    const r = await dependenciasLabpoints.listarSetores();
    expect(r).toEqual({ ok: true, setores: [{ slug: 'ti', label: 'TI' }, { slug: 'rh', label: 'RH' }] });

    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe(URL_FUNCAO);
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe(`Bearer ${CHAVE}`);
  });

  it('401: indisponivel, com a mensagem da chave recusada', async () => {
    fetchFalso.mockResolvedValue(resposta(401, { success: false, code: 'unauthorized' }));
    const r = await dependenciasLabpoints.listarSetores();
    expect(r).toMatchObject({ ok: false, status: 'indisponivel' });
    expect(JSON.stringify(r)).toMatch(/LABPOINTS_API_KEY/);
  });

  it('erro de rede: indisponivel', async () => {
    fetchFalso.mockRejectedValue(new TypeError('fetch failed'));
    expect(await dependenciasLabpoints.listarSetores()).toMatchObject({ ok: false, status: 'indisponivel' });
  });

  it('corpo sem lista: indisponivel', async () => {
    fetchFalso.mockResolvedValue(resposta(200, { success: true }));
    expect(await dependenciasLabpoints.listarSetores()).toMatchObject({ ok: false, status: 'indisponivel' });
  });
});

describe('criarConta', () => {
  it('201: criado, e o POST leva o pedido (com a senha) em JSON — só no corpo, nunca no resultado', async () => {
    fetchFalso.mockResolvedValue(
      resposta(201, { success: true, userId: 'u-1', warnings: [{ code: 'department_not_applied', message: 'Defina o setor.' }] }),
    );
    const r = await dependenciasLabpoints.criarConta(PEDIDO);
    expect(r).toMatchObject({ status: 'criado', userId: 'u-1', avisos: ['Defina o setor.'] });
    expect(JSON.stringify(r)).not.toContain(PEDIDO.password);

    const [, init] = fetchFalso.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual(PEDIDO);
  });

  it.each([
    [409, { success: false, code: 'account_exists' }, 'ja_existe'],
    [422, { success: false, code: 'department_invalid' }, 'setor_invalido'],
    [422, { success: false, code: 'password_rejected', error: 'A senha não atende à política' }, 'recusado'],
    [400, { success: false, code: 'invalid_request', error: 'E-mail inválido' }, 'recusado'],
    [401, { success: false, code: 'unauthorized' }, 'indisponivel'],
    [500, { success: false, code: 'create_failed', error: 'Erro ao criar a conta' }, 'indisponivel'],
    [500, { success: false, code: 'profile_missing' }, 'indisponivel'],
    [502, 'Bad Gateway', 'incerto'],
    [504, '', 'incerto'],
  ])('HTTP %i %j → %s', async (http, corpo, esperado) => {
    fetchFalso.mockResolvedValue(resposta(http, corpo));
    const r = await dependenciasLabpoints.criarConta(PEDIDO);
    expect(r.status).toBe(esperado);
    expect(JSON.stringify(r)).not.toContain(PEDIDO.password);
  });

  it('timeout/erro de rede: incerto (a conta pode ter sido criada)', async () => {
    fetchFalso.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));
    const r = await dependenciasLabpoints.criarConta(PEDIDO);
    expect(r.status).toBe('incerto');
    expect(r.mensagem).toMatch(/pode ter sido criada/);
  });

  it('nunca loga a senha, nem em falha de transporte', async () => {
    fetchFalso.mockRejectedValue(new TypeError(`fetch failed ${PEDIDO.password}`));
    await dependenciasLabpoints.criarConta(PEDIDO);
    expect(JSON.stringify(erros.mock.calls)).not.toContain(PEDIDO.password);
  });

  it('repassa só o `error` do endpoint, truncado', async () => {
    fetchFalso.mockResolvedValue(resposta(400, { success: false, code: 'invalid_request', error: 'x'.repeat(500) }));
    const r = await dependenciasLabpoints.criarConta(PEDIDO);
    expect(r.mensagem).toHaveLength(200);
  });
});

describe('validarSetorLabpoints', () => {
  const comSetores = (setores: { slug: string; label: string }[]): DependenciasLabpoints => ({
    listarSetores: async () => ({ ok: true, setores }),
    criarConta: vi.fn(),
  });

  it('setor existente: null (sem problema)', async () => {
    expect(await validarSetorLabpoints(comSetores([{ slug: 'ti', label: 'TI' }]), 'ti')).toBeNull();
  });

  it('setor inexistente: 422', async () => {
    expect(await validarSetorLabpoints(comSetores([{ slug: 'ti', label: 'TI' }]), 'comercial')).toMatchObject({ status: 422 });
  });

  it('LabPoints fora do ar: 502; não configurado: 503', async () => {
    const fora: DependenciasLabpoints = {
      listarSetores: async () => ({ ok: false, status: 'indisponivel', mensagem: 'fora' }),
      criarConta: vi.fn(),
    };
    const semConfig: DependenciasLabpoints = {
      listarSetores: async () => ({ ok: false, status: 'nao_configurado', mensagem: 'sem config' }),
      criarConta: vi.fn(),
    };
    expect(await validarSetorLabpoints(fora, 'ti')).toMatchObject({ status: 502, mensagem: 'fora' });
    expect(await validarSetorLabpoints(semConfig, 'ti')).toMatchObject({ status: 503 });
  });
});

describe('bloco do e-mail', () => {
  it('usa o app padrão e o link de login', () => {
    vi.stubEnv('LABPOINTS_APP_URL', '');
    expect(urlAppLabpoints()).toBe('https://labpoints.vercel.app');
    expect(montarBlocoLabpoints()).toContain('href="https://labpoints.vercel.app/login"');
  });

  it('LABPOINTS_APP_URL sobrescreve, sem barra no fim, e é escapada no HTML', () => {
    vi.stubEnv('LABPOINTS_APP_URL', 'https://app.exemplo.com/?a=1&b="2"/');
    expect(urlAppLabpoints()).toBe('https://app.exemplo.com/?a=1&b="2"');
    const html = montarBlocoLabpoints();
    expect(html).toContain('&amp;b=&quot;2&quot;/login');
    expect(html).not.toContain('b="2"/login');
  });

  it('não contém a senha nem placeholders do template', () => {
    expect(montarBlocoLabpoints()).not.toMatch(/\{\{/);
  });
});
