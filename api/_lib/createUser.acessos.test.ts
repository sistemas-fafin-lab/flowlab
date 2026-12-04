import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DependenciasAplis } from './aplisSite/criarUsuarioAplis.js';
import { HORARIO_LIVRE, type ModeloAplis } from './aplisSite/usuario.js';
import type { UsuarioAplisEncontrado } from './aplisSite/usuarioModelo.js';
import type { DependenciasLabpoints, ResultadoLabpoints } from './labpoints/cliente.js';

// Modos `consultar` e `acessos` do createUserFlow, e as recusas por duplicidade do modo `criar`.
// `ordem` mostra a sequência entre apLIS, LabPoints, e-mail e Flow.

interface Perfil {
  id: string;
  name: string;
  email: string;
  cpf: string | null;
  deleted_at: string | null;
  disabled_at: string | null;
}

const ordem: string[] = [];
let permissoes: string[] = ['canManageUsers'];
let perfis: Perfil[] = [];
let flowForaDoAr = false;
const emails: { templateSlug: string; variables: Record<string, string> }[] = [];
let emailOk = true;

const supabaseFalso = {
  auth: {
    getUser: async () => ({ data: { user: { id: 'admin-1' } }, error: null }),
    admin: {
      // O parâmetro só tipa `mock.calls[n][0]`.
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
      select: () => ({
        eq: (coluna: string, valor: string) => ({
          // Busca de perfis por e-mail/CPF.
          limit: async (n: number) =>
            flowForaDoAr
              ? { data: null, error: { message: 'banco fora' } }
              : { data: perfis.filter((p) => (p as unknown as Record<string, unknown>)[coluna] === valor).slice(0, n), error: null },
          // Dono do CPF (checagem do modo `criar`).
          maybeSingle: async () => ({
            data: perfis.find((p) => (p as unknown as Record<string, unknown>)[coluna] === valor) ?? null,
            error: null,
          }),
          // Permissões de quem chama.
          single: async () => ({ data: { custom_roles: { permissions: permissoes } }, error: null }),
        }),
      }),
      update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'novo-1' }], error: null }) }) }),
      insert: async () => ({ error: null }),
    };
  },
};

