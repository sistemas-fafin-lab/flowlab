// Notificações: os templates de e-mail e o que o painel administrativo busca. As telas
// (o painel e o gerenciador de templates) continuam em src/components.

export { templateEscolhido, TEMPLATE_PADRAO } from './domain/templates';
export {
  useTemplatesDeNotificacao,
  useCriarTemplateDeNotificacao,
  useEditarTemplateDeNotificacao,
  useExcluirTemplateDeNotificacao,
  type TemplateDeNotificacao,
  type CamposDoTemplate,
} from './hooks/useTemplatesDeNotificacao';
export {
  useDestinatarios,
  useUltimasNotificacoesEnviadas,
  type Destinatario,
  type NotificacaoEnviada,
} from './hooks/usePainelDeNotificacoes';
