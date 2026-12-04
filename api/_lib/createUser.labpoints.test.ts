import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DependenciasAplis } from './aplisSite/criarUsuarioAplis.js';
import { HORARIO_LIVRE, type ModeloAplis } from './aplisSite/usuario.js';
import type { DependenciasLabpoints, ResultadoLabpoints } from './labpoints/cliente.js';

// ── Supabase e e-mail falsos ────────────────────────────────────────────────
// `ordem` mostra a sequência entre Flow, LabPoints, e-mail e apLIS.
const ordem: string[] = [];
let permissoes: string[] = ['canManageUsers'];
let donoDoCpf: { name: string; email: string } | null = null;
let contaDoFlow: { id: string; name: string } | null = null;
const emails: { templateSlug: string; variables: Record<string, string> }[] = [];
let emailOk = true;

const supabaseFalso = {
  auth: {
    getUser: async () => ({ data: { user: { id: 'admin-1' } }, error: null }),
    admin: {
      // O parâmetro só tipa `mock.calls[n][0].password`, que os testes leem para comparar as senhas.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      createUser: vi.fn(async (_dados: { password: string }) => {
        ordem.push('flow:criar');
        return { data: { user: { id: 'novo-1' } }, error: null };
      }),
      deleteUser: vi.fn(async () => ({ error: null })),
    },
  },
  from: (tabela: string) => {
    expect(tabela).toBe('user_profiles');
    return {
      select: (colunas: string) => {
        const cadeia = {
          eq: () => cadeia,
          single: async () => ({ data: { custom_roles: { permissions: permissoes } }, error: null }),
          maybeSingle: async () => ({ data: colunas === 'id, name' ? contaDoFlow : donoDoCpf, error: null }),
        };
        return cadeia;
      },
      update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'novo-1' }], error: null }) }) }),
      insert: async () => ({ error: null }),
    };
  },
};

