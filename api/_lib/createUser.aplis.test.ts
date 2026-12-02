import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DependenciasAplis } from './aplisSite/criarUsuarioAplis.js';
import { HORARIO_LIVRE, type ModeloAplis } from './aplisSite/usuario.js';

// ── Supabase falso ──────────────────────────────────────────────────────────
// Só o que o createUserFlow usa. `ordem` mostra a sequência entre Flow e apLIS.
const ordem: string[] = [];
let permissoes: string[] = ['canManageUsers'];
let donoDoCpf: { name: string; email: string } | null = null;
let contaDoFlow: { id: string } | null = null;

const supabaseFalso = {
  auth: {
    getUser: async () => ({ data: { user: { id: 'admin-1' } }, error: null }),
    admin: {
      createUser: vi.fn(async () => {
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
          maybeSingle: async () => ({ data: colunas === 'id' ? contaDoFlow : donoDoCpf, error: null }),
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
  sendTemplatedEmail: vi.fn(async () => {
    ordem.push('flow:email');
    return { success: true };
  }),
}));

const { createUserFlow } = await import('./createUser.js');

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
    ...ajuste,
  };
}

const ENTRADA = { name: 'Maria da Silva', email: 'Maria@Lab.com', cpf: '529.982.247-25', department: 'Recepção' };
const APLIS = { login: 'maria.silva', modelo: 'ana.modelo', senhaInicial: 'senha-boa-1', confirmoAtencao: false };

beforeEach(() => {
  ordem.length = 0;
  permissoes = ['canManageUsers'];
  donoDoCpf = null;
  contaDoFlow = null;
  vi.clearAllMocks();
});

describe('createUserFlow sem o bloco aplis', () => {
  it('continua igual: 201 com userId, emailSent e warnings, e nada do apLIS é tocado', async () => {
    const consultar = vi.fn();
    const r = await createUserFlow('tok', ENTRADA, depsAplis({ consultarModeloELogin: consultar }));
    expect(r.status).toBe(201);
    expect(Object.keys(r.payload).sort()).toEqual(['emailSent', 'success', 'userId', 'warnings']);
    expect(consultar).not.toHaveBeenCalled();
    expect(ordem).toEqual(['flow:criar', 'flow:email']);
  });

  it('sem canManageUsers: 403 antes de qualquer coisa', async () => {
    permissoes = [];
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS }, depsAplis());
    expect(r.status).toBe(403);
    expect(ordem).toEqual([]);
  });

  it('modo desconhecido: 400', async () => {
    expect((await createUserFlow('tok', { ...ENTRADA, modo: 'apagar' as never }, depsAplis())).status).toBe(400);
  });
});

describe("modo 'previa'", () => {
  it('lê o modelo e devolve o resumo SEM criar conta nem gravar no apLIS, e sem a senha', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, modo: 'previa', aplis: APLIS }, depsAplis());
    expect(r.status).toBe(200);
    expect(r.payload).toMatchObject({ success: true, previa: true });
    expect((r.payload.aplis as { modelo: { login: string } }).modelo.login).toBe('ana.modelo');
    expect(ordem).toEqual(['aplis:ler']);
    expect(JSON.stringify(r.payload)).not.toContain('senha-boa-1');
  });

  it('sem o bloco aplis: 400', async () => {
    expect((await createUserFlow('tok', { ...ENTRADA, modo: 'previa' }, depsAplis())).status).toBe(400);
  });
});

describe("modo 'criar' com aplis", () => {
  it('confere o apLIS ANTES de criar a conta do Flow e grava o apLIS por último', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS }, depsAplis());
    expect(r.status).toBe(201);
    expect(ordem).toEqual(['aplis:ler', 'flow:criar', 'flow:email', 'aplis:reservar', 'aplis:salvar', 'aplis:CRIADO']);
    expect(r.payload).toMatchObject({ success: true, userId: 'novo-1', aplis: { status: 'criado', idUsuario: 123, login: 'maria.silva' } });
    expect(JSON.stringify(r.payload)).not.toContain('senha-boa-1');
  });

  it('problema no apLIS (modelo inexistente): 422 e NENHUMA conta é criada', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS }, depsAplis({ consultarModeloELogin: async () => ({ modelo: null, existe: false }) }));
    expect(r.status).toBe(422);
    expect(String(r.payload.error)).toMatch(/Nada foi criado/);
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it('CPF do Flow já usado: 409 sem sequer olhar o apLIS', async () => {
    donoDoCpf = { name: 'Outra Pessoa', email: 'o@x.com' };
    const r = await createUserFlow('tok', { ...ENTRADA, aplis: APLIS }, depsAplis());
    expect(r.status).toBe(409);
    expect(ordem).toEqual([]);
  });

  it('o apLIS recusa: a conta do Flow FICA, 201 com aviso e aplis.status = recusado', async () => {
    const r = await createUserFlow(
      'tok',
      { ...ENTRADA, aplis: APLIS },
      depsAplis({ salvar: async () => ({ sucesso: false, msg: 'Login já existe', idUsuario: null }) }),
    );
    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ success: true, userId: 'novo-1', aplis: { status: 'recusado', mensagem: 'Login já existe' } });
    expect((r.payload.warnings as string[]).join(' ')).toMatch(/conta do Flow foi criada, mas o usuário do apLIS não/);
    expect(supabaseFalso.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('resposta do apLIS perdida: 201, aplis.status = incerto', async () => {
    const r = await createUserFlow(
      'tok',
      { ...ENTRADA, aplis: APLIS },
      depsAplis({
        salvar: async () => {
          throw new TypeError('terminated');
        },
      }),
    );
    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ aplis: { status: 'incerto' } });
  });
});

describe("modo 'somente_aplis'", () => {
  it('sem conta do Flow com este e-mail e CPF: 404 e nada é criado no apLIS', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, modo: 'somente_aplis', aplis: APLIS }, depsAplis());
    expect(r.status).toBe(404);
    expect(ordem).toEqual([]);
  });

  it('com a conta do Flow: cria só o apLIS (201), sem tocar no Auth', async () => {
    contaDoFlow = { id: 'novo-1' };
    const r = await createUserFlow('tok', { ...ENTRADA, modo: 'somente_aplis', aplis: APLIS }, depsAplis());
    expect(r.status).toBe(201);
    expect(r.payload).toMatchObject({ success: true, aplis: { status: 'criado' } });
    expect(supabaseFalso.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it('o apLIS recusa de novo: 422 com o motivo no `error`', async () => {
    contaDoFlow = { id: 'novo-1' };
    const r = await createUserFlow(
      'tok',
      { ...ENTRADA, modo: 'somente_aplis', aplis: APLIS },
      depsAplis({ salvar: async () => ({ sucesso: false, msg: 'Sem permissão', idUsuario: null }) }),
    );
    expect(r.status).toBe(422);
    expect(r.payload).toMatchObject({ success: false, error: 'Sem permissão' });
  });
});
