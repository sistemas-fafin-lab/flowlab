// Retirada de uma solicitação: de qual local o produto sai e se vai para o local do setor
// (transferência) ou sai do estoque (baixa direta). Regra tirada da tela sem mudança.

import { DepartmentLabels, type ProductStock, type StockLocation } from '../../../types';

/**
 * Departamento dos locais do almoxarifado central ("Estoque" e "Depósito"). A quantidade
 * disponível para solicitar e retirar vem só daqui, não do total do produto (que soma
 * também os departamentos setoriais).
 */
export const DEPARTAMENTO_DO_ALMOXARIFADO = 'Estoque';

/** Ids dos locais do almoxarifado: os do departamento Estoque e o principal. */
export function locaisDoAlmoxarifado(locais: StockLocation[]): string[] {
  return locais.filter(l => l.department === DEPARTAMENTO_DO_ALMOXARIFADO || l.isPrincipal).map(l => l.id);
}

export type DestinoDaRetirada =
  | { tipo: 'transfer'; origem: string | undefined; destino: string }
  | { tipo: 'out'; origem: string | undefined };

/**
 * O setor que tem um local que controla o consumo (e guarda saldo) recebe por transferência;
 * os outros, baixa direta. A origem é o local do almoxarifado com mais saldo do produto, ou o
 * principal se nenhum tiver; nunca um local setorial, senão a retirada sairia do estoque de
 * outro setor.
 *
 * @param departamento o da solicitação, como código ('BIOLOGIA_MOLECULAR') ou como rótulo
 *   ('Biologia Molecular'); os locais guardam o rótulo.
 * @param saldos o saldo do produto em cada local.
 */
export function destinoDaRetirada(
  departamento: string | undefined,
  locais: StockLocation[],
  saldos: ProductStock[],
): DestinoDaRetirada {
  const almoxarifado = locaisDoAlmoxarifado(locais);
  const rotulo = departamento
    ? ((DepartmentLabels as Record<string, string>)[departamento] ?? departamento)
    : undefined;
  const localDoSetor = locais.find(
    l => (l.department === rotulo || l.department === departamento) && l.controlaConsumo && l.rastreavel,
  );

  const comSaldo = saldos
    .filter(s => s.quantity > 0 && almoxarifado.includes(s.locationId))
    .sort((a, b) => b.quantity - a.quantity);
  const origem = comSaldo[0]?.locationId ?? locais.find(l => l.isPrincipal)?.id;

  // O próprio almoxarifado pedindo não transfere para si mesmo: o saldo não mudaria.
  if (localDoSetor && !almoxarifado.includes(localDoSetor.id)) {
    return { tipo: 'transfer', origem, destino: localDoSetor.id };
  }
  return { tipo: 'out', origem };
}