vi.mock('./supabase.js', () => ({ getSupabaseAdminClient: () => supabaseFalso }));
vi.mock('./email.js', () => ({
  isValidEmail: (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
  sendTemplatedEmail: vi.fn(async (p: { templateSlug: string; variables: Record<string, string> }) => {
    ordem.push('flow:email');
    emails.push(p);
    return emailOk ? { success: true } : { success: false, error: 'SMTP fora' };
  }),
}));

const { createUserFlow } = await import('./createUser.js');

// ── LabPoints falso ─────────────────────────────────────────────────────────
const SETORES = [
  { slug: 'ti', label: 'TI' },
  { slug: 'faturamento', label: 'Faturamento' },
];

const CRIADO: ResultadoLabpoints = { status: 'criado', mensagem: 'Conta criada no LabPoints.', avisos: [] };

function depsLabpoints(ajuste: Partial<DependenciasLabpoints> = {}): DependenciasLabpoints {
  return {
    listarSetores: vi.fn(async () => {
      ordem.push('lp:setores');
      return { ok: true as const, setores: SETORES };
    }),
    criarConta: vi.fn(async () => {
      ordem.push('lp:criar');
      return CRIADO;
    }),
    // Por padrão o e-mail ainda não tem conta no LabPoints.
    consultarEmail: vi.fn(async () => ({ ok: true as const, existe: false, setor: null })),
    ...ajuste,
  };
}

// ── apLIS falso (só para o teste da ordem combinada) ────────────────────────
const MODELO: ModeloAplis = {
  id: 7,
  login: 'ana.modelo',
  nome: 'Ana Modelo',
  inativo: false,
  assina: false,
  libera: false,
  unidade: 2,
  grupos: [{ id: 3, nome: 'Recepção' }],
  funcionalidades: [{ id: 10, chave: 'paciente' }],
  chavesGrupos: [],
  setores: [{ id: 5, nome: 'Coleta' }],
  laboratorios: [1],
  horario: HORARIO_LIVRE,
};

function depsAplis(): DependenciasAplis {
  return {
    siteConfigurado: () => true,
    consultarModeloELogin: async () => {
      ordem.push('aplis:ler');
      return { modelo: MODELO, existe: false };
    },
    tentativaAnterior: async () => null,
    reservar: async () => {
      ordem.push('aplis:reservar');
      return { id: 41 };
    },
    registrarDesfecho: async (_id, resultado) => {
      ordem.push(`aplis:${resultado}`);
    },
    comSessao: async (fn) => fn({} as never),
    salvar: async () => {
      ordem.push('aplis:salvar');
      return { sucesso: true, msg: '', idUsuario: 123 };
    },
  };
}

const ENTRADA = { name: 'Maria da Silva', email: 'Maria@Lab.com', cpf: '529.982.247-25', department: 'Faturamento' };
const LABPOINTS = { department: 'faturamento' };
const APLIS = { login: 'maria.silva', modelo: 'ana.modelo', senhaInicial: 'senha-boa-1', confirmoAtencao: false };

beforeEach(() => {
  ordem.length = 0;
  emails.length = 0;
  emailOk = true;
  permissoes = ['canManageUsers'];
  donoDoCpf = null;
  contaDoFlow = null;
  vi.clearAllMocks();
});

describe("modo 'criar' com labpoints", () => {
  it('confere o setor ANTES, cria o Flow, depois o LabPoints, e só então manda o e-mail com o bloco', async () => {
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(ordem).toEqual(['lp:setores', 'flow:criar', 'lp:criar', 'flow:email']);
    expect(r.payload).toMatchObject({
      success: true,
      userId: 'novo-1',
      emailSent: true,
      labpoints: { status: 'criado' },
    });
  });

  it('o LabPoints recebe a MESMA senha temporária que foi para o Flow e para o e-mail, com e-mail em minúsculas', async () => {
    const lp = depsLabpoints();
    await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    const senhaDoFlow = supabaseFalso.auth.admin.createUser.mock.calls[0][0].password;
    const pedido = (lp.criarConta as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(pedido).toEqual({ email: 'maria@lab.com', nome: 'Maria da Silva', department: 'faturamento', password: senhaDoFlow });
    expect(emails[0].templateSlug).toBe('welcome_new_user');
    expect(emails[0].variables.temp_password).toBe(senhaDoFlow);
  });

  it('o e-mail leva o bloco do LabPoints quando a conta foi criada', async () => {
    await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), depsLabpoints());
    expect(emails[0].variables.labpoints_bloco).toContain('Entrar no LabPoints');
  });

  it('a senha nunca vai na resposta', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), depsLabpoints());
    const senha = supabaseFalso.auth.admin.createUser.mock.calls[0][0].password;
    expect(JSON.stringify(r.payload)).not.toContain(senha);
  });

  it('o setor enviado ao LabPoints é o escolhido para o LabPoints, não o setor do Flow', async () => {
    const lp = depsLabpoints();
    await createUserFlow('tok', { ...ENTRADA, department: 'Biologia Molecular', labpoints: { department: 'ti' } }, depsAplis(), lp);
    expect((lp.criarConta as ReturnType<typeof vi.fn>).mock.calls[0][0].department).toBe('ti');
  });

  it('sem o bloco labpoints: LabPoints intocado, e-mail sem bloco e resposta com as mesmas chaves de sempre', async () => {
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', ENTRADA, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(lp.listarSetores).not.toHaveBeenCalled();
    expect(lp.criarConta).not.toHaveBeenCalled();
    expect(Object.keys(r.payload).sort()).toEqual(['emailSent', 'success', 'userId', 'warnings']);
    expect(ordem).toEqual(['flow:criar', 'flow:email']);
    expect(emails[0].variables.labpoints_bloco).toBe('');
  });

  it('setor do LabPoints inexistente: 422 e NADA é criado', async () => {
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: { department: 'comercial' } }, depsAplis(), lp);

    expect(r.status).toBe(422);
    expect(String(r.payload.error)).toMatch(/Nada foi criado/);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
    expect(lp.criarConta).not.toHaveBeenCalled();
    expect(emails).toEqual([]);
  });

  it('bloco labpoints sem setor: 400 antes de qualquer coisa', async () => {
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: { department: '  ' } }, depsAplis(), lp);

    expect(r.status).toBe(400);
    expect(lp.listarSetores).not.toHaveBeenCalled();
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it('LabPoints fora do ar na pré-checagem: 502 e NADA é criado', async () => {
    const lp = depsLabpoints({ listarSetores: async () => ({ ok: false, status: 'indisponivel', mensagem: 'O LabPoints não respondeu.' }) });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(502);
    expect(String(r.payload.error)).toMatch(/LabPoints: O LabPoints não respondeu\. Nada foi criado\./);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
    expect(emails).toEqual([]);
  });

  it('integração não configurada: 503 e NADA é criado', async () => {
    const lp = depsLabpoints({ listarSetores: async () => ({ ok: false, status: 'nao_configurado', mensagem: 'sem config' }) });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(503);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it('o LabPoints falha DEPOIS da conta do Flow: a conta FICA (201), e-mail sai SEM o bloco, com aviso', async () => {
    const lp = depsLabpoints({
      criarConta: async () => ({ status: 'indisponivel', mensagem: 'O LabPoints não conseguiu criar a conta.', avisos: [] }),
    });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ success: true, userId: 'novo-1', emailSent: true, labpoints: { status: 'indisponivel' } });
    expect((r.payload.warnings as string[]).join(' ')).toMatch(/conta do Flow foi criada, mas a do LabPoints não/);
    expect(emails[0].variables.labpoints_bloco).toBe('');
    expect(supabaseFalso.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('já existe conta no LabPoints: 201, aviso, e-mail sem o bloco (a senha de lá não é a temporária)', async () => {
    const lp = depsLabpoints({
      criarConta: async () => ({ status: 'ja_existe', mensagem: 'Já existe uma conta no LabPoints com este e-mail.', avisos: [] }),
    });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ labpoints: { status: 'ja_existe' } });
    expect(emails[0].variables.labpoints_bloco).toBe('');
  });

  it('resposta perdida do LabPoints (incerto): 201, e-mail sem bloco, aviso para conferir', async () => {
    const lp = depsLabpoints({
      criarConta: async () => ({ status: 'incerto', mensagem: 'O LabPoints não respondeu: a conta pode ter sido criada.', avisos: [] }),
    });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(emails[0].variables.labpoints_bloco).toBe('');
    expect((r.payload.warnings as string[]).join(' ')).toMatch(/pode ter sido criada/);
  });

  it('avisos do endpoint (ex.: setor não gravado) chegam em warnings', async () => {
    const lp = depsLabpoints({
      criarConta: async () => ({ ...CRIADO, avisos: ['A conta foi criada, mas o setor não pôde ser gravado.'] }),
    });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.payload.warnings).toContain('A conta foi criada, mas o setor não pôde ser gravado.');
    expect(emails[0].variables.labpoints_bloco).toContain('Entrar no LabPoints');
  });

  it('falha do SMTP não derruba nada: LabPoints criado, 201, emailSent false com aviso', async () => {
    emailOk = false;
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), depsLabpoints());

    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ emailSent: false, labpoints: { status: 'criado' } });
    expect((r.payload.warnings as string[]).join(' ')).toMatch(/E-mail de boas-vindas não enviado/);
  });

  it('sem canManageUsers: 403 sem tocar em nada', async () => {
    permissoes = [];
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(403);
    expect(lp.listarSetores).not.toHaveBeenCalled();
    expect(ordem).toEqual([]);
  });

  it('CPF do Flow já usado: 409 sem sequer olhar o LabPoints', async () => {
    donoDoCpf = { name: 'Outra Pessoa', email: 'o@x.com' };
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(409);
    expect(lp.listarSetores).not.toHaveBeenCalled();
  });

  it('com apLIS junto: apLIS lê → setor → Flow → LabPoints → e-mail → apLIS grava', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS, aplis: APLIS }, depsAplis(), depsLabpoints());

    expect(r.status).toBe(201);
    expect(ordem).toEqual([
      'aplis:ler',
      'lp:setores',
      'flow:criar',
      'lp:criar',
      'flow:email',
      'aplis:reservar',
      'aplis:salvar',
      'aplis:CRIADO',
    ]);
    expect(r.payload).toMatchObject({ labpoints: { status: 'criado' }, aplis: { status: 'criado' } });
  });
});

