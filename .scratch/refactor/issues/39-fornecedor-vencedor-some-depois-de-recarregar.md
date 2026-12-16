# 39: Fornecedor vencedor some da cotação depois de recarregar (pedido e PDF saem com "—")

**What to build:** o nome (e o id) do fornecedor vencedor de uma cotação passam a vir da
proposta vencedora (`selected_proposal_id` → `quotation_proposals.supplier_name` /
`supplier_id`) quando `fetchQuotations` carrega as cotações, em vez de colunas que não existem.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `fetchQuotations` (`src/modules/quotations/hooks/useQuotation.ts:259-260`) preenche
      `selectedSupplierId` e `selectedSupplierName` a partir da proposta vencedora, que já vem
      carregada em `proposals`. Regra pura, com teste.
- [ ] O modal "Pedido Gerado com Sucesso" e o PDF da Ordem de Compra
      (`components/PurchaseOrderModal.tsx:101` e `:306`) mostram o fornecedor vencedor.
- [ ] O drawer da cotação (`QuotationDrawer.tsx:554`) e a tela de Aprovação do gestor
      (`ManagerApprovalsPage.tsx:129`) mostram o vencedor depois de recarregar a página.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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
