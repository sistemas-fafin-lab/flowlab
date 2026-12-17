// Categorias do menu lateral (`module_categories`) pelo react-query (ADR 0002).
// Usado pela moldura (`Layout.tsx`), que está no pacote principal — por isso este arquivo
// não importa telas nem o índice de nenhum módulo (regra da Fase 1).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';

export interface CategoriaDoMenu {
  id: string;
  name: string;
  sort_order: number;
  items: string[];
}

export const chavesCategoriasDoMenu = {
  lista: ['menu', 'categorias'] as const,
};

interface LinhaCategoriaDoMenu {
  id: string;
  name: string;
  sort_order: number;
  items: string[] | null;
}

async function lerCategoriasDoMenu(): Promise<CategoriaDoMenu[]> {
  const { data, error } = await supabase
    .from('module_categories')
    .select('*')
    .order('sort_order');
  if (error) throw error;
  return ((data ?? []) as LinhaCategoriaDoMenu[]).map(row => ({
    id: row.id,
    name: row.name,
    sort_order: row.sort_order,
    items: row.items || [],
  }));
}

async function salvarCategoriasDoMenu(novasCategorias: CategoriaDoMenu[]): Promise<void> {
  for (let i = 0; i < novasCategorias.length; i++) {
    const cat = novasCategorias[i];
    const { error } = await supabase.from('module_categories').upsert(
      { id: cat.id, name: cat.name, sort_order: i, items: cat.items },
      { onConflict: 'id' },
    );
    if (error) throw error;
  }
  const currentIds = novasCategorias.map(c => c.id);
  const { error } = await supabase
    .from('module_categories')
    .delete()
    .not('id', 'in', `(${currentIds.join(',')})`);
  if (error) throw error;
}

/** Categorias personalizadas do menu; lista vazia ou erro faz o Layout usar o padrão. */
export function useCategoriasDoMenu() {
  return useQuery({
    queryKey: chavesCategoriasDoMenu.lista,
    queryFn: lerCategoriasDoMenu,
  });
}

/**
 * Grava as categorias do menu: atualiza o cache antes de enviar (sem piscar) e invalida
 * ao terminar para sincronizar com o banco (inclusive se a exclusão falhar).
 */
export function useSalvarCategoriasDoMenu() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarCategoriasDoMenu,
    onMutate: async (novasCategorias) => {
      await queryClient.cancelQueries({ queryKey: chavesCategoriasDoMenu.lista });
      queryClient.setQueryData<CategoriaDoMenu[]>(
        chavesCategoriasDoMenu.lista,
        novasCategorias.map((c, i) => ({ ...c, sort_order: i })),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: chavesCategoriasDoMenu.lista });
    },
  });
}
