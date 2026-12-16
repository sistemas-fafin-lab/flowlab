# 39: Fornecedor vencedor some da cotação depois de recarregar (pedido e PDF saem com "—")

**What to build:** o nome (e o id) do fornecedor vencedor de uma cotação passam a vir da
proposta vencedora (`selected_proposal_id` → `quotation_proposals.supplier_name` /
`supplier_id`) quando `fetchQuotations` carrega as cotações, em vez de colunas que não existem.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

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

## A conferir antes de corrigir

- Se o banco de produção tem `selected_supplier_id` / `selected_supplier_name`. A migração
  `20260219120000_expand_quotations_module` é o ponto de partida. Se produção tiver as colunas
  preenchidas, a correção precisa preferir o valor gravado e só cair na proposta quando ele
  faltar.
- Na mesma linha, `selectedTotalAmount: q.selected_price` e
  `finalTotalAmount: q.selected_price ?? q.final_total_amount` leem `selected_price`, que
  também não apareceu no `select('*')` do banco de teste. `getQuotationAmountFromRow` e a RPC
  `quotation_record_decision` (`20260902150000_fix_quotation_record_decision_selected_price`)
  dependem da mesma regra. Conferir se a coluna existe em produção antes de mexer; se não
  existir em lugar nenhum, a issue deve dizer se ela sai do código.

## Comments
