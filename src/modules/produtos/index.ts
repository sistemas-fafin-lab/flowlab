// Produtos: categorias compartilhadas (Lista, Adicionar produto, Solicitações) e
// importação por planilha. O catálogo e o estoque vêm do useInventory (react-query, issue 15).

export { categoriasDistintas, categoriasParaCadastro } from './domain/categorias';
export {
  dataSerialExcelParaIso,
  normalizarLinhaDaPlanilha,
  prepararImportacaoDeProdutos,
  type ItemImportacaoProduto,
  type ProdutoParaInserir,
  type ResultadoPreparacaoImportacao,
} from './domain/importacaoPlanilha';
export { chavesCategoriasDeProduto, useCategoriasDeProduto } from './hooks/useCategoriasDeProduto';
export {
  importarProdutos,
  type EntradaImportarProdutos,
  type ReceberEstoqueInicial,
  type ResultadoImportarProdutos,
} from './services/importacao';
