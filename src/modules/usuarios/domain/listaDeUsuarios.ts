import type { Department, UserProfile } from '../../../types';

export interface LinhaCargoPerfil {
  id: string;
  name: string;
  permissions: string[] | null;
}

export interface LinhaPerfilUsuario {
  id: string;
  email: string;
  name: string;
  department: Department;
  created_at: string;
  updated_at: string;
  custom_role_id: string | null;
  disabled_at: string | null;
  deleted_at: string | null;
  custom_roles: LinhaCargoPerfil | LinhaCargoPerfil[] | null;
}

export interface LinhaCpfUsuario {
  id: string;
  cpf: string | null;
}

/**
 * Junta as linhas de `user_profiles` (com o cargo) aos CPFs devolvidos pela RPC
 * `usuarios_cpfs`. Quando a lista de CPFs vem vazia ou ausente (por exemplo se a RPC
 * falhar), todos os usuários seguem com `cpf: null`.
 */
export function juntarUsuariosComCpfs(
  perfis: readonly LinhaPerfilUsuario[],
  cpfs?: readonly LinhaCpfUsuario[] | null,
): UserProfile[] {
  const cpfPorId = new Map<string, string | null>(
    (cpfs ?? []).map((item) => [item.id, item.cpf]),
  );

  return perfis.map((user) => {
    const customRole = Array.isArray(user.custom_roles)
      ? user.custom_roles[0] ?? null
      : user.custom_roles;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      department: user.department,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
      customRoleId: user.custom_role_id ?? undefined,
      permissions: customRole?.permissions || [],
      roleName: customRole?.name,
      disabledAt: user.disabled_at,
      deletedAt: user.deleted_at,
      cpf: cpfPorId.get(user.id) ?? null,
    };
  });
}
