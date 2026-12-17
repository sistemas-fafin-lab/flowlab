# 29: Remover um canal derruba o Realtime do app inteiro

**What to build:** sair de uma assinatura do Realtime (fechar uma tela, um chat, o painel
de notificações) deixa de cortar as outras assinaturas abertas. Quem estiver com a
gestão de Solicitações e as notificações abertas continua recebendo as duas depois de
fechar o chat, sem recarregar a página.

**Blocked by:** None (can start immediately)

**Status:** done (testado logado no teste em 17/Dez/2026)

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

**16/Dez/2026 — pesquisa.** O código desta branch já não chama `removeChannel` nem
`removeAllChannels` em lugar nenhum (`src` e `api`). Todo canal é aberto por `assinar()` em
`src/lib/realtimeNoCache.ts` (usado pelas notificações e pelo chat da Solicitação), com nome
único e saída por `canal.unsubscribe()`; o painel de projetos de TI
(`useITProjectDashboard.ts`) faz o mesmo. As 3 chamadas citadas saíram nas issues 09 e 16.
- `unsubscribe` tira da lista pelo `topic`; como os nomes têm sufixo aleatório, não tira canal de
  outra tela.
- A causa na biblioteca foi corrigida nas versões novas: no `@supabase/realtime-js` 2.120.1
  (o `supabase-js` mais recente também é 2.120.1), `removeChannel` só faz `unsubscribe` +
  `teardown` do próprio canal. O projeto está no `supabase-js` 2.50.0 / `realtime-js` 2.11.10.
  Atualizar não é preciso para esta issue; é um salto grande de versão, para outra issue.
- **Falta:** o teste no navegador (notificações abertas, entrar e sair do painel de projetos de
  TI e de um chat, e ver uma notificação nova chegar) e fechar.

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Com o sino aberto, entrei no painel de um projeto e saí (o canal `it-dashboard-*` foi removido), abri o chat de uma solicitação e fechei (o canal `request-chat-*` saiu). Os canais `user_notifications-*` seguiram `joined`, e duas notificações gravadas no banco depois disso chegaram na hora (o sino foi de 1 a 3). As notificações de teste foram apagadas.
- Observação: há dois canais `user_notifications-<usuário>` abertos ao mesmo tempo (dois componentes assinando). O sino conta certo; não mexi.
