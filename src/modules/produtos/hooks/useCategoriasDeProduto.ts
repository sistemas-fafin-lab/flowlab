// Categorias de produto pelo react-query (ADR 0002). A busca lê a categoria de todos os
// produtos e tira a lista sem repetição; a chave é compartilhada por quem precisar dela
// (gestão de Solicitações e, na issue 06, Lista e Adicionar produto).

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { categoriasDistintas } from '../domain/categorias';

export const chavesCategoriasDeProduto = {
  lista: ['produtos', 'categorias'] as const,
};

async function listarCategorias(): Promise<string[]> {
  const { data, error } = await supabase.from('products').select('category');
  if (error) throw error;
  return categoriasDistintas((data ?? []).map(p => p.category));
}

export function useCategoriasDeProduto() {
  return useQuery({ queryKey: chavesCategoriasDeProduto.lista, queryFn: listarCategorias });
}
