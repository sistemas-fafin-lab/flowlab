// Categorias de produto: a lista sem repetição, tirada da categoria de cada produto.

/** Cada categoria uma vez, na ordem em que aparece; produto sem categoria não entra. */
export function categoriasDistintas(categorias: readonly (string | null | undefined)[]): string[] {
  return [...new Set(categorias.filter((c): c is string => !!c))];
}
