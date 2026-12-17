import { describe, expect, it } from 'vitest';
import { templateEscolhido } from './templates';

const t = (slug: string) => ({ slug });

describe('templateEscolhido', () => {
  it('mantém o template escolhido enquanto ele está na lista', () => {
    expect(templateEscolhido([t('boas_vindas'), t('system_notification')], 'boas_vindas')).toBe('boas_vindas');
  });

  it('se o escolhido saiu da lista (excluído ou com slug novo), volta para o padrão', () => {
    expect(templateEscolhido([t('boas_vindas'), t('system_notification')], 'antigo')).toBe('system_notification');
  });

  it('sem o padrão na lista, usa o primeiro template', () => {
    expect(templateEscolhido([t('alerta'), t('boas_vindas')], 'system_notification')).toBe('alerta');
  });

  it('com a lista vazia (carregando ou sem templates), fica o escolhido', () => {
    expect(templateEscolhido([], 'system_notification')).toBe('system_notification');
  });
});
