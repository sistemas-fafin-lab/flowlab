// Realtime do Supabase gravando no cache do react-query (ADR 0002): o evento muda a lista
// em cache por uma regra pura, sem buscá-la de novo. Usado pelo chat das Solicitações e
// pela Central de notificações.

import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

/**
 * Aplica ao cache uma mudança vinda do Realtime ou de uma gravação. Se a lista ainda
 * não chegou, ou se há uma busca em andamento, ela pode ter saído antes da mudança e
 * apagaria o que fosse gravado agora: busca de novo (o que cancela a que estava em
 * andamento).
 */
export function mudarNoCache<M>(queryClient: QueryClient, chave: QueryKey, mudar: (lista: M[]) => M[]) {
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
export function assinar(prefixo: string, montar: (canal: RealtimeChannel) => RealtimeChannel): () => void {
  const canal = montar(supabase.channel(`${prefixo}-${Math.random().toString(36).slice(2, 10)}`)).subscribe();
  return () => {
    void canal.unsubscribe();
  };
}