describe("modo 'setores_labpoints'", () => {
  it('devolve a lista de setores do LabPoints', async () => {
    const r = await createUserFlow('tok', { modo: 'setores_labpoints' }, depsAplis(), depsLabpoints());
    expect(r).toEqual({ status: 200, payload: { success: true, setores: SETORES } });
  });

  it('sem canManageUsers: 403 (o segredo da integração não vira consulta pública)', async () => {
    permissoes = [];
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { modo: 'setores_labpoints' }, depsAplis(), lp);
    expect(r.status).toBe(403);
    expect(lp.listarSetores).not.toHaveBeenCalled();
  });

  it('sem token: 401', async () => {
    expect((await createUserFlow(null, { modo: 'setores_labpoints' }, depsAplis(), depsLabpoints())).status).toBe(401);
  });

  it('LabPoints fora do ar: 502 com a mensagem; não configurado: 503', async () => {
    const fora = depsLabpoints({ listarSetores: async () => ({ ok: false, status: 'indisponivel', mensagem: 'fora' }) });
    const semConfig = depsLabpoints({ listarSetores: async () => ({ ok: false, status: 'nao_configurado', mensagem: 'sem config' }) });
    expect(await createUserFlow('tok', { modo: 'setores_labpoints' }, depsAplis(), fora)).toEqual({
      status: 502,
      payload: { success: false, error: 'fora' },
    });
    expect((await createUserFlow('tok', { modo: 'setores_labpoints' }, depsAplis(), semConfig)).status).toBe(503);
  });
});

