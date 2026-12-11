// Chaves do react-query dos conjuntos que o useInventory lê (ADR 0002): cada uma começa
// pela área. As mutações do useInventory também invalidam chaves de outros módulos
// (categorias, contadores da Home, previsão de entrega), importadas dos hooks de lá.

export const chavesInventario = {
  produtos: ['estoque', 'produtos'] as const,
  movimentacoes: ['estoque', 'movimentacoes'] as const,
  locais: ['estoque', 'locais'] as const,
  alteracoes: ['estoque', 'alteracoes'] as const,
  cotacoes: ['estoque', 'cotacoes'] as const,
  solicitacoes: ['solicitacoes', 'lista'] as const,
  fornecedores: ['fornecedores', 'lista'] as const,
};
