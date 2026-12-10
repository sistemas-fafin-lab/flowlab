// Regras puras para anexos de chamados de TI (bucket `it-attachments`).

export const BUCKET_ANEXOS_CHAMADOS_TI = 'it-attachments';

/** Substitui caracteres fora de `[a-zA-Z0-9._-]` por `_` para compor a chave no Storage. */
export function nomeArquivoSeguro(nome: string): string {
  return nome.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/** Caminho do arquivo no bucket: `<usuário>/<chamado>/<timestamp>_<nome seguro>`. */
export function caminhoAnexoNoBucket(
  userId: string,
  chamadoId: string,
  nome: string,
  agora = Date.now(),
): string {
  return `${userId}/${chamadoId}/${agora}_${nomeArquivoSeguro(nome)}`;
}

/** Extrai e decodifica o caminho do arquivo dentro do bucket a partir da URL pública. */
export function caminhoDoBucketPelaUrl(url: string): string | null {
  const marcador = `/${BUCKET_ANEXOS_CHAMADOS_TI}/`;
  const indice = url.indexOf(marcador);
  if (indice < 0) return null;
  const bruto = url.slice(indice + marcador.length);
  if (!bruto) return null;
  try {
    return decodeURIComponent(bruto);
  } catch {
    return bruto;
  }
}
