# 15: Estoque e solicitações no react-query

**What to build:** o hook central de estoque e solicitações (`src/hooks/useInventory.ts`,
1343 linhas) deixa o cache caseiro (`useDataCache`) e passa ao react-query, mantendo a
mesma interface de retorno (38 propriedades) para todos os 13 consumidores. Os 7 datasets
passam a ser queries independentes controladas por `include`, compartilhadas entre
instâncias montadas juntas (ex.: `SupplierManagement` + `SupplierFormModal`, ou
`QuotationManagementPage` + `CreateQuotationModal` + `SupplierFormModal`), e as mutações
passam a invalidar também as chaves já migradas nas issues 01–08.

**Blocked by:** 01, 05, 06

**Status:** done

- [x] **Chaves do react-query por área (ADR 0002)**, uma query por dataset com
      `enabled: include.includes(dataset)`:
      - `['estoque', 'produtos']` (`products`)
      - `['estoque', 'movimentacoes']` (`movements`)
      - `['estoque', 'locais']` (`locations`, `ativo = true`)
      - `['estoque', 'alteracoes']` (`changeLogs`)
      - `['solicitacoes', 'lista']` (`requests` — manter as 2 consultas em paralelo:
        `REQUEST_LIST_COLUMNS` sem `receiver_signature` + ids com assinatura)
      - `['fornecedores', 'lista']` (`suppliers`, com deduplicação por `id`)
      - `['estoque', 'cotacoes']` (`quotations` + `quotation_items` em `Promise.all`)
- [x] **Preservar a interface de retorno completa (38 propriedades)** e evitar armadilhas
      dos consumidores:
      - **Referências vazias estáveis em nível de módulo** (`EMPTY_PRODUCTS`,
        `EMPTY_LOCATIONS`, etc.) — **nunca** `query.data ?? []` inline, pois `ProductList`
        e `RequestManagement` colocam `products`/`locations` em `useEffect`/`useMemo` e um
        `[]` novo a cada render causaria loop infinito.
      - **`loading` baseado apenas em `isPending`** das queries ativas (nunca `isFetching`),
        para não derrubar telas inteiras para Skeleton em refetch de foco ou pós-mutação.
      - **`error`** continua `string | null` (consumido por `Dashboard.tsx`).
      - **`setProducts`** mantido como wrapper de `queryClient.setQueryData` para
        `ProductList.tsx:237`.
      - **`fetchProducts`, `fetchLocations`, `refreshData`** acionam
        `queryClient.refetchQueries` / `invalidateQueries` (garantindo busca fresca para
        `ProductList` e `EstoqueDepartamental`).
      - **Leituras sob demanda** (`fetchProductStock`, `fetchStockByLocations` com paginação
        `.range(from, from + 999)`, `fetchLocationStock`) e `updateLocationMinStock` mantêm
        referência estável (`useCallback`).
      - **Ler do cache fresco (`queryClient.getQueryData`)** dentro de mutações compostas
        (`receiveStock`, `transferStock`, `writeOffProduct`, `requestReplenishment`,
        `createQuotation`, `updateQuotationItem`, `selectQuotationWinner`) para evitar
        stale closures.
- [x] **Invalidações cruzadas com as chaves já existentes (issues 01–08)**:
      - `addProduct`, `updateProduct`, `deleteProduct` → invalidam `['estoque', 'produtos']`,
        `['produtos', 'categorias']` e `['home', 'contadores']`.
      - `addMovement`, `receiveStock`, `transferStock`, `writeOffProduct` → invalidam
        `['estoque', 'movimentacoes']`, `['estoque', 'produtos']` e `['home', 'contadores']`.
      - `addRequest`, `addAttachmentToRequest`, `removeAttachmentFromRequest`,
        `updateRequestStatus`, `decideRequest`, `requestReplenishment` → invalidam
        `['solicitacoes', 'lista']`, `['home', 'contadores']` e
        `['solicitacoes', 'previsao-de-entrega']`.
      - `addSupplier`, `updateSupplier`, `deleteSupplier` → invalidam
        `['fornecedores', 'lista']`.
      - `createQuotation`, `updateQuotationItem`, `selectQuotationWinner` → invalidam
        `['estoque', 'cotacoes']` e `['solicitacoes', 'previsao-de-entrega']`.
      - `addProductChangeLog` → invalida `['estoque', 'alteracoes']`.
- [x] **Regras puras extraídas e testadas** (sem testar cadeia do Supabase):
      - Mapeadores de linha DB → domínio (`mapProductRow`, `mapMovementRow`,
        `mapRequestRow` com fallback legado `attachment_url`, `mapSupplierRow` +
        deduplicação, `mapQuotationRows`, `colunasEpi`, `extrairCaminhoAnexo`).
      - `calcularMetricasFinanceiras(products, movements, agora)` e
        `calcularDadosDashboard(products, movements, agora)` (recebendo `agora` por
        parâmetro para testar virada de ano e divisão por zero).
      - `quantidadeReposicaoSugerida(minStock)` e `locaisCentrais(locations)`.
