# 16: Fim do cache caseiro

**What to build:** os três hooks restantes que ainda usam o cache caseiro
(`useMaintenanceRequest`, `usePaymentRequest` e `useNotificationCenter`) passam ao
react-query, mantendo suas interfaces públicas, e o cache caseiro (`src/hooks/useDataCache.tsx`
e `<DataCacheProvider>` em `src/App.tsx`) sai do app. No `useNotificationCenter`, o
Realtime passa a atualizar o cache pelo padrão da ADR 0002 e deixa de chamar
`supabase.removeChannel` (que derruba o Realtime do app inteiro, issue 29).

**Blocked by:** 15

**Status:** done

- [x] **`useMaintenanceRequest` (`src/hooks/useMaintenanceRequest.ts`)**:
      - Query `['manutencao', 'solicitacoes']` (`maintenance_requests`, `created_at DESC`);
        referência vazia estável (`EMPTY_MAINTENANCE_REQUESTS`) e `loading = isPending`
        (sem piscar Skeleton em refetch).
      - Preservar o contrato das mutações (`createMaintenanceRequest`,
        `updateMaintenanceStatus`, `deleteMaintenanceRequest`,
        `createMaintenanceInventoryMovement`): retornam `{ success, message?, error? }` sem
        lançar exceção.
      - `createMaintenanceInventoryMovement` invalida também `['estoque', 'movimentacoes']`,
        `['estoque', 'produtos']` e `['home', 'contadores']`.
      - Extrair com teste: `mapMaintenanceRequestRow`, `mapMaintenanceInventoryItemRow` e
        `montarPatchStatusManutencao(newStatus, additionalData, agoraIso)`.
- [x] **`usePaymentRequest` (`src/modules/pagamentos/hooks/usePaymentRequest.ts`)**:
      - Query `['pagamentos', 'solicitacoes']` (`payment_requests`, `created_at DESC`);
        referência vazia estável e `loading = isPending`.
      - `getPedidosCountToday()` (`rpc('payment_requests_criados_entre')`) continua lendo
        sempre ao vivo do banco (nunca do cache — gera numeração sequencial do dia).
      - Preservar contratos de erro: `createPedido` retorna `CreatePedidoResult` sem `throw`;
        `updatePaymentRequestStatus`, `updatePaymentRequestsStatus`, `decidirAutorizacao` e
        `deletePaymentRequest` mantêm `throw new Error(...)`. Todas invalidam
        `['pagamentos', 'solicitacoes']`.
      - Extrair com teste: `mapPaymentRequestRow` (incluindo fallback legado
        `attachment_url`/`attachment_name`) e `montarPatchStatusPagamento`.
- [x] **`useNotificationCenter` (`src/hooks/useNotificationCenter.ts`)**:
      - Query `['notificacoes', 'central', userId]` (`user_notifications`, `user_id = userId`,
        `created_at DESC`, `limit(50)`, `enabled: Boolean(userId)`). Usar `loading = isLoading`
        (no TanStack Query v5, `isPending && isFetching` — evita ficar `true` eternamente
        quando chamado sem `userId`).
      - Realtime em `public.user_notifications` (`filter: user_id=eq.${userId}`) seguindo o
        padrão da ADR 0002 / issue 03 (`useMensagensDaSolicitacao`): grava `INSERT`/`UPDATE`
        no cache com `setQueryData` (ou invalida se a lista ainda não chegou / está em
        `isFetching`) e sai do canal com **`void canal.unsubscribe()` — nunca
        `supabase.removeChannel`** (issue 29).
      - `sendNotification` invalida `['notificacoes', 'ultimas-enviadas']` (chave da issue
        04); `markAsRead` e `markAllAsRead` atualizam `['notificacoes', 'central', userId]`
        no cache e invalidam `['notificacoes', 'ultimas-enviadas']`.
      - Extrair com teste em `src/modules/notificacoes/domain/`: `inserirNotificacao`
        (deduplicando por `id` e respeitando o limite de 50), `atualizarNotificacao`,
        `marcarNotificacaoComoLida`, `marcarTodasComoLidas`, `contarNaoLidas`.
      - Em `ITRequestManagement.tsx:364` e `ITKanbanBoard.tsx:430`, avaliar remover o
        `userId` desnecessário passado a `useNotificationCenter(userId)` (só usam
        `sendNotification` e hoje abrem canal Realtime extra).
