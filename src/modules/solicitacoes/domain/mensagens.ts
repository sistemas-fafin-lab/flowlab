// Mensagens do chat de uma Solicitação (tabela request_messages): regras puras
// sobre a lista em cache, que o Realtime atualiza sem buscar de novo.

export interface MensagemDaSolicitacao {
  id: string;
  request_id: string;
  author_id: string | null;
  author_name: string;
  content: string;
  created_at: string;
  read_by?: string[] | null;
}

/**
 * Junta à conversa uma mensagem vinda do banco (busca, envio ou Realtime).
 * Se ela já está na lista (UPDATE, ou o envio e o INSERT do Realtime da mesma
 * mensagem), troca no lugar; se é nova, entra na ordem de envio.
 */
export function juntarMensagem<M extends { id: string; created_at: string }>(lista: M[], mensagem: M): M[] {
  if (lista.some(m => m.id === mensagem.id)) {
    return lista.map(m => (m.id === mensagem.id ? mensagem : m));
  }
  // Pelo instante, não pelo texto: o REST e o Realtime podem formatar a data diferente.
  const instante = Date.parse(mensagem.created_at);
  const depois = lista.findIndex(m => Date.parse(m.created_at) > instante);
  if (depois === -1) return [...lista, mensagem];
  return [...lista.slice(0, depois), mensagem, ...lista.slice(depois)];
}

/** "Lida" para quem enviou: alguém além do autor está em `read_by`. */
export function lidaPorOutros(mensagem: Pick<MensagemDaSolicitacao, 'author_id' | 'read_by'>): boolean {
  return (mensagem.read_by ?? []).some(id => id !== mensagem.author_id);
}

/**
 * A mensagem conta como não lida para o usuário: é de outra pessoa e ele não está
 * em `read_by`. Mensagem sem autor não conta (a consulta antiga, `author_id <>
 * usuário`, também as deixava de fora). A busca das não lidas filtra o mesmo no
 * banco: mudar aqui pede mudar lá.
 */
export function naoLida(mensagem: Pick<MensagemDaSolicitacao, 'author_id' | 'read_by'>, userId: string): boolean {
  if (mensagem.author_id === null || mensagem.author_id === userId) return false;
  return !mensagem.read_by?.includes(userId);
}

/**
 * Quantas mensagens o usuário ainda não leu, por Solicitação. Solicitação sem
 * nenhuma não lida não aparece no mapa.
 */
export function naoLidasPorSolicitacao(
  mensagens: Pick<MensagemDaSolicitacao, 'request_id' | 'author_id' | 'read_by'>[],
  userId: string,
): Map<string, number> {
  const naoLidas = new Map<string, number>();
  for (const m of mensagens) {
    if (naoLida(m, userId)) naoLidas.set(m.request_id, (naoLidas.get(m.request_id) ?? 0) + 1);
  }
  return naoLidas;
}
