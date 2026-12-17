// Templates de notificação: qual template o painel usa para o e-mail.

export const TEMPLATE_PADRAO = 'system_notification';

/**
 * O template que vale para o e-mail: o escolhido, se ainda está na lista; senão o
 * padrão; senão o primeiro. Assim, quando o gerenciador exclui ou muda o slug do
 * template escolhido, o painel não fica apontando para um slug que não existe.
 * Com a lista vazia (carregando ou sem templates), fica o escolhido.
 */
export function templateEscolhido(templates: readonly { slug: string }[], escolhido: string): string {
  if (templates.length === 0) return escolhido;
  if (templates.some((t) => t.slug === escolhido)) return escolhido;
  if (templates.some((t) => t.slug === TEMPLATE_PADRAO)) return TEMPLATE_PADRAO;
  return templates[0].slug;
}
