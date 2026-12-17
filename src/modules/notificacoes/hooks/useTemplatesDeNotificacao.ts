// Templates de notificação pelo react-query (ADR 0002). O gerenciador e o painel leem
// a mesma busca (todos os campos, em ordem de nome); criar, editar e excluir invalidam
// essa chave, e o painel recebe a lista nova ao fechar o gerenciador, sem recarregar.
// A função de e-mail da API lê os templates no servidor por conta própria.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';

export interface TemplateDeNotificacao {
  id: string;
  slug: string;
  name: string;
  subject_template: string;
  body_html: string;
  created_at: string;
}

export type CamposDoTemplate = Pick<TemplateDeNotificacao, 'slug' | 'name' | 'subject_template' | 'body_html'>;

export const chavesTemplatesDeNotificacao = {
  lista: ['notificacoes', 'templates'] as const,
};

async function listarTemplates(): Promise<TemplateDeNotificacao[]> {
  const { data, error } = await supabase.from('notification_templates').select('*').order('name');
  if (error) throw error;
  return data ?? [];
}

async function criarTemplate(campos: CamposDoTemplate): Promise<void> {
  const { error } = await supabase.from('notification_templates').insert(campos);
  if (error) throw error;
}

async function editarTemplate({ id, ...campos }: CamposDoTemplate & { id: string }): Promise<void> {
  const { error } = await supabase.from('notification_templates').update(campos).eq('id', id);
  if (error) throw error;
}

async function excluirTemplate(id: string): Promise<void> {
  const { error } = await supabase.from('notification_templates').delete().eq('id', id);
  if (error) throw error;
}

/** Todos os templates, em ordem de nome. */
export function useTemplatesDeNotificacao() {
  return useQuery({
    queryKey: chavesTemplatesDeNotificacao.lista,
    queryFn: listarTemplates,
  });
}

function useGravarTemplate<T>(gravar: (entrada: T) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: gravar,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesTemplatesDeNotificacao.lista }),
  });
}

export function useCriarTemplateDeNotificacao() {
  return useGravarTemplate(criarTemplate);
}

export function useEditarTemplateDeNotificacao() {
  return useGravarTemplate(editarTemplate);
}

export function useExcluirTemplateDeNotificacao() {
  return useGravarTemplate(excluirTemplate);
}
