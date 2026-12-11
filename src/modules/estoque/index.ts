// Estoque: regras puras e chaves do react-query dos dados que o useInventory
// (src/hooks/useInventory.ts) lê e grava.

export { chavesInventario } from './chaves';
export { calcularDadosDashboard, calcularMetricasFinanceiras } from './domain/metricas';
export { locaisCentrais, quantidadeReposicaoSugerida } from './domain/reposicao';
export { somarSaldoPorProduto } from './domain/saldos';
export {
  colunasEpi,
  extrairCaminhoAnexo,
  mapChangeLogRow,
  mapLocationRow,
  mapMovementRow,
  mapProductRow,
  mapQuotationRows,
  mapRequestRow,
  mapSupplierRow,
  mapSupplierRows,
} from './domain/mapeadores';