- [x] **Nenhum uso de `useDataCache` em `useInventory.ts`**.
- [x] Conferir no dev (banco de teste): Lista de produtos (editar, excluir, movimentar),
      Adicionar produto, Gestão de Solicitações (abrir, anexar, aprovar/decidir, dar
      baixa), Estoque Departamental, Histórico de Movimentações, Monitor de Validade,
      Fornecedores (criar/editar no modal e ver lista atualizar na hora), Dashboard e
      Cotações (criar cotação).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**Consumidores de `useInventory` (13 arquivos)**
- Com `include` parcial (só 1): `RequestManagement.tsx` (`['requests', 'products', 'suppliers', 'locations']`).
- Sem `include` (12 arquivos — baixam os 7 datasets): `ProductList`, `AddProduct`,
  `MovementHistory`, `EstoqueDepartamental`, `Dashboard`, `ExpirationMonitor`,
  `SupplierManagement`, `SupplierFormModal`, `PurchaseComparison`, `ProductChangeLog`,
  `QuotationManagementPage`, `CreateQuotationModal`.
- **Instâncias simultâneas:** `SupplierManagement` + `SupplierFormModal` e
  `QuotationManagementPage` + `CreateQuotationModal` + `SupplierFormModal` montam
  `useInventory()` ao mesmo tempo. Hoje cada instância mantém `useState` separado (criar
  fornecedor no modal não atualizava o pai); com react-query passam a compartilhar cache e
  atualizar juntas.
- `useInventory.ts` não tem nenhuma assinatura Realtime (`supabase.channel`).
- `usePrevisaoDeEntrega` (`src/modules/solicitacoes/hooks/usePrevisaoDeEntrega.ts:35–38`)
  já tem um `useEffect` ponte esperando esta issue; com a invalidação cruzada, a previsão
  de entrega acompanha as mutações automaticamente.

**Permissões, volume e storage (banco de teste, 10/12)**
- Todas as tabelas de estoque têm RLS habilitada e fechada para `anon`. Porém, para
  `authenticated`, `products`, `product_change_logs`, `product_stock`, `stock_locations`,
  `stock_movements`, `suppliers`, `quotations`, `quotation_invited_suppliers` têm políticas
  abertas (`true`/`true`) — restrições ficam só na UI (já registrado na issue 06 para
  `products` e `suppliers`).
- **`quotation_items`:** existe uma política permissiva chamada `"RLS SET"` (`ALL` para
  `authenticated`, `true`/`true`) ao lado das políticas `quotation_items_insert/update/delete`
  (`canManageRoles`), anulando-as na prática. Fica registrado fora do refactor.
- **`requests`:** `SELECT` e `INSERT` abertos para `authenticated`; `UPDATE` exige
  `canApproveRequests`, `approver_id = auth.uid()`, `requested_by_user_id = auth.uid()` ou
  mesmo departamento. RPC `requests_decidir_sc` é `SECURITY DEFINER`, só `authenticated`.
- **Bucket `request-attachments`:** público (`public = true`, 10 MB, PDF/PNG/JPEG) com
  `DELETE` aberto a qualquer logado (`bucket_id = 'request-attachments'`), mesma classe da
  issue 33. Fora do refactor.
- **Volume em `stock_movements`:** já existem **2.844 linhas no banco de teste** (298 em
  `products`, 677 em `requests`). Hoje `fetchMovements` não pagina, então o PostgREST corta
  silenciosamente em 1.000 linhas. Manter comportamento aqui (paginar seria mudança de
  escopo/performance fora do refactor).

**Detalhes comportamentais a preservar**
- `writeOffProduct` chama `addMovement` (`type: 'out'`) sem `fromLocationId` e depois
  `updateProduct(productId, { quantity: 0 })` — comportamento legado; manter.
- `createQuotation` trata `productId` vazio e erro `23505` (duplicata) e convida
  `suppliers.filter(s => s.status === 'active')` em `quotation_invited_suppliers`.

## Comments

## Implementação (11/Dez/2026)

- `src/hooks/useInventory.ts` no react-query; chaves em `src/modules/estoque/chaves.ts`
  (`chavesInventario`), regras puras em `src/modules/estoque/domain/` (`mapeadores.ts`,
  `metricas.ts`, `reposicao.ts`, `saldos.ts`), 23 testes.
- **Gravações continuam funções `async`** com as mesmas assinaturas (não `useMutation`): as 13
  telas chamam e esperam por elas, e o `await` da invalidação faz o papel do antigo
  `await fetchX()`. Fica fora do texto da ADR 0002 ("gravação com `useMutation`"); vale rever
  na divisão da gestão de Solicitações (issue 24).
