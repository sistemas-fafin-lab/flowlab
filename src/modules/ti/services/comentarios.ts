// Leituras e gravações de comentários de chamados de TI (`it_task_comments`).
// Permissões no banco: SELECT para qualquer logado; INSERT exige `user_id = auth.uid()`.

import { descartarAnexosIT, enviarAnexosIT } from '../../../lib/itStorage';
import { supabase } from '../../../lib/supabase';
import type { AnexoIT } from '../../../utils/itAnexos';
import { normalizarComentarioChamado, type LinhaComentarioChamado } from '../domain/comentarios';
import type { ITTaskComment } from '../types';

export interface DadosEnviarComentarioChamadoTI {
  chamadoId: string;
  userId: string;
  conteudo: string;
  arquivos?: File[];
}

export async function listarComentariosChamadoTI(chamadoId: string): Promise<ITTaskComment[]> {
  const { data, error } = await supabase
    .from('it_task_comments')
    .select('*, author:user_profiles!user_id(name)')
    .eq('task_id', chamadoId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return ((data ?? []) as LinhaComentarioChamado[]).map(normalizarComentarioChamado);
}

/**
 * Envia os anexos (se houver) e grava o comentário.
 * Se a gravação no banco falhar, descarta os arquivos que já subiram.
 */
export async function enviarComentarioChamadoTI({
  chamadoId,
  userId,
  conteudo,
  arquivos = [],
}: DadosEnviarComentarioChamadoTI): Promise<AnexoIT[]> {
  let enviados: AnexoIT[] = [];
  try {
    enviados = await enviarAnexosIT(arquivos, userId, chamadoId);
  } catch (erro) {
    throw new Error(erro instanceof Error ? erro.message : 'Não foi possível enviar os anexos.');
  }

  const { error } = await supabase.from('it_task_comments').insert({
    task_id: chamadoId,
    user_id: userId,
    content: conteudo,
    attachments: enviados,
  });

  if (error) {
    await descartarAnexosIT(enviados);
    throw new Error('Não foi possível enviar o comentário. Tente de novo.');
  }

  return enviados;
}