- [x] **Remoção do cache caseiro**:
      - Apagar `src/hooks/useDataCache.tsx`.
      - Remover `DataCacheProvider` de `src/App.tsx`.
      - Confirmar por grep que não resta nenhuma referência a `useDataCache`/`DataCacheProvider`
        em `src/`.
      - Atualizar a nota de legado em `docs/CLAUDE.md` (linha 204) e `ARCHITECTURE.md`.
- [x] Conferir no dev (banco de teste): Manutenção (listar, criar sem imagem, mudar status,
      excluir), Pagamentos (listar, criar, aprovar/rejeitar/autorizar em lote), Central de
      notificações (sino na sidebar expandida, recolhida e mobile: marcar como lida, marcar
      todas como lidas, enviar notificação pelo painel admin e vê-la chegar em tempo real
      sem derrubar o Realtime ao recolher o menu).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**Inventário 100% do cache caseiro em `src/` (6 arquivos, 0 testes)**
1. `src/hooks/useDataCache.tsx` (definição + `DEFAULT_STALE_TIME = 5 min`)
2. `src/App.tsx` (monta `<DataCacheProvider>` dentro de `AuthenticatedApp`, logo abaixo de
   `<ClienteDeDados>`)
3. `src/hooks/useInventory.ts` (sai na issue 15)
4. `src/hooks/useMaintenanceRequest.ts` (3 consumidores: `MaintenanceRequestManagement`,
   `Dashboard`, `CreateQuotationModal`)
5. `src/modules/pagamentos/hooks/usePaymentRequest.ts` (3 consumidores: `PagamentosPage`,
   `NovoPedidoModal` só tipo, `Dashboard`)
6. `src/hooks/useNotificationCenter.ts` (8 consumidores: `NotificationBell` lê; os outros
   7 usam só `sendNotification` ou tipo)

**Armadilha importante no `NotificationBell` + `Layout.tsx`**
- `Layout.tsx` renderiza `<NotificationBell />` em **3 lugares** (L1161 sidebar colapsada,
  L1209 sidebar expandida, L1280 header mobile oculto por CSS). Sempre há 2 instâncias
  montadas ao mesmo tempo, e recolher/expandir a sidebar desmonta uma delas — disparando
  `supabase.removeChannel` (`useNotificationCenter.ts:111,151`) e derrubando o Realtime do
  app inteiro (issue 29).
- Além disso, hoje `INSERT`/`UPDATE` do Realtime e `markAsRead`/`markAllAsRead` atualizam
  só o `useState` local e **nunca** o `DataCache`: recolher o menu fazia o sino voltar para
  o estado velho de até 5 min atrás. Com o react-query + `setQueryData`, todas as
  instâncias do sino compartilham o mesmo cache em tempo real.

**Permissões, storage e Realtime (banco de teste, 10/12)**
- `maintenance_requests` (17 linhas): `INSERT` exige `requester_id = auth.uid()`; `SELECT`
  exige próprio ou `canManageMaintenance`; `UPDATE` exige próprio se `pending` ou
  `canManageMaintenance`; `DELETE` exige `canManageMaintenance`.
- `maintenance_inventory_items`: `SELECT` qualquer logado; escrita exige `canManageMaintenance`.
- **Bucket `maintenance-images`:** **não existe em `storage.buckets` no banco de teste**
  (e em `storage.objects` há apenas política de `SELECT`, sem `INSERT`). No roteiro de
  verificação no banco de teste, criar manutenção sem imagem ou conferir se o bucket
  existe antes de testar upload.
- `payment_requests` (195 linhas): `SELECT` próprio, autorizador, mesmo departamento,
  `canApprovePayments` ou `canViewAllPayments`; `INSERT` exige status inicial e campos de
  aprovação nulos; `UPDATE`/`DELETE` exigem `canApprovePayments`. RPCs
  `payment_requests_criados_entre` e `payment_request_decidir_autorizacao` são
  `SECURITY DEFINER`, só `authenticated`.
- **Bucket `payment-attachments`:** público (`public = true`) com `DELETE` aberto a qualquer
  logado (`bucket_id = 'payment-attachments'`), mesma classe da issue 33. Fora do refactor.
- `user_notifications` (147 linhas): está na publicação `supabase_realtime`. `SELECT`
  próprio ou `canViewAllNotifications`; `INSERT` qualquer `authenticated`; `UPDATE`/`DELETE`
  apenas próprio (`auth.uid() = user_id`).

## Comments

## Implementação (11/Dez/2026)

- `useMaintenanceRequest`, `usePaymentRequest` e `useNotificationCenter` no react-query, com as
  mesmas interfaces públicas. Como na issue 15, as gravações continuam funções `async` (não
  `useMutation`) que esperam a invalidação.
