# 39: Fornecedor vencedor some da cotação depois de recarregar (pedido e PDF saem com "—")

**What to build:** o nome (e o id) do fornecedor vencedor de uma cotação passam a vir da
proposta vencedora (`selected_proposal_id` → `quotation_proposals.supplier_name` /
`supplier_id`) quando `fetchQuotations` carrega as cotações, em vez de colunas que não existem.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `fetchQuotations` (`src/modules/quotations/hooks/useQuotation.ts:259-260`) preenche
      `selectedSupplierId` e `selectedSupplierName` a partir da proposta vencedora, que já vem
      carregada em `proposals`. Regra pura, com teste.
- [x] O modal "Pedido Gerado com Sucesso" e o PDF da Ordem de Compra
      (`components/PurchaseOrderModal.tsx:101` e `:306`) mostram o fornecedor vencedor.
- [x] O drawer da cotação (`QuotationDrawer.tsx:554`) e a tela de Aprovação do gestor
      (`ManagerApprovalsPage.tsx:129`) mostram o vencedor depois de recarregar a página.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas abertas logado no `npm run dev`, contra o banco de teste.

## Contexto (16/Dez/2026)

Achado no roteiro da issue 22. A cotação `COT-202612-CE0S` foi convertida no pedido
`PED-202612-EXJS`, e o modal do pedido mostrou "Fornecedor Vencedor: —", embora a vencedora
(ATACADAO DA LIMPEZA) estivesse gravada em `selected_proposal_id`.

Causa: `fetchQuotations` mapeia `selectedSupplierId: q.selected_supplier_id` e
`selectedSupplierName: q.selected_supplier_name`, mas no banco de teste `quotations` não tem
essas colunas (das que têm "selected" no nome, só `selected_proposal_id` e
`selected_total_amount`). Os dois campos chegam sempre `undefined`. `selectWinner` preenche os
dois só no estado local, e a tela faz `refresh()` logo depois de cada ação, então o nome some
em seguida. O mapeamento vem do commit que criou o módulo (`38b8e2ab`).

O PDF da Ordem de Compra usa o mesmo campo (`PurchaseOrderModal.tsx:101`), então o documento
impresso também sai sem fornecedor.

## Produção conferida (16/Dez/2026)

Consulta só de leitura à API REST de produção (`GET ...?select=<coluna>&limit=0` e contagens
com `Prefer: count=exact`):

| Coluna em `quotations` | Produção | Teste |
| --- | --- | --- |
| `selected_proposal_id` | existe | existe |
| `selected_total_amount` | existe, nunca preenchida (0 linhas) | existe |
| `final_total_amount` | existe | existe |
| `selected_supplier_id` | **não existe** (42703) | não existe |
| `selected_supplier_name` | **não existe** (42703) | não existe |
| `selected_price` | **não existe** (42703) | não existe |

- Produção tem 43 cotações, todas com `selected_proposal_id`, e 41 convertidas em pedido.
  Todos esses pedidos saem com "Fornecedor Vencedor: —" no modal e no PDF, a menos que tenham
  sido gerados antes de qualquer recarga.
- A migração `20260902150000_fix_quotation_record_decision_selected_price` já registrava que
  `selected_price`, `selected_supplier_id` e `selected_delivery_time` nunca existiram (vieram de
  `selectQuotationWinner`, em `src/hooks/useInventory.ts`, fluxo legado sem uso na UI).
- Conclusão: não há valor gravado a preservar. A correção é só buscar o vencedor pela proposta
  `selected_proposal_id`.

## Também nesta issue

- Remover a leitura de `selected_price`, que sempre dá `undefined`:
  - `selectedTotalAmount: q.selected_price` e
    `finalTotalAmount: q.selected_price ?? q.final_total_amount`, em
    `useQuotation.ts:261` e `:267`;
  - o primeiro termo do `COALESCE` em `utils/getQuotationAmountFromRow.ts` e em
    `pendingApprovalDigest.ts:20`.
  O resultado não muda, porque o termo é sempre nulo. Remover tira a pista falsa de que a coluna
  existe. Os testes de `getQuotationAmountFromRow` precisam acompanhar.
- `selectedTotalAmount` pode vir de `final_total_amount` ou do `totalAmount` da proposta
  vencedora. `selected_total_amount` nunca foi preenchida em produção.

## Comments

**16/Dez/2026 — corrigida.**
- `utils/winnerFromProposals.ts` (com teste, 4 casos) devolve `selectedSupplierId`,
  `selectedSupplierName` e `selectedTotalAmount` da proposta `selected_proposal_id`.
  `fetchQuotations` usa essa função. `finalTotalAmount` passa a ser só `final_total_amount`; o
  resultado é o mesmo, porque `selected_price` era sempre nulo.
- `selected_price` saiu de `getQuotationAmountFromRow`, de `pendingApprovalDigest` e dos testes.
  A regra é a da RPC: `final_total_amount ?? estimated_total ?? 0`.
- **Outro bug com a mesma causa:** `useQuotationsAwaitingApprovalCount` pedia `selected_price` no
  `select`. O PostgREST respondia 42703, o hook ignorava o erro e o card da Home "cotações
  aguardando sua aprovação" mostrava sempre 0. Agora o select pede só colunas que existem e o
  erro vai para o console. Uma falha continua dando 0 e não esconde o card. No banco de teste, a
  mesma consulta passou de 42703 para 1 linha (COT-TESTE-C3).
- `QuotationDrawer`: o valor do vencedor usa `!= null`, para uma proposta de R$ 0,00 não
  aparecer como "0" solto.
- Verificação: typecheck com os mesmos 25 erros antigos; lint limpo nos arquivos novos e sem erro
  novo nos antigos; suíte completa passando.
- Na tela, contra o banco de teste, depois de recarregar a `COT-202612-CE0S`:
  - o painel mostra "Fornecedor Selecionado: ATACADAO DA LIMPEZA, R$ 30,00";
  - o modal do pedido `PED-202612-EXJS` mostra "Fornecedor Vencedor: ATACADAO DA LIMPEZA";
  - o PDF baixado imprime "FORNECEDOR VENCEDOR / ATACADAO DA LIMPEZA".
- **Fora desta issue:** `src/lib/database.types.ts` ainda declara `selected_supplier_id` e
  `selected_price` em `quotations`. O fluxo legado `selectQuotationWinner`
  (`src/hooks/useInventory.ts:912`) e `src/modules/estoque/domain/mapeadores.ts:222-270` ainda
  gravam ou leem essas colunas. Vale uma limpeza à parte, depois de confirmar que o fluxo
  legado não tem uso.