describe("modo 'somente_labpoints'", () => {
  const PEDIDO = { ...ENTRADA, modo: 'somente_labpoints' as const, labpoints: LABPOINTS };

  it('sem setor do LabPoints: 400', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, modo: 'somente_labpoints' }, depsAplis(), depsLabpoints());
    expect(r.status).toBe(400);
  });

  it('sem conta do Flow com este e-mail e CPF: 404 e nada é criado no LabPoints', async () => {
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', PEDIDO, depsAplis(), lp);

    expect(r.status).toBe(404);
    expect(lp.criarConta).not.toHaveBeenCalled();
    expect(emails).toEqual([]);
  });

  it('com a conta do Flow: cria só o LabPoints com uma NOVA senha, manda o e-mail labpoints_access e não toca no Auth do Flow', async () => {
    contaDoFlow = { id: 'novo-1', name: 'Maria da Silva (cadastro)' };
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', PEDIDO, depsAplis(), lp);

    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ success: true, emailSent: true, labpoints: { status: 'criado' } });
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();

    const pedido = (lp.criarConta as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(pedido).toMatchObject({ email: 'maria@lab.com', nome: 'Maria da Silva (cadastro)', department: 'faturamento' });
    expect(pedido.password).toHaveLength(12);

    expect(emails).toHaveLength(1);
    expect(emails[0].templateSlug).toBe('labpoints_access');
    expect(emails[0].variables).toMatchObject({
      name: 'Maria da Silva (cadastro)',
      login_email: 'maria@lab.com',
      temp_password: pedido.password,
    });
    expect(emails[0].variables.labpoints_url).toMatch(/\/login$/);
    expect(JSON.stringify(r.payload)).not.toContain(pedido.password);
  });

  it('já existe conta no LabPoints: 409, nada alterado, nenhum e-mail', async () => {
    contaDoFlow = { id: 'novo-1', name: 'Maria' };
    const lp = depsLabpoints({
      criarConta: async () => ({ status: 'ja_existe', mensagem: 'Já existe uma conta no LabPoints com este e-mail. Nada foi alterado lá.', avisos: [] }),
    });
    const r = await createUserFlow('tok', PEDIDO, depsAplis(), lp);

    expect(r.status).toBe(409);
    expect(r.payload).toMatchObject({ success: false, labpoints: { status: 'ja_existe' } });
    expect(emails).toEqual([]);
  });

  it('setor inexistente: 422 sem criar nada', async () => {
    contaDoFlow = { id: 'novo-1', name: 'Maria' };
    const lp = depsLabpoints();
    const r = await createUserFlow('tok', { ...PEDIDO, labpoints: { department: 'comercial' } }, depsAplis(), lp);

    expect(r.status).toBe(422);
    expect(lp.criarConta).not.toHaveBeenCalled();
  });

  it('LabPoints fora do ar: 502, sem e-mail', async () => {
    contaDoFlow = { id: 'novo-1', name: 'Maria' };
    const lp = depsLabpoints({ listarSetores: async () => ({ ok: false, status: 'indisponivel', mensagem: 'fora' }) });
    const r = await createUserFlow('tok', PEDIDO, depsAplis(), lp);

    expect(r.status).toBe(502);
    expect(emails).toEqual([]);
  });

  it('conta criada mas SMTP fora: 201 com aviso para usar "Esqueci minha senha"', async () => {
    contaDoFlow = { id: 'novo-1', name: 'Maria' };
    emailOk = false;
    const r = await createUserFlow('tok', PEDIDO, depsAplis(), depsLabpoints());

    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ emailSent: false });
    expect((r.payload.warnings as string[]).join(' ')).toMatch(/Esqueci minha senha/);
  });

  it('sem canManageUsers: 403', async () => {
    permissoes = [];
    contaDoFlow = { id: 'novo-1', name: 'Maria' };
    const lp = depsLabpoints();
    expect((await createUserFlow('tok', PEDIDO, depsAplis(), lp)).status).toBe(403);
    expect(lp.criarConta).not.toHaveBeenCalled();
  });
});