- **Ponte da previsão de entrega removida:** `usePrevisaoDeEntrega()` não recebe mais a lista;
  com a invalidação cruzada, a ponte só duplicava a busca (2 GETs por gravação no dev). A baixa
  termina em `updateRequestStatus`, que invalida a chave.
- Diferenças de comportamento aceitas:
  - Falha na rebusca depois de uma gravação não faz a gravação rejeitar (antes o `await
    fetchX()` lançava); a falha aparece em `error`.
  - `refreshData` não volta a tela ao Skeleton (`loading` só da primeira carga).
  - `error` some quando a busca volta a dar certo; erro do PostgREST (objeto sem `Error`)
    agora mostra a mensagem em vez de "An error occurred".
  - Com os padrões do cliente (ADR 0002), os conjuntos são rebuscados ao montar e no foco da
    janela (antes o cache caseiro segurava 5 min).
- Revisão (padrões): `writeOffProduct` e `createQuotation` decidem com o cache
  (`getQueryData`), como a issue pede, e não lendo o banco na hora como a ADR 0002 sugere para
  dado que precisa estar fresco ao gravar. Mantido como no legado.

**Verificação:**
- `npx tsc --noEmit`: 0 erros novos (só os 25 antigos).
- `npx eslint` nos arquivos tocados: limpo (o `RequestManagement.tsx` também).
- `npm test`: 324 arquivos, 3847 testes passando.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`), logado como administrador:
  - Carga de `/products`: um GET por conjunto (7 + as 2 de solicitações em paralelo).
  - `/add-product`: cadastrado `Produto Teste Issue 15` (`TST-ISSUE15-001`); em `/products`
    sem recarregar, Todos 298 → 299 e Estoque Baixo 169 → 170.
  - Edição do lote (L15 → L15B) com motivo; o Histórico de Alterações mostrou a mudança sem
    recarregar.
  - Entrada de 5 pelo card: saldo 5, status Ativo, valor R$ 10,00; a movimentação apareceu no
    topo de `/movements`; Dashboard com 299 produtos e R$ 10,00 movimentados no mês.
  - Estoque Departamental, Monitor de Validade (36 monitorados, igual ao Dashboard), Gestão de
    Solicitações (4 + 9 + 194 + 470 = 677) e Cotações com o modal Nova Cotação aberto:
    sem erro no console.
  - Fornecedores: criado `TESTE Fornecedor Issue 15` no modal e a lista do pai atualizou na
    hora (antes não atualizava); excluído depois.
  - REQ686 (solicitação de teste): anexado e removido um PDF; lista, contadores e previsão de
    entrega rebuscados; linha e arquivo do bucket conferidos no banco.
  - Limpeza: produto excluído pela tela (movimentação e saldo em cascata) e a linha do
    histórico de alterações apagada pelo pooler. Contagens de volta a 298 / 169.
  - Ações que gravam e a tela não desfaz (11/12, com produto de teste `TST-ISSUE15-VAL` criado
    pelo pooler, 20 un no Estoque, validade em 3 dias):
    - Monitor de Validade, **Solicitar Reposição**: criou a REQ687 (SC, prioritária, 20 un =
      2 × mínimo, "Estoque atual: 20 un" lido só dos locais centrais com `.range`); lista
      rebuscada.
    - Monitor de Validade, **Dar Baixa**: saída de 20 sem local de origem (legado) e produto
      zerado; o card saiu da lista sem recarregar (37 → 36 monitorados).
    - Gestão de Solicitações, **Aprovar** a REQ687 (`requests_decidir_sc`, sem aprovador no
      RH): "Aprovado por … no lugar do aprovador" sem recarregar; lista e previsão de entrega
      rebuscadas.
    - **Iniciar Cotação** (o `createQuotation` do `useInventory`; o modal da tela de Cotações
      usa o do `useQuotation`): cotação `open` com 1 item de 20 un.
    - **Finalizar** (dar baixa) a REQ687 com recebedor e assinatura: saída `sale` de 20 do
      Estoque com `request_id`, REQ687 `completed`, Aprovadas 10 → 9 e Concluídas 470 → 471
      sem recarregar. Sem erro no console.
    - Limpeza pelo pooler: cotação (cascata), REQ687 e produto (movimentações e saldo em
      cascata). Contagens de volta a 298 produtos / 677 solicitações / 5 cotações / 169 em
      Estoque Baixo.
  - **Defeito anterior ao refactor, fora do escopo:** `createQuotation` convida os
    fornecedores com `status: 'invited'`, mas `quotation_invited_suppliers_status_check` só
    aceita `pending`, `responded`, `declined` e `no_response` (desde
    `20260219120000_expand_quotations_module`). O insert dá 400 (23514), o erro só vai ao
    console e a cotação fica sem convidados. O mesmo código está no `main`. Resolvido na
    issue 37, tirando o convite automático.
  - Rejeitar SC (`decideRequest` com `rejected`) não foi exercido; a aprovação cobre a mesma
    chamada e a mesma invalidação.