vi.mock('./supabase.js', () => ({ getSupabaseAdminClient: () => supabaseFalso }));
vi.mock('./email.js', () => ({
  isValidEmail: (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
  sendTemplatedEmail: vi.fn(async (p: { templateSlug: string; variables: Record<string, string> }) => {
    ordem.push(`email:${p.templateSlug}`);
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
    consultarEmail: vi.fn(async () => {
      ordem.push('lp:consultar');
      return { ok: true as const, existe: false, setor: null };
    }),
    ...ajuste,
  };
}

// ── apLIS falso ─────────────────────────────────────────────────────────────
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

let encontradosAplis: UsuarioAplisEncontrado[] = [];

function depsAplis(ajuste: Partial<DependenciasAplis> = {}): DependenciasAplis {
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
    buscarContatos: vi.fn(async () => {
      ordem.push('aplis:buscar');
      return encontradosAplis;
    }),
    ...ajuste,
  };
}

const CPF = '529.982.247-25';
const PERFIL_MARIA: Perfil = {
  id: 'u-maria',
  name: 'Maria da Silva',
  email: 'maria@lab.com',
  cpf: '52998224725',
  deleted_at: null,
  disabled_at: null,
};
const APLIS = { login: 'maria.silva', modelo: 'ana.modelo', senhaInicial: 'senha-boa-1', confirmoAtencao: false };
const LABPOINTS = { department: 'faturamento' };
const PESSOA = { name: 'Maria da Silva', email: 'Maria@Lab.com', cpf: CPF };

beforeEach(() => {
  ordem.length = 0;
  emails.length = 0;
  emailOk = true;
  permissoes = ['canManageUsers'];
  perfis = [];
  flowForaDoAr = false;
  encontradosAplis = [];
  vi.clearAllMocks();
});

// ═══ consultar ══════════════════════════════════════════════════════════════
describe("modo 'consultar'", () => {
  it('exige canManageUsers e token', async () => {
    permissoes = [];
    expect((await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints())).status).toBe(403);
    expect((await createUserFlow(null, { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints())).status).toBe(401);
  });

  it('e-mail inválido ou CPF inválido: 400, sem consultar ninguém', async () => {
    const lp = depsLabpoints();
    const ap = depsAplis();
    expect((await createUserFlow('tok', { ...PESSOA, email: 'nao-e-email', modo: 'consultar' }, ap, lp)).status).toBe(400);
    expect((await createUserFlow('tok', { ...PESSOA, cpf: '111.111.111-11', modo: 'consultar' }, ap, lp)).status).toBe(400);
    expect(lp.consultarEmail).not.toHaveBeenCalled();
    expect(ap.buscarContatos).not.toHaveBeenCalled();
  });

  it('ninguém existe em lugar nenhum', async () => {
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints());
    expect(r.status).toBe(200);
    expect(r.payload).toMatchObject({
      success: true,
      consulta: {
        flow: { status: 'ok', existe: false },
        aplis: { status: 'ok', encontrados: [] },
        labpoints: { status: 'ok', existe: false },
      },
    });
  });

  it('a pessoa existe nos três: nome da conta do Flow, usuários do apLIS e setor do LabPoints', async () => {
    perfis = [PERFIL_MARIA];
    encontradosAplis = [{ login: 'maria.silva', nome: 'Maria da Silva', inativo: false, por: ['cpf', 'email'] }];
    const lp = depsLabpoints({ consultarEmail: vi.fn(async () => ({ ok: true as const, existe: true, setor: 'faturamento' })) });
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), lp);

    expect(r.payload).toMatchObject({
      consulta: {
        flow: { status: 'ok', existe: true, conta: { nome: 'Maria da Silva', email: 'maria@lab.com', desativada: false, removida: false } },
        aplis: { status: 'ok', encontrados: [{ login: 'maria.silva', forte: true, por: ['cpf', 'email'] }] },
        labpoints: { status: 'ok', existe: true, setor: 'faturamento' },
      },
    });
  });

  it('o apLIS devolve só login, nome, situação e motivo: nunca e-mail nem CPF', async () => {
    encontradosAplis = [{ login: 'maria.silva', nome: 'Maria da Silva', inativo: false, por: ['cpf'] }];
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints());
    const aplis = (r.payload.consulta as { aplis: { encontrados: Record<string, unknown>[] } }).aplis;
    expect(Object.keys(aplis.encontrados[0]).sort()).toEqual(['forte', 'inativo', 'login', 'nome', 'por']);
    const texto = JSON.stringify(aplis);
    expect(texto).not.toContain('maria@lab.com');
    expect(texto).not.toContain('52998224725');
  });

  it('o que é "forte": mesmo login, ou mesmo CPF de usuário ATIVO. E-mail, nome e CPF de inativo são só indício', async () => {
    encontradosAplis = [
      { login: 'a', nome: 'A', inativo: false, por: ['login'] },
      { login: 'b', nome: 'B', inativo: false, por: ['cpf'] },
      { login: 'c', nome: 'C', inativo: true, por: ['cpf'] },
      { login: 'd', nome: 'D', inativo: false, por: ['email'] },
      { login: 'e', nome: 'E', inativo: false, por: ['nome'] },
    ];
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints());
    const lista = (r.payload.consulta as { aplis: { encontrados: { login: string; forte: boolean }[] } }).aplis.encontrados;
    expect(lista.map((u) => [u.login, u.forte])).toEqual([['a', true], ['b', true], ['c', false], ['d', false], ['e', false]]);
  });

  it('CPF e e-mail de contas diferentes do Flow: avisa o conflito', async () => {
    perfis = [PERFIL_MARIA, { ...PERFIL_MARIA, id: 'u-joao', name: 'João', email: 'joao@lab.com' }];
    const r = await createUserFlow('tok', { ...PESSOA, email: 'joao@lab.com', modo: 'consultar' }, depsAplis(), depsLabpoints());
    const flow = (r.payload.consulta as { flow: { existe: boolean; conflito?: string } }).flow;
    expect(flow.existe).toBe(true);
    expect(flow.conflito).toMatch(/Maria da Silva/);
  });

  it('CPF de uma conta que tem outro e-mail: existe, com conflito', async () => {
    perfis = [PERFIL_MARIA];
    const r = await createUserFlow('tok', { ...PESSOA, email: 'outro@lab.com', modo: 'consultar' }, depsAplis(), depsLabpoints());
    const flow = (r.payload.consulta as { flow: { existe: boolean; conflito?: string } }).flow;
    expect(flow.existe).toBe(true);
    expect(flow.conflito).toMatch(/outro e-mail/);
  });

  it('um sistema fora do ar não derruba os outros', async () => {
    perfis = [PERFIL_MARIA];
    const ap = depsAplis({ buscarContatos: vi.fn(async () => ({ erro: { status: 502, mensagem: 'Banco do laboratório não configurado.' } })) });
    const lp = depsLabpoints({ consultarEmail: vi.fn(async () => ({ ok: false as const, status: 'indisponivel' as const, mensagem: 'fora' })) });
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, ap, lp);

    expect(r.status).toBe(200);
    expect(r.payload).toMatchObject({
      consulta: {
        flow: { status: 'ok', existe: true },
        aplis: { status: 'indisponivel', encontrados: [] },
        labpoints: { status: 'indisponivel', existe: false, mensagem: 'fora' },
      },
    });
    // A mensagem crua do banco (que pode trazer host e usuário) não vai para a tela.
    expect(JSON.stringify(r.payload)).not.toContain('Banco do laboratório não configurado');
  });

  it('exceção numa consulta vira indisponível, sem derrubar a resposta', async () => {
    const ap = depsAplis({ buscarContatos: vi.fn(async () => { throw new Error('boom'); }) });
    const lp = depsLabpoints({ consultarEmail: vi.fn(async () => { throw new Error('boom'); }) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, ap, lp);
    expect(r.status).toBe(200);
    expect(r.payload).toMatchObject({ consulta: { aplis: { status: 'indisponivel' }, labpoints: { status: 'indisponivel' } } });
  });

  it('Flow fora do ar: status erro só no Flow', async () => {
    flowForaDoAr = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await createUserFlow('tok', { ...PESSOA, modo: 'consultar' }, depsAplis(), depsLabpoints());
    expect(r.payload).toMatchObject({ consulta: { flow: { status: 'erro', existe: false }, labpoints: { status: 'ok' } } });
  });

  it('só LÊ: não cria nada em lugar nenhum e nenhum e-mail sai', async () => {
    const lp = depsLabpoints();
    const ap = depsAplis();
    await createUserFlow('tok', { ...PESSOA, modo: 'consultar', aplis: APLIS, labpoints: LABPOINTS }, ap, lp);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
    expect(lp.criarConta).not.toHaveBeenCalled();
    expect(emails).toEqual([]);
    expect(ordem.filter((o) => ['aplis:reservar', 'aplis:salvar', 'lp:criar', 'flow:criar'].includes(o))).toEqual([]);
  });

  it('o nome curto demais não vai para a busca do apLIS (evitaria casar com qualquer um)', async () => {
    const ap = depsAplis();
    await createUserFlow('tok', { ...PESSOA, name: 'Al', modo: 'consultar' }, ap, depsLabpoints());
    expect((ap.buscarContatos as ReturnType<typeof vi.fn>).mock.calls[0][0].nome).toBe('');
  });
});

