// Leituras e gravações de projetos de TI (`it_projects`).
// Permissões no banco: SELECT para qualquer logado; INSERT exige `created_by = auth.uid()`;
// UPDATE e DELETE exigem `canManageIT`.

import { supabase } from '../../../lib/supabase';
import type { ITProject } from '../types';

export interface DadosProjetoTI {
  name: string;
  description: string;
  color: string;
}

export interface DadosCriarProjetoTI extends DadosProjetoTI {
  created_by: string;
}

function montarPayloadProjeto(dados: DadosProjetoTI) {
  return {
    name: dados.name.trim(),
    description: dados.description.trim() || null,
    color: dados.color,
  };
}

export async function listarProjetosTI(): Promise<ITProject[]> {
  const { data, error } = await supabase
    .from('it_projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as ITProject[];
}

export async function criarProjetoTI(dados: DadosCriarProjetoTI): Promise<ITProject> {
  const { data, error } = await supabase
    .from('it_projects')
    .insert({
      ...montarPayloadProjeto(dados),
      created_by: dados.created_by,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as ITProject;
}

export async function editarProjetoTI(id: string, dados: DadosProjetoTI): Promise<void> {
  const { error } = await supabase
    .from('it_projects')
    .update(montarPayloadProjeto(dados))
    .eq('id', id);

  if (error) throw error;
}

export async function excluirProjetoTI(id: string): Promise<void> {
  const { error } = await supabase
    .from('it_projects')
    .delete()
    .eq('id', id);

  if (error) throw error;
}
