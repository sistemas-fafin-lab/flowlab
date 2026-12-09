# 30: A pesquisa da gestão de Solicitações deixa a tela em branco com item sem nome

**What to build:** pesquisar na gestão de Solicitações (Compras / Material) não derruba a
tela quando alguma solicitação tem um item sem nome de produto. A pesquisa ignora o
item sem nome e continua filtrando pelos outros campos.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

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