// ═══ acessos ════════════════════════════════════════════════════════════════
describe("modo 'acessos'", () => {
  const pedir = (extra: Record<string, unknown> = {}, ap = depsAplis(), lp = depsLabpoints()) =>
    createUserFlow('tok', { ...PESSOA, modo: 'acessos', ...extra }, ap, lp);

  it('exige canManageUsers', async () => {
    permissoes = [];
    expect((await pedir({ labpoints: LABPOINTS })).status).toBe(403);
  });

  it('sem apLIS nem LabPoints: 400', async () => {
    const r = await pedir();
    expect(r.status).toBe(400);
    expect(String(r.payload.error)).toMatch(/onde criar/);
  });

  it('bloco labpoints sem setor, e-mail ou CPF inválidos: 400 antes de qualquer coisa', async () => {
    const lp = depsLabpoints();
    expect((await pedir({ labpoints: {} }, depsAplis(), lp)).status).toBe(400);
    expect((await pedir({ labpoints: LABPOINTS, email: 'x' }, depsAplis(), lp)).status).toBe(400);
    expect((await pedir({ labpoints: LABPOINTS, cpf: '123' }, depsAplis(), lp)).status).toBe(400);
    expect(lp.criarConta).not.toHaveBeenCalled();
  });

  describe('pessoa SEM conta no Flow', () => {
    it('só LabPoints: cria com o nome digitado, senha nova e e-mail labpoints_access; o Flow não é tocado', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS }, depsAplis(), lp);

      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({ success: true, flowExistia: false, emailSent: true, labpoints: { status: 'criado' } });
      expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
      expect(ordem).toEqual(['lp:setores', 'lp:consultar', 'lp:criar', 'email:labpoints_access']);

      const pedido = (lp.criarConta as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(pedido).toMatchObject({ email: 'maria@lab.com', nome: 'Maria da Silva', department: 'faturamento' });
      expect(emails[0].variables.temp_password).toBe(pedido.password);
      expect(JSON.stringify(r.payload)).not.toContain(pedido.password);
    });

    it('o CPF é opcional', async () => {
      const r = await pedir({ labpoints: LABPOINTS, cpf: '' });
      expect(r.status).toBe(201);
    });

    it('nome curto demais: 400 e nada é criado', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS, name: 'Al' }, depsAplis(), lp);
      expect(r.status).toBe(400);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });

    it('só apLIS: lê, reserva e grava; nada do LabPoints é chamado e nenhum e-mail sai', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ aplis: APLIS }, depsAplis(), lp);

      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({ success: true, aplis: { status: 'criado' } });
      expect(lp.listarSetores).not.toHaveBeenCalled();
      expect(lp.criarConta).not.toHaveBeenCalled();
      expect(emails).toEqual([]);
      expect(ordem).toEqual(['aplis:ler', 'aplis:buscar', 'aplis:reservar', 'aplis:salvar', 'aplis:CRIADO']);
    });

    it('apLIS e LabPoints: confere tudo antes; cria o LabPoints e só então o apLIS (irreversível)', async () => {
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS });
      expect(r.status).toBe(201);
      expect(ordem).toEqual([
        'aplis:ler', 'aplis:buscar',
        'lp:setores', 'lp:consultar',
        'lp:criar', 'email:labpoints_access',
        'aplis:reservar', 'aplis:salvar', 'aplis:CRIADO',
      ]);
    });
  });

  describe('pessoa COM conta no Flow', () => {
    beforeEach(() => {
      perfis = [PERFIL_MARIA];
    });

    it('e-mail + CPF conferem: cria o LabPoints com o NOME DA CONTA DO FLOW e não cria nada no Flow', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS, name: 'nome digitado errado' }, depsAplis(), lp);

      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({ flowExistia: true });
      expect((lp.criarConta as ReturnType<typeof vi.fn>).mock.calls[0][0].nome).toBe('Maria da Silva');
      expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
    });

    it('sem o CPF: 409 e nada é criado (evita e-mail digitado errado cair noutra pessoa)', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS, cpf: '' }, depsAplis(), lp);
      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/Informe o CPF/);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });

    it('CPF que não confere com a conta do e-mail: 409 e nada é criado', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS, cpf: '111.444.777-35' }, depsAplis(), lp);
      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/não confere/);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });

    it('CPF que é de OUTRA conta do Flow: 409 e nada é criado', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS, email: 'outro@lab.com' }, depsAplis(), lp);
      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/Maria da Silva/);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });

    it('conta do Flow removida: 409', async () => {
      perfis = [{ ...PERFIL_MARIA, deleted_at: '2026-01-01T00:00:00Z' }];
      const r = await pedir({ labpoints: LABPOINTS });
      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/removida/);
    });

    it('conta do Flow só desativada não impede', async () => {
      perfis = [{ ...PERFIL_MARIA, disabled_at: '2026-01-01T00:00:00Z' }];
      expect((await pedir({ labpoints: LABPOINTS })).status).toBe(201);
    });

    it('Flow fora do ar: 500 e nada é criado', async () => {
      flowForaDoAr = true;
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: LABPOINTS }, depsAplis(), lp);
      expect(r.status).toBe(500);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });
  });

  describe('recusas antes de criar (nada é criado em NENHUM sistema)', () => {
    it('o e-mail já tem conta no LabPoints: 409, e o apLIS também não é criado', async () => {
      const lp = depsLabpoints({ consultarEmail: vi.fn(async () => ({ ok: true as const, existe: true, setor: 'ti' })) });
      const ap = depsAplis();
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS }, ap, lp);

      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/Nada foi criado/);
      expect(lp.criarConta).not.toHaveBeenCalled();
      expect(ordem).not.toContain('aplis:reservar');
      expect(emails).toEqual([]);
    });

    it('consulta do LabPoints indisponível NÃO recusa: a criação segue (ela mesma devolve 409 se a conta existir)', async () => {
      const lp = depsLabpoints({ consultarEmail: vi.fn(async () => ({ ok: false as const, status: 'indisponivel' as const, mensagem: 'fora' })) });
      expect((await pedir({ labpoints: LABPOINTS }, depsAplis(), lp)).status).toBe(201);
    });

    it('setor inexistente no LabPoints: 422', async () => {
      const lp = depsLabpoints();
      const r = await pedir({ labpoints: { department: 'comercial' } }, depsAplis(), lp);
      expect(r.status).toBe(422);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });

    it('o CPF já é de um usuário ATIVO do apLIS: 409, e o LabPoints também não é criado', async () => {
      encontradosAplis = [{ login: 'maria.antiga', nome: 'Maria da Silva', inativo: false, por: ['cpf'] }];
      const lp = depsLabpoints();
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS }, depsAplis(), lp);

      expect(r.status).toBe(409);
      expect(String(r.payload.error)).toMatch(/maria\.antiga/);
      expect(lp.criarConta).not.toHaveBeenCalled();
      expect(ordem).not.toContain('aplis:reservar');
    });

    it('só o e-mail ou o nome casam no apLIS (indício): NÃO recusa', async () => {
      encontradosAplis = [{ login: 'recepcao', nome: 'Recepção', inativo: false, por: ['email'] }];
      expect((await pedir({ aplis: APLIS })).status).toBe(201);
    });

    it('login do apLIS que já existe: 409 do próprio preparo, nada é criado', async () => {
      const ap = depsAplis({ consultarModeloELogin: async () => ({ modelo: MODELO, existe: true }) });
      const lp = depsLabpoints();
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS }, ap, lp);
      expect(r.status).toBe(409);
      expect(lp.criarConta).not.toHaveBeenCalled();
    });
  });

  describe('falhas na criação (cada sistema é independente)', () => {
    it('LabPoints falha e o apLIS cria: 201, sucesso do que deu certo e aviso do que não deu', async () => {
      const lp = depsLabpoints({ criarConta: vi.fn(async () => ({ status: 'indisponivel' as const, mensagem: 'LabPoints fora', avisos: [] })) });
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS }, depsAplis(), lp);

      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({
        success: true,
        labpoints: { status: 'indisponivel' },
        aplis: { status: 'criado' },
      });
      expect((r.payload.warnings as string[]).join(' ')).toMatch(/LabPoints não foi criada/);
      expect(emails).toEqual([]);
    });

    it('apLIS falha e o LabPoints cria: 201 com o aplis pendente', async () => {
      const ap = depsAplis({ salvar: async () => ({ sucesso: false, msg: 'recusado', idUsuario: null }) });
      const r = await pedir({ aplis: APLIS, labpoints: LABPOINTS }, ap, depsLabpoints());
      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({ success: true, labpoints: { status: 'criado' } });
      expect((r.payload.aplis as { status: string }).status).not.toBe('criado');
    });

    it('nada foi criado (só LabPoints, e ele falhou): o status e a mensagem são os da falha', async () => {
      const lp = depsLabpoints({ criarConta: vi.fn(async () => ({ status: 'indisponivel' as const, mensagem: 'LabPoints fora', avisos: [] })) });
      const r = await pedir({ labpoints: LABPOINTS }, depsAplis(), lp);
      expect(r.status).toBe(502);
      expect(r.payload).toMatchObject({ success: false, error: 'LabPoints fora', labpoints: { status: 'indisponivel' } });
    });

    it('conta criada mas SMTP fora: 201, emailSent false e aviso para usar "Esqueci minha senha"', async () => {
      emailOk = false;
      const r = await pedir({ labpoints: LABPOINTS });
      expect(r.status).toBe(201);
      expect(r.payload).toMatchObject({ emailSent: false });
      expect((r.payload.warnings as string[]).join(' ')).toMatch(/Esqueci minha senha/);
    });
  });
});

