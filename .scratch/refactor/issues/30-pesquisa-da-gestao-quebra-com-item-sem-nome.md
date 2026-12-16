# 30: A pesquisa da gestão de Solicitações deixa a tela em branco com item sem nome

**What to build:** pesquisar na gestão de Solicitações (Compras / Material) não derruba a
tela quando alguma solicitação tem um item sem nome de produto. A pesquisa ignora o
item sem nome e continua filtrando pelos outros campos.

**Blocked by:** None (can start immediately)

**Status:** done (na branch `refactor/plano-arquitetura`, 16/12/2026; falta ir ao ar)

- [ ] O filtro da pesquisa (`src/components/RequestManagement.tsx`, o `item.productName.toLowerCase()`
      dentro de `filteredRequests`) tolera item sem `productName`.
- [ ] Conferir no banco de produção se há itens assim e de onde vêm (no banco de teste, a
      REQ686, uma SC de teste de cotação, tem um item com quantidade e sem nome).
- [ ] Regra do filtro como função pura com teste, se for tirada da tela (cabe na issue 24).

## Pesquisa (09/Dez/2026)

Achado no roteiro da issue 05, no banco de teste: digitar qualquer texto na pesquisa
deixa a página em branco, com `TypeError: Cannot read properties of undefined (reading
'toLowerCase')` no `Array.some` sobre os itens. Já acontecia antes da issue 05 (a linha
não mudou); a spec manda bug achado no caminho virar issue própria.

## Comments

**16/Dez/2026 — pesquisa.**
- Desde a issue 24 a pesquisa está em `src/modules/solicitacoes/domain/filtros.ts:40`
  (`casaComPesquisa`, função pura, com `filtros.test.ts`); o comentário da função já cita esta
  issue. A correção é `item.productName?.toLowerCase()` (ou `?? ''`) e um caso no teste.
- **Produção (só leitura):** 968 solicitações, 3.904 itens, todos com `productName`. Nenhum
  item sem nome; em `quotation_items`, nenhum sem `product_name`. O erro hoje só aparece no
  banco de teste.
- **De onde vem:** a REQ686 do teste (SC aprovada, 07/10/2026) tem o item no formato antigo,
  `{"name": "Luva nitrílica M", ...}`, sem `productName`. Foi gravada fora do app (o único
  caminho de criação, `useInventory.ts:576`, sempre grava `productName`). A issue 24 já notou
  que o mesmo item faz "Iniciar Cotação" dar 400.
- **Mesmo padrão em outros dois lugares** (pesquisa das Cotações): `CreateQuotationModal.tsx:302`
  e `useQuotation.ts:328`. Hoje não quebram, mas valem a mesma proteção.
- Sugestão: proteger as três pesquisas e corrigir a REQ686 no teste (renomear `name` para
  `productName`), para os roteiros de Cotação voltarem a funcionar com ela.

**16/Dez/2026 — feito.** As três pesquisas usam `(item.productName ?? '')`: `domain/filtros.ts`
(gestão de Solicitações), `CreateQuotationModal.tsx` e `useQuotation.ts` (Cotações). O teste
que registrava o erro virou o comportamento certo: o item sem nome é ignorado e a pesquisa
continua achando pelos outros itens e campos (visto falhar antes da correção). Testes de
Solicitações e Cotações: 285 passam; lint sem erro novo (`CreateQuotationModal.tsx` e
`useQuotation.ts` mantêm os 10 e 16 antigos). No banco de teste, o item da REQ686 passou de
`name` para `productName` (nenhum item sem nome restante). Não foi aberta a tela logado.
