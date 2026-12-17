// Categorias de produto: a lista sem repetição, tirada da categoria de cada produto.

/** Cada categoria uma vez, na ordem em que aparece; produto sem categoria não entra. */
export function categoriasDistintas(categorias: readonly (string | null | undefined)[]): string[] {
  return [...new Set(categorias.filter((c): c is string => !!c))];
}

/**
 * Opções de categoria para o cadastro de produto: sempre começa por `general`, seguida das
 * demais categorias do catálogo em ordem alfabética e, por fim, das novas categorias
 * criadas na tela antes de salvar — sem repetição.
 */
export function categoriasParaCadastro(
  categoriasDoCatalogo: readonly (string | null | undefined)[],
  extras: readonly (string | null | undefined)[] = [],
): string[] {
  const ordenadas = categoriasDistintas(categoriasDoCatalogo)
    .filter(c => c !== 'general')
    .sort((a, b) => a.localeCompare(b));
  return [...new Set(['general', ...ordenadas, ...categoriasDistintas(extras)])];
}
