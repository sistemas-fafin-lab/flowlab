// Notificações: os templates de e-mail, o que o painel administrativo busca e as regras
// puras da lista do sino. As telas (o painel, o gerenciador de templates e o sino) continuam
// em src/components, e a Central (useNotificationCenter) em src/hooks.

export { templateEscolhido, TEMPLATE_PADRAO } from './domain/templates';
export {
  atualizarNotificacao,
  contarNaoLidas,
  inserirNotificacao,
  LIMITE_DA_CENTRAL,
  marcarNotificacaoComoLida,
  marcarTodasComoLidas,
  type NotificationModule,
  type NotificationType,
  type UserNotification,
} from './domain/central';
export {
  useTemplatesDeNotificacao,
  useCriarTemplateDeNotificacao,
  useEditarTemplateDeNotificacao,
  useExcluirTemplateDeNotificacao,
  type TemplateDeNotificacao,
  type CamposDoTemplate,
} from './hooks/useTemplatesDeNotificacao';
export {
  chavesPainelDeNotificacoes,
  useDestinatarios,
  useUltimasNotificacoesEnviadas,
  type Destinatario,
  type NotificacaoEnviada,
} from './hooks/usePainelDeNotificacoes';
