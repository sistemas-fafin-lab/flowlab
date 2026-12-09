# 29: Remover um canal derruba o Realtime do app inteiro

**What to build:** sair de uma assinatura do Realtime (fechar uma tela, um chat, o painel
de notificações) deixa de cortar as outras assinaturas abertas. Quem estiver com a
gestão de Solicitações e as notificações abertas continua recebendo as duas depois de
fechar o chat, sem recarregar a página.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [ ] Decidir entre atualizar o `@supabase/supabase-js` (que traz o realtime-js) para uma
      versão em que o `removeChannel` compara pelo nome do canal, ou trocar as chamadas por
      `canal.unsubscribe()`, como os hooks do chat já fazem (issue 03).
- [ ] As 3 chamadas que sobram: `src/hooks/useNotificationCenter.ts` (2) e
      `src/hooks/useITProjectDashboard.ts` (1).
- [ ] Conferir no navegador: com as notificações abertas, entrar e sair do dashboard de
      projetos de TI e ver que uma notificação nova ainda chega.

## Achado (09/Dez/2026, na issue 03)

No `@supabase/realtime-js` 2.11.10 (do `@supabase/supabase-js` 2.50.0), o
`RealtimeClient.removeChannel` faz:

```js
this.channels = this.channels.filter((c) => c._joinRef !== channel._joinRef);
if (this.channels.length === 0) this.disconnect();
```

`_joinRef` é um método do canal, o mesmo em todos, então o filtro tira **todos** os canais
da lista e o socket é desconectado. As outras assinaturas param de receber eventos e não
voltam sozinhas, porque saíram da lista.

Visto no navegador na issue 03: com a gestão de Solicitações aberta, abrir e fechar o chat
(o código antigo chamava `removeChannel` ao fechar) fez o contador de não lidas parar de
receber o Realtime. Depois do `phx_leave` do chat, o websocket não recebeu mais nenhum
evento, nem o INSERT de uma mensagem nova. Com `canal.unsubscribe()`, que tira da lista
só o canal pelo nome, o contador continuou recebendo.

O código antigo do chat tinha o mesmo problema: fechar o chat cortava os 25 canais do
contador da lista e o das notificações.

## Comments
