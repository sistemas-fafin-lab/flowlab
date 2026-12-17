// Regras puras para comentários de chamados de TI (`it_task_comments`).

import { lerAnexos } from '../../../utils/itAnexos';
import type { ITTaskComment } from '../types';

export interface LinhaComentarioChamado {
  id: string;
  user_id: string;
  content?: string | null;
  created_at: string;
  kind?: string | null;
  attachments?: unknown;
  author?: { name?: string | null } | null;
}

/** Normaliza uma linha vinda de `it_task_comments` com o join do autor. */
export function normalizarComentarioChamado(linha: LinhaComentarioChamado): ITTaskComment {
  return {
    id: linha.id,
    user_id: linha.user_id,
    content: linha.content ?? '',
    created_at: linha.created_at,
    kind: linha.kind === 'resolution' ? 'resolution' : 'comment',
    attachments: lerAnexos(linha.attachments),
    author_name: linha.author?.name ?? undefined,
  };
}

/** Texto enviado no e-mail `it_ticket_update`: usa o texto do comentário ou resume os anexos. */
export function textoAvisoComentario(texto: string, quantidadeAnexos: number): string {
  const limpo = texto.trim();
  if (limpo) return limpo;
  if (quantidadeAnexos <= 0) return '';
  return `${quantidadeAnexos} ${quantidadeAnexos === 1 ? 'anexo novo' : 'anexos novos'} no chamado.`;
}
