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

export interface ArquivoCandidatoAbertura {
  name: string;
  type: string;
  size: number;
}

const TIPOS_ANEXO_ABERTURA = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
const TAMANHO_MAX_ANEXO_ABERTURA = 10 * 1024 * 1024;

/** Valida tipo (PDF, PNG, JPEG) e tamanho (até 10MB) dos anexos da abertura do chamado. */
export function validarAnexosAbertura<T extends ArquivoCandidatoAbertura>(
  arquivos: readonly T[],
): { validos: T[]; erros: string[] } {
  const validos: T[] = [];
  const erros: string[] = [];

  for (const file of arquivos) {
    if (!TIPOS_ANEXO_ABERTURA.includes(file.type)) {
      erros.push('Tipo de arquivo inválido. Apenas PDF, PNG e JPEG são permitidos.');
      continue;
    }
    if (file.size > TAMANHO_MAX_ANEXO_ABERTURA) {
      erros.push(`"${file.name}" excede o limite de 10MB.`);
      continue;
    }
    validos.push(file);
  }

  return { validos, erros };
}
