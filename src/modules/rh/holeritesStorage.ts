// src/modules/rh/holeritesStorage.ts
// Ponto único do nome do bucket privado de holerites e do helper de signed URL
// — usado tanto pela listagem RH (useHoleritesEnviados) quanto pelos
// recibos da ficha e do Meu perfil (useRecibosColaborador) e pelo envio
// consolidado (useEnvioHolerites), pra não espalhar a mesma string mágica.

import { supabase } from '../../lib/supabase';
import { montarTempPath, temporariosAntigos } from './utils/holeritesEnvio';

export const BUCKET_HOLERITES = 'colaborador-holerites';

/**
 * Signed URL de curta duração (60s) — nunca expõe o path direto no HTML.
 * `download: true` força o download (Content-Disposition); sem ele o PDF abre no navegador.
 */
export async function gerarSignedUrlHolerite(arquivoPath: string, download = false): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(BUCKET_HOLERITES)
    .createSignedUrl(arquivoPath, 60, download ? { download: true } : undefined);
  if (error || !data?.signedUrl) {
    console.error('Erro ao gerar signed URL do holerite:', error);
    return null;
  }
  return data.signedUrl;
}

/**
 * Sobe o PDF consolidado da folha em `_tmp/<uuid>.pdf`, onde fica até o RH
 * confirmar (o servidor fatia e move) ou cancelar (removerHoleriteTemporario).
 * Mesmo contrato de enviarArquivoDocumento (documentosStorage.ts).
 */
export async function enviarHoleriteTemporario(arquivo: File): Promise<{ path: string | null; erro: string | null }> {
  const path = montarTempPath(crypto.randomUUID());
  const { error } = await supabase.storage
    .from(BUCKET_HOLERITES)
    .upload(path, arquivo, { contentType: 'application/pdf' });
  if (error) {
    console.error('Erro ao enviar o PDF consolidado de holerites:', error);
    return { path: null, erro: error.message };
  }
  return { path, erro: null };
}

/**
 * Apaga os PDFs de `_tmp/` abandonados há mais de um dia (aba fechada na conferência).
 * Best-effort, antes de cada envio: falha aqui não impede o envio novo.
 */
export async function limparHoleritesTemporariosAntigos(agora = new Date()): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET_HOLERITES).list('_tmp', { limit: 1000 });
  if (error) {
    console.error('Erro ao listar os PDFs temporários de holerites:', error);
    return;
  }
  const antigos = temporariosAntigos(data ?? [], agora);
  if (antigos.length === 0) return;
  const { error: erroRemover } = await supabase.storage.from(BUCKET_HOLERITES).remove(antigos);
  if (erroRemover) console.error('Erro ao apagar PDFs temporários antigos de holerites:', erroRemover);
}

/** Remove o PDF consolidado temporário; devolve a mensagem de erro, ou `null` em sucesso. */
export async function removerHoleriteTemporario(path: string): Promise<string | null> {
  const { error } = await supabase.storage.from(BUCKET_HOLERITES).remove([path]);
  if (error) {
    console.error('Erro ao remover o PDF consolidado temporário:', error);
    return error.message;
  }
  return null;
}
