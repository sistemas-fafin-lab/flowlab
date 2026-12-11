// Regras puras da reposição de estoque (solicitação automática a partir do Monitor de Validade).

import type { StockLocation } from '../../../types';

/** Departamento dos locais do almoxarifado central. */
export const DEPARTAMENTO_ESTOQUE_CENTRAL = 'Estoque';

/** Quantidade pedida na reposição automática: o dobro do estoque mínimo, no mínimo 10. */
export function quantidadeReposicaoSugerida(minStock: number): number {
  return Math.max(minStock * 2, 10);
}

/** Ids dos locais do almoxarifado central (Estoque/Depósito): departamento Estoque ou local principal. */
export function locaisCentrais(locations: StockLocation[]): string[] {
  return locations
    .filter(l => l.department === DEPARTAMENTO_ESTOQUE_CENTRAL || l.isPrincipal)
    .map(l => l.id);
}
