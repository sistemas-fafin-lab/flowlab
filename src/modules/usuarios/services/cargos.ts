// Leituras e gravações de cargos (`custom_roles`) na gestão de Usuários.
// Permissões no banco: SELECT para qualquer logado; INSERT/UPDATE/DELETE exigem
// `canManageRoles` e cargos de sistema não podem ser excluídos.

import { supabase } from '../../../lib/supabase';
import type { CustomRole } from '../../../types';

interface LinhaCargo {
  id: string;
  name: string;
  description: string | null;
  permissions: string[] | null;
  is_system: boolean;
  created_at: string;
  updated_at: string;
  board_id: string | null;
}

export interface DadosCargo {
  name: string;
  description: string;
  permissions: string[];
  boardId?: string | null;
}

/** Lista cargos com os de sistema primeiro e, em seguida, em ordem alfabética por nome. */
export async function listarCargos(): Promise<CustomRole[]> {
  const { data, error } = await supabase
    .from('custom_roles')
    .select('*')
    .order('is_system', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw error;

  return ((data ?? []) as LinhaCargo[]).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    permissions: r.permissions || [],
    isSystem: r.is_system,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    boardId: r.board_id ?? null,
  }));
}

export async function criarCargo(dados: DadosCargo): Promise<void> {
  const { error } = await supabase
    .from('custom_roles')
    .insert({
      name: dados.name.trim(),
      description: dados.description.trim() || null,
      permissions: dados.permissions,
      board_id: dados.boardId || null,
      is_system: false,
    });

  if (error) throw error;
}

export async function editarCargo(id: string, dados: DadosCargo): Promise<void> {
  const { data, error } = await supabase
    .from('custom_roles')
    .update({
      name: dados.name.trim(),
      description: dados.description.trim() || null,
      permissions: dados.permissions,
      board_id: dados.boardId || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id');

  if (error) throw error;
  // A RLS recusa sem erro (0 linhas) quem não tem canManageRoles.
  if (!data?.length) throw new Error('Sem permissão para alterar cargos.');
}

export async function excluirCargo(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('custom_roles')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) throw error;
  if (!data?.length) throw new Error('Sem permissão para excluir cargos, ou o cargo é de sistema.');
}
