// Catálogo compartilhado de exames ativos (ac_exames) via react-query (ADR 0002).
// Compartilhado entre RecoletasPage, CulturasPage (derivando is_cultura via função
// pura) e PainelColetasPage para evitar buscas repetidas do catálogo (~530 linhas).

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import type { ExameAtivo } from '../domain/exames';

export const chavesExamesAtivos = {
  ativos: ['analises-clinicas', 'exames', 'ativos'] as const,
};

async function listarExamesAtivos(): Promise<ExameAtivo[]> {
  const { data, error } = await supabase
    .from('ac_exames')
    .select('id, nome, mnemonico, material, is_cultura')
    .eq('ativo', true)
    .order('nome');
  if (error) throw new Error(error.message);
  return (data ?? []) as ExameAtivo[];
}

export function useExamesAtivos() {
  return useQuery({
    queryKey: chavesExamesAtivos.ativos,
    queryFn: listarExamesAtivos,
  });
}
