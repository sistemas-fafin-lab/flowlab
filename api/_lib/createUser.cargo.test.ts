import { beforeEach, describe, expect, it, vi } from 'vitest';

// S-16 (auditoria 2026-12-03): quem tem só canManageUsers cadastrava uma conta nova
// já com o cargo Administrador (a rota grava com a chave de serviço e aceitava
// qualquer customRoleId). Regra: o cargo do usuário novo só pode ter permissões que
// quem cadastra já tem; acima disso, só com canManageRoles (a mesma chave que o
// banco exige para trocar o cargo de alguém, em perm_protege_perfil).

const SOLICITANTE = 'a0000000-0000-0000-0000-000000000003';
const CARGOS: Record<string, string[]> = {
  admin: ['canManageUsers', 'canManageRoles', 'canViewBilling'],
  recepcao: ['canAddRequests'],
};

let permissoes: string[] = [];
const criarConta = vi.fn(async () => ({ data: { user: { id: 'novo-1' } }, error: null }));
let perfilGravado: Record<string, unknown> | null = null;

const supabaseFalso = {
  auth: {
    getUser: async () => ({ data: { user: { id: 'gestor-1' } }, error: null }),
    admin: { createUser: criarConta, deleteUser: vi.fn(async () => ({ error: null })) },
  },
  from: (tabela: string) => {
    if (tabela === 'custom_roles') {
      return {
        select: () => {
          let id = '';
          const cadeia = {
            eq: (_c: string, v: string) => ((id = v), cadeia),
            maybeSingle: async () => ({ data: CARGOS[id] ? { permissions: CARGOS[id] } : null, error: null }),
          };
          return cadeia;
        },
      };
    }
    expect(tabela).toBe('user_profiles');
    return {
      select: () => {
        const cadeia = {
          eq: () => cadeia,
          single: async () => ({ data: { custom_roles: { permissions: permissoes } }, error: null }),
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return cadeia;
      },
      update: (patch: Record<string, unknown>) => {
        perfilGravado = patch;
        return { eq: () => ({ select: async () => ({ data: [{ id: 'novo-1' }], error: null }) }) };
      },
      insert: async () => ({ error: null }),
    };
  },
};

vi.mock('./supabase.js', () => ({ getSupabaseAdminClient: () => supabaseFalso }));
vi.mock('./email.js', () => ({
  isValidEmail: () => true,
  sendTemplatedEmail: vi.fn(async () => ({ success: true })),
}));

const { createUserFlow } = await import('./createUser.js');

const ENTRADA = { name: 'Maria da Silva', email: 'maria@lab.com', cpf: '529.982.247-25', department: 'Recepção' };

beforeEach(() => {
  permissoes = ['canManageUsers', 'canAddRequests'];
  perfilGravado = null;
  vi.clearAllMocks();
});

describe('createUserFlow: cargo do usuário novo', () => {
  it('sem canManageRoles, recusa um cargo com permissões que quem cadastra não tem, antes de criar a conta', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, customRoleId: 'admin' });
    expect(r.status).toBe(403);
    expect(criarConta).not.toHaveBeenCalled();
  });

  it('sem canManageRoles, aceita um cargo com permissões que quem cadastra já tem', async () => {
    const r = await createUserFlow('tok', { ...ENTRADA, customRoleId: 'recepcao' });
    expect(r.status).toBe(201);
    expect(perfilGravado?.custom_role_id).toBe('recepcao');
  });

  it('sem cargo informado, cai em Solicitante sem conferir permissões', async () => {
    permissoes = ['canManageUsers'];
    const r = await createUserFlow('tok', ENTRADA);
    expect(r.status).toBe(201);
    expect(perfilGravado?.custom_role_id).toBe(SOLICITANTE);
  });

  it('com canManageRoles, aceita qualquer cargo', async () => {
    permissoes = ['canManageUsers', 'canManageRoles'];
    const r = await createUserFlow('tok', { ...ENTRADA, customRoleId: 'admin' });
    expect(r.status).toBe(201);
  });

  it('cargo que não existe: 400, sem criar a conta', async () => {
    permissoes = ['canManageUsers', 'canManageRoles'];
    const r = await createUserFlow('tok', { ...ENTRADA, customRoleId: 'nao-existe' });
    expect(r.status).toBe(400);
    expect(criarConta).not.toHaveBeenCalled();
  });
});