// ═══ criar: duplicidade antes de criar o Flow ═══════════════════════════════
describe("modo 'criar': recusa duplicados antes de criar a conta do Flow", () => {
  const ENTRADA = { ...PESSOA, department: 'Faturamento' };

  it('o e-mail já tem conta no LabPoints: 409 e NADA é criado (nem o Flow)', async () => {
    const lp = depsLabpoints({ consultarEmail: vi.fn(async () => ({ ok: true as const, existe: true, setor: 'ti' })) });
    const r = await createUserFlow('tok', { ...ENTRADA, labpoints: LABPOINTS }, depsAplis(), lp);

    expect(r.status).toBe(409);
    expect(String(r.payload.error)).toMatch(/LabPoints.*Nada foi criado/);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
    expect(lp.criarConta).not.toHaveBeenCalled();
    expect(emails).toEqual([]);
  });

  it('o CPF já é de um usuário ativo do apLIS: 409 e NADA é criado', async () => {
    encontradosAplis = [{ login: 'maria.antiga', nome: 'Maria da Silva', inativo: false, por: ['cpf'] }];
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS }, depsAplis(), depsLabpoints());

    expect(r.status).toBe(409);
    expect(String(r.payload.error)).toMatch(/apLIS.*maria\.antiga/);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it('sem duplicado: segue o fluxo de sempre (Flow, LabPoints, e-mail, apLIS)', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS, labpoints: LABPOINTS }, depsAplis(), depsLabpoints());
    expect(r.status).toBe(201);
    expect(ordem).toEqual([
      'aplis:ler', 'aplis:buscar',
      'lp:setores', 'lp:consultar',
      'flow:criar', 'lp:criar', 'email:welcome_new_user',
      'aplis:reservar', 'aplis:salvar', 'aplis:CRIADO',
    ]);
  });
});
