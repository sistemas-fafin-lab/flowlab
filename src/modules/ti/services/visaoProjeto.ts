// Leitura e gravação da visão estratégica do projeto (`it_project_visions`).
// Permissões no banco: SELECT para qualquer logado; INSERT, UPDATE e DELETE exigem `canManageIT`.

import { supabase } from '../../../lib/supabase';
import type { DadosVisaoProjeto } from '../domain/visaoProjeto';
import type { ITProjectVision } from '../types';

export interface EntradaSalvarVisaoProjeto {
  id?: string | null;
  dados: DadosVisaoProjeto;
}

export async function lerVisaoProjetoTI(projetoId: string): Promise<ITProjectVision | null> {
  const { data, error } = await supabase
    .from('it_project_visions')
    .select('*')
    .eq('project_id', projetoId)
    .maybeSingle();

  if (error) throw error;
  return (data as ITProjectVision | null) ?? null;
}

export async function salvarVisaoProjetoTI({ id, dados }: EntradaSalvarVisaoProjeto): Promise<void> {
  if (id) {
    const { error } = await supabase
      .from('it_project_visions')
      .update(dados)
      .eq('id', id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase
    .from('it_project_visions')
    .insert(dados);

  if (error) throw error;
}
