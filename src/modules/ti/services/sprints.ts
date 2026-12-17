// Leituras e gravações de sprints de TI (`it_sprints`).
// Permissões no banco: SELECT para qualquer logado; INSERT, UPDATE e DELETE exigem `canManageIT`.

import { supabase } from '../../../lib/supabase';
import type { ITSprint, ITSprintStatus } from '../types';

export interface DadosSprintTI {
  project_id: string;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  status: ITSprintStatus;
}

function montarPayloadSprint(dados: DadosSprintTI) {
  return {
    project_id: dados.project_id,
    name: dados.name.trim(),
    goal: dados.goal.trim() || null,
    start_date: dados.start_date || null,
    end_date: dados.end_date || null,
    status: dados.status,
  };
}

export async function listarSprintsTI(): Promise<ITSprint[]> {
  const { data, error } = await supabase
    .from('it_sprints')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as ITSprint[];
}

export async function criarSprintTI(dados: DadosSprintTI): Promise<void> {
  const { error } = await supabase
    .from('it_sprints')
    .insert(montarPayloadSprint(dados));

  if (error) throw error;
}

export async function editarSprintTI(id: string, dados: DadosSprintTI): Promise<void> {
  const { error } = await supabase
    .from('it_sprints')
    .update(montarPayloadSprint(dados))
    .eq('id', id);

  if (error) throw error;
}

export async function excluirSprintTI(id: string): Promise<void> {
  const { error } = await supabase
    .from('it_sprints')
    .delete()
    .eq('id', id);

  if (error) throw error;
}
