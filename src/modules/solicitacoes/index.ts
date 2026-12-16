// Solicitações (SC/SM): o Período de solicitações, o chat, a Previsão de entrega e a baixa
// no estoque. A tela de gestão está em components/gestao (issue 24), com as regras em domain/
// (filtros, ações, período, retirada e exportação); a lista principal e as ações vêm do
// useInventory (react-query, chave ['solicitacoes', 'lista']).

export {
  departamentoDoPeriodo,
  periodoAberto,
  PERIODO_AREA_TECNICA,
  PERIODO_GERAL,
  type DepartamentoDoPeriodo,
  type PeriodoDeSolicitacoes,
} from './domain/periodo';
export { usePeriodoDeSolicitacoes, useSalvarPeriodoDeSolicitacoes } from './hooks/usePeriodoDeSolicitacoes';
export { lidaPorOutros, type MensagemDaSolicitacao } from './domain/mensagens';
export { useMensagensDaSolicitacao, useNaoLidasPorSolicitacao } from './hooks/useMensagensDaSolicitacao';
export { motivoParaBarrarBaixa, type BaixaBarrada, type SituacaoParaBaixa } from './domain/baixa';
export { chavesPrevisaoDeEntrega, usePrevisaoDeEntrega } from './hooks/usePrevisaoDeEntrega';
export {
  gravarRetirada,
  lerAssinaturaDeQuemRetirou,
  lerIdentificacaoEpiDosProdutos,
  lerSituacaoParaBaixa,
  lerSolicitacaoNaConfirmacao,
  type AssinaturaDeQuemRetirou,
  type RetiradaAGravar,
  type SolicitacaoNaConfirmacao,
} from './services/baixa';
export { avisarEstoqueDaNovaSolicitacao, avisarRejeicaoAQuemPediu } from './services/avisos';
export { default as GestaoDeSolicitacoes } from './components/gestao/GestaoDeSolicitacoes';
