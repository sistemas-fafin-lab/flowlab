// Leituras, uploads e exclusões de anexos de chamados de TI (`it_task_attachments` + bucket `it-attachments`).
// Permissões no banco (20261216170000): SELECT para quem lê o chamado; INSERT exige
// `user_id = auth.uid()`; DELETE (registro e arquivo) para quem enviou ou `canManageIT`.

import { supabase } from '../../../lib/supabase';
import {
  BUCKET_ANEXOS_CHAMADOS_TI,
  caminhoAnexoNoBucket,
  caminhoDoBucketPelaUrl,
} from '../domain/anexos';
import type { ITTaskAttachment } from '../types';

export interface DadosEnviarAnexoChamadoTI {
  chamadoId: string;
  userId: string;
  arquivo: File;
}

export interface DadosExcluirAnexoChamadoTI {
  id: string;
  fileUrl: string;
}

export async function listarAnexosChamadoTI(chamadoId: string): Promise<ITTaskAttachment[]> {
  const { data, error } = await supabase
    .from('it_task_attachments')
    .select('*')
    .eq('task_id', chamadoId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as ITTaskAttachment[];
}

export async function enviarAnexoChamadoTI({
  chamadoId,
  userId,
  arquivo,
}: DadosEnviarAnexoChamadoTI): Promise<void> {
  const caminho = caminhoAnexoNoBucket(userId, chamadoId, arquivo.name);

  const { error: uploadError } = await supabase.storage
    .from(BUCKET_ANEXOS_CHAMADOS_TI)
    .upload(caminho, arquivo, { cacheControl: '3600', upsert: false });

  if (uploadError) throw uploadError;

  const { data: urlData } = supabase.storage
    .from(BUCKET_ANEXOS_CHAMADOS_TI)
    .getPublicUrl(caminho);

  const { error: dbError } = await supabase.from('it_task_attachments').insert({
    task_id: chamadoId,
    user_id: userId,
    file_url: urlData.publicUrl,
    file_name: arquivo.name,
    file_size: arquivo.size,
  });

  if (dbError) throw dbError;
}

export async function excluirAnexoChamadoTI({
  id,
  fileUrl,
}: DadosExcluirAnexoChamadoTI): Promise<void> {
  // Registro primeiro, conferindo que o banco apagou: sem permissão a RLS apaga zero linhas
  // sem erro, e apagar o arquivo antes deixava o anexo com o link quebrado (issue 33).
  const { data, error } = await supabase.from('it_task_attachments').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error('Você não pode excluir este anexo: só quem enviou ou a equipe de TI.');
  }

  const caminho = caminhoDoBucketPelaUrl(fileUrl);
  if (!caminho) return;
  const { error: erroArquivo } = await supabase.storage.from(BUCKET_ANEXOS_CHAMADOS_TI).remove([caminho]);
  // O anexo já saiu da lista; o arquivo que ficou no bucket não aparece para ninguém.
  if (erroArquivo) console.error('Anexo excluído, mas o arquivo ficou no bucket:', caminho, erroArquivo.message);
}
