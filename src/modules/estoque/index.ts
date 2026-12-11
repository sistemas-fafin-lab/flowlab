// Estoque: regras puras e chaves do react-query dos dados que o useInventory
// (src/hooks/useInventory.ts) lê e grava.

export { chavesInventario } from './chaves';
export { calcularDadosDashboard, calcularMetricasFinanceiras } from './domain/metricas';
export {
  DEPARTAMENTO_ESTOQUE_CENTRAL,
  locaisCentrais,
  quantidadeReposicaoSugerida,
} from './domain/reposicao';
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