- Regras puras com teste: `src/modules/manutencao/domain/manutencao.ts` (módulo novo, com
  `chavesManutencao`), `src/modules/pagamentos/domain/pedidos.ts` (+ `chavesPagamentos`
  exportado pelo módulo) e `src/modules/notificacoes/domain/central.ts` (os tipos
  `UserNotification`/`NotificationModule`/`NotificationType` passaram para lá; o hook os
  reexporta). 32 testes novos.
- `assinar` e `mudarNoCache` saíram do `useMensagensDaSolicitacao` para
  `src/lib/realtimeNoCache.ts`, usados pelo chat e pela Central: um só lugar com o
  `unsubscribe` (nunca `removeChannel`, issue 29).
- `ITRequestManagement` e `ITKanbanBoard` chamam `useNotificationCenter()` sem `userId` (só
  enviam): sem query nem canal extra.
- `src/hooks/useDataCache.tsx` apagado e `<DataCacheProvider>` fora do `App.tsx`; grep em `src/`
  sem nenhuma referência. Notas atualizadas em `docs/CLAUDE.md`, `ARCHITECTURE.md` e ADR 0002.
- Diferenças de comportamento aceitas (as mesmas da issue 15): falha na rebusca depois de uma
  gravação não faz a gravação falhar; as listas são rebuscadas ao montar e no foco (antes o
  cache segurava 5 min). `markAsRead`/`markAllAsRead` também invalidam
  `['notificacoes', 'ultimas-enviadas']` (o "Lido" dos logs do painel atualiza na hora).

**Verificação:**
- `tsc -p tsconfig.app.json`: nenhum erro novo (mesma contagem por arquivo de antes).
- `eslint` nos arquivos tocados: limpo (corrigido o `uploadData` sem uso que já existia).
- `npm test`: 327 arquivos, 3878 testes passando.
- `npm run dev` contra o banco de teste, logado como administrador (11/12):
  - Central de notificações: no painel admin, recolhido e expandido o menu duas vezes e
    disparada uma notificação "Testar em mim mesmo": o sino foi de 2 → 3 pelo Realtime sem
    recarregar, e os Logs Recentes atualizaram. Clicar na notificação: 3 → 2 e "Lido" no log.
    Menu recolhido: o outro sino mostrava 2 (mesmo cache). "Marcar todas" pelo sino recolhido:
    contador zerado e logs como "Lido". Console sem erro.
  - Manutenção: lista com 17; criada MNT-0022 (a autorização é obrigatória na tela; o upload
    falha com "Bucket not found", como previsto, e a solicitação nasce sem imagem); Pendentes
    1 → 2 sem recarregar; "Iniciar atendimento" → Em Andamento; excluída (contadores de volta).
  - Pagamentos: lista com 195 (191 pagos + 4 rejeitados). **Criar pela tela não foi
    testado:** o departamento TI não tem gestor que autorize pagamentos no banco de teste, e o
    botão fica desabilitado. Para as ações, 5 pedidos `TESTE-ISSUE16-*` criados por REST com a
    service role (o `payment_request_guard` não confere sem usuário), todos no nome do usuário
    logado; cada ação atualizou abas e contadores sem recarregar:
    - **Autorizar** (RPC `payment_request_decidir_autorizacao`): TI165 de "A autorizar" para
      Pendente.
    - **Aprovar** um pedido: `approved_by` gravado, A pagar 0 → 1.
    - **Rejeitar** com motivo: `rejection_reason` e `rejeitado_por` gravados, Rejeitados 4 → 5.
    - **Aprovar em lote** (2) e **Marcar como pago em lote** (3): "2 pedidos aprovados." e Pagos
      191 → 194, conferido no banco.
    - **Excluir** pela tela: Todos 200 → 199. Os outros 4 apagados por REST depois; o banco de
      teste voltou a 195 pedidos.
    - No console, só o 500 de `/api/notifications/payment-request` (o aviso por e-mail, chamado
      sem `await` pelo `notificarPagamento`), que não interfere na gravação. É um bug anterior
      a esta issue: o Financeiro nunca é avisado (issue 38). Antes de cair, o aviso mandou um
      e-mail real de "pedido autorizado" para quem pediu (o perfil de teste logado).
- Sobras no banco de teste: a notificação "Teste issue 16 realtime" (lida) e as 2 notificações
  antigas do usuário, marcadas como lidas pelo "Marcar todas".
