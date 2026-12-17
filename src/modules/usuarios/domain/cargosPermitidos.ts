import { hasPermission } from '../../../utils/permissions';

export interface CargoComPermissoes {
  permissions?: readonly string[] | null;
}

/**
 * Filtra os cargos que quem cadastra pode atribuir a um novo usuário (espelha a trava
 * de `/api/users/create`): com `canManageRoles`, todos; sem, apenas os cargos cujas
 * permissões estão todas entre as de quem cadastra.
 */
export function cargosQuePodeDar<T extends CargoComPermissoes>(
  cargos: readonly T[],
  permissoesDeQuemCadastra: readonly string[],
): T[] {
  if (hasPermission([...permissoesDeQuemCadastra], 'canManageRoles')) {
    return [...cargos];
  }
  const permitidas = new Set(permissoesDeQuemCadastra);
  return cargos.filter((cargo) => (cargo.permissions ?? []).every((p) => permitidas.has(p)));
}
