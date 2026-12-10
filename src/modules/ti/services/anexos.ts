// Leituras, uploads e exclusões de anexos de chamados de TI (`it_task_attachments` + bucket `it-attachments`).
// Permissões no banco: SELECT para qualquer logado; INSERT exige `user_id = auth.uid()`;
// DELETE exige `user_id = auth.uid()` (a remoção no bucket ainda usa `it_attachments_delete`, ver issue 33).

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
  const caminho = caminhoDoBucketPelaUrl(fileUrl);
  if (caminho) {
    await supabase.storage.from(BUCKET_ANEXOS_CHAMADOS_TI).remove([caminho]);
  }

  const { error } = await supabase.from('it_task_attachments').delete().eq('id', id);
  if (error) throw error;
}
