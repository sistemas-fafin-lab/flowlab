// Chat das Solicitações pelo react-query (ADR 0002). O Realtime do Supabase não
// busca de novo: cada INSERT ou UPDATE entra no cache pela regra pura
// `juntarMensagem`. Marcar como lidas é a função do banco da issue 27
// (`marcar_mensagens_solicitacao_lidas`), que usa o usuário da sessão.

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from '../../../lib/supabase';
import { juntarMensagem, naoLida, naoLidasPorSolicitacao, type MensagemDaSolicitacao } from '../domain/mensagens';

export const chavesMensagensDaSolicitacao = {
  daSolicitacao: (requestId: string) => ['solicitacoes', 'mensagens', 'da-solicitacao', requestId] as const,
  naoLidasTodas: ['solicitacoes', 'mensagens', 'nao-lidas'] as const,
  naoLidas: (userId: string) => ['solicitacoes', 'mensagens', 'nao-lidas', userId] as const,
};

/** Só o que o contador de não lidas precisa de cada mensagem. */
type MensagemParaContar = Pick<MensagemDaSolicitacao, 'id' | 'request_id' | 'author_id' | 'read_by' | 'created_at'>;

async function lerMensagens(requestId: string): Promise<MensagemDaSolicitacao[]> {
  const { data, error } = await supabase
    .from('request_messages')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data as MensagemDaSolicitacao[]) ?? [];
}

export interface AutorDaMensagem {
  id: string;
  name: string;
}

interface MensagemAEnviar {
  requestId: string;
  autor: AutorDaMensagem;
  conteudo: string;
}

