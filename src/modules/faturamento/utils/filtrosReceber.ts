// Regras puras do modal de filtros do Contas a Receber (FiltrosReceber).

import type { DashboardReceberFiltros } from '../types';

/** Valores sugeridos pelo banco (códigos de lote, números de nota), sem vazios
 *  nem repetidos, na ordem em que vieram, e sem o que já virou pílula no campo. */
export function normalizarSugestoes(
  valores: readonly (string | null | undefined)[],
  jaEscolhidos: readonly string[] = [],
): string[] {
  return Array.from(new Set(valores.filter((v): v is string => Boolean(v)))).filter(
    (v) => !jaEscolhidos.includes(v),
  );
}

/** Termos novos de um rascunho digitado ou colado. Vírgula e ponto-e-vírgula
 *  separam: colar "6423, 6424" de uma planilha é o caminho mais provável de
 *  chegar com vários códigos. */
export function novosTermos(bruto: string, existentes: readonly string[]): string[] {
  return bruto
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter((t) => t !== '' && !existentes.includes(t));
}

/** Quantos valores de recorte estão escolhidos. O período fica fora: sempre tem
 *  valor (nasce nos últimos 3 meses) e apareceria como "1 filtro" na tela
 *  recém-aberta, sem ninguém ter filtrado nada. */
export function contarRecortes(filtros: Pick<DashboardReceberFiltros, 'operadoraIds' | 'lotes' | 'notas'>): number {
  return filtros.operadoraIds.length + filtros.lotes.length + filtros.notas.length;
}

/** Data inicial depois da final: a consulta não devolveria nada, e o operador
 *  não teria como perceber pelos números. Datas ISO comparam como texto. */
export function periodoInvertido(filtros: Pick<DashboardReceberFiltros, 'desde' | 'ate'>): boolean {
  return filtros.desde > filtros.ate;
}