async function enviarMensagem({ requestId, autor, conteudo }: MensagemAEnviar): Promise<MensagemDaSolicitacao> {
  const { data, error } = await supabase
    .from('request_messages')
    .insert({
      request_id: requestId,
      author_id: autor.id,
      author_name: autor.name,
      content: conteudo,
      read_by: [autor.id],
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as MensagemDaSolicitacao;
}

async function marcarComoLidas(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_mensagens_solicitacao_lidas', { p_request_id: requestId });
  if (error) throw error;
}

/**
 * Mensagens dos outros que o usuário ainda não leu, em todas as Solicitações. O
 * filtro é o de `naoLida`, feito no banco: mudar um pede mudar o outro.
 */
async function lerNaoLidas(userId: string): Promise<MensagemParaContar[]> {
  const { data, error } = await supabase
    .from('request_messages')
    .select('id, request_id, author_id, read_by, created_at')
    .neq('author_id', userId)
    .or(`read_by.is.null,read_by.not.cs.{${userId}}`);
  if (error) throw error;
  return (data as MensagemParaContar[]) ?? [];
}

/**
 * Aplica ao cache uma mudança vinda do Realtime ou do envio. Se a lista ainda não
 * chegou, ou se há uma busca em andamento, ela pode ter saído antes da mudança e
 * apagaria o que fosse gravado agora: busca de novo (o que cancela a que estava
 * em andamento).
 */
function mudarNoCache<M>(queryClient: QueryClient, chave: QueryKey, mudar: (lista: M[]) => M[]) {
  if (queryClient.getQueryData<M[]>(chave) === undefined || queryClient.isFetching({ queryKey: chave, exact: true }) > 0) {
    void queryClient.invalidateQueries({ queryKey: chave, exact: true });
    return;
  }
  queryClient.setQueryData<M[]>(chave, lista => (lista ? mudar(lista) : lista));
}

/**
 * Abre um canal do Realtime e devolve como desfazê-lo.
 *
 * Nome único por assinatura: `supabase.channel()` devolve o canal que já existe
 * com o mesmo nome, e a remoção do anterior (ao fechar e reabrir) é assíncrona.
 *
 * Desfaz com `canal.unsubscribe()` e não `supabase.removeChannel(canal)`: no
 * realtime-js 2.11.10 o `removeChannel` tira da lista todos os canais (compara o
 * método `_joinRef`, igual em todos) e desconecta o socket, e o resto do app para
 * de receber o Realtime (issue 29). O `unsubscribe` tira só este canal, pelo nome.
 */
function assinar(prefixo: string, montar: (canal: RealtimeChannel) => RealtimeChannel): () => void {
  const canal = montar(supabase.channel(`${prefixo}-${Math.random().toString(36).slice(2, 10)}`)).subscribe();
  return () => {
    void canal.unsubscribe();
  };
}

/**
 * O chat de uma Solicitação: as mensagens em ordem, enviar e marcar como lidas.
 * Enquanto o chat está aberto, o Realtime atualiza a lista. Ao abrir e a cada
 * mensagem nova de outra pessoa, marca as mensagens como lidas.
 */
export function useMensagensDaSolicitacao(requestId: string, autor: AutorDaMensagem) {
  const queryClient = useQueryClient();

  const mensagens = useQuery({
    queryKey: chavesMensagensDaSolicitacao.daSolicitacao(requestId),
    queryFn: () => lerMensagens(requestId),
  });

  const { mutate: marcarLidas } = useMutation({
    mutationFn: () => marcarComoLidas(requestId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesMensagensDaSolicitacao.naoLidasTodas }),
    onError: error => console.error('Erro ao marcar mensagens como lidas:', error),
  });

  const enviar = useMutation({
    mutationFn: (conteudo: string) => enviarMensagem({ requestId, autor, conteudo }),
    onSuccess: mensagem =>
      mudarNoCache<MensagemDaSolicitacao>(queryClient, chavesMensagensDaSolicitacao.daSolicitacao(requestId), lista =>
        juntarMensagem(lista, mensagem),
      ),
  });

  const carregou = mensagens.isSuccess;
  useEffect(() => {
    if (carregou) marcarLidas();
  }, [carregou, requestId, marcarLidas]);

  const autorId = autor.id;
  useEffect(() => {
    const chave = chavesMensagensDaSolicitacao.daSolicitacao(requestId);
    const filtro = { schema: 'public', table: 'request_messages', filter: `request_id=eq.${requestId}` };
    const juntar = (mensagem: MensagemDaSolicitacao) =>
      mudarNoCache<MensagemDaSolicitacao>(queryClient, chave, lista => juntarMensagem(lista, mensagem));
    return assinar(`request-chat-${requestId}`, canal =>
      canal
        .on<MensagemDaSolicitacao>('postgres_changes', { event: 'INSERT', ...filtro }, payload => {
          juntar(payload.new);
          if (payload.new.author_id !== autorId) marcarLidas();
        })
        .on<MensagemDaSolicitacao>('postgres_changes', { event: 'UPDATE', ...filtro }, payload => juntar(payload.new)),
    );
  }, [requestId, autorId, queryClient, marcarLidas]);

  return { mensagens, enviar };
}

/**
 * Quantas mensagens não lidas o usuário tem em cada Solicitação. Uma consulta e
 * um canal do Realtime para a lista inteira, em vez de um por linha. O cache
 * guarda só as não lidas: a que o usuário lê, ou que é apagada, sai dele.
 * Sem usuário (`undefined`), não busca nem assina.
 */
export function useNaoLidasPorSolicitacao(userId: string | undefined) {
  const queryClient = useQueryClient();

  const naoLidas = useQuery({
    queryKey: chavesMensagensDaSolicitacao.naoLidas(userId ?? ''),
    queryFn: () => lerNaoLidas(userId!),
    select: mensagens => naoLidasPorSolicitacao(mensagens, userId!),
    enabled: !!userId,
  });

  useEffect(() => {
    if (!userId) return;
    const chave = chavesMensagensDaSolicitacao.naoLidas(userId);
    const aoMudar = (payload: RealtimePostgresChangesPayload<MensagemParaContar>) => {
      const id = payload.eventType === 'DELETE' ? payload.old.id : payload.new.id;
      const fica = payload.eventType !== 'DELETE' && naoLida(payload.new, userId);
      mudarNoCache<MensagemParaContar>(queryClient, chave, lista => {
        if (!fica) return lista.filter(m => m.id !== id);
        const { request_id, author_id, read_by, created_at } = payload.new as MensagemParaContar;
        return juntarMensagem(lista, { id, request_id, author_id, read_by, created_at });
      });
    };
    return assinar(`solicitacoes-nao-lidas-${userId}`, canal =>
      canal.on<MensagemParaContar>('postgres_changes', { event: '*', schema: 'public', table: 'request_messages' }, aoMudar),
    );
  }, [userId, queryClient]);

  return naoLidas.data ?? new Map<string, number>();
}
