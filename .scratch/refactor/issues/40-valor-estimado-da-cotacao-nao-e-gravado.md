# 40: Valor estimado da cotação não é gravado (aparece R$ 0,00 depois de voltar para análise)

**What to build:** o valor estimado da cotação (soma de quantidade × preço estimado dos itens)
passa a ser gravado em `quotations.estimated_total` ao criar a cotação e ao adicionar ou remover
item. `final_total_amount` fica só para o total da proposta vencedora.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `createQuotation` grava `estimated_total` com o total dos itens e deixa
      `final_total_amount` vazio (hoje grava o estimado em `final_total_amount`,
      `useQuotation.ts`, `insertData`).
- [ ] `addItem` e `removeItem` regravam `estimated_total` no banco (hoje só mudam o estado
      local; depois de recarregar, o valor volta ao da criação).
- [ ] Cotações já gravadas: decidir o acerto dos dados (ver Contexto). Conferir na produção,
      só leitura, quantas cotações têm `estimated_total` nulo e em que status.
- [ ] Regra do total estimado como função pura, com teste (hoje o `reduce` está repetido em
      `createQuotation`, `addItem` e `removeItem`).
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas abertas logado no `npm run dev`, contra o banco de teste.

## Contexto (16/Dez/2026)

Achado no roteiro da issue 23. A cotação `COT-202612-POPS` foi criada com "Valor Estimado
R$ 37,50" (10 un × R$ 3,75). Depois de escolher a vencedora (R$ 30,00), enviar ao gestor e
"Reverter Etapa" para análise, a tela recarregou e mostrou "Valor Estimado R$ 0,00".

Causa:
- `createQuotation` nunca grava `estimated_total`. Ele grava o estimado em
  `final_total_amount`, um contorno de antes da coluna existir (migration
  `20260428120002_quotations_estimated_total.sql`, que criou a coluna e copiou o valor só das
  linhas que já existiam).
- Escolher a vencedora sobrescreve `final_total_amount` com o total da proposta, e voltar para
  análise o apaga (`revertStatus`). A partir daí a cotação fica sem nenhum valor no banco.
- `fetchQuotations` lê `estimated_total || final_total_amount || 0`, e por isso mostra R$ 0,00.

Efeitos além da tela:
- **Nível de alçada errado depois de voltar para análise.** `requiredApprovalLevel` vem de
  `final_total_amount ?? estimated_total ?? 0`, e as RPCs de decisão fazem a mesma conta. Até
  escolher a vencedora de novo, a cotação vale R$ 0 (nível 1). A escolha regrava o total, então
  o envio para aprovação sai certo. O risco fica nas telas e nos filtros nesse meio tempo.
- **"Valor Final" aparece antes de haver vencedora.** O drawer mostra "Valor Final" quando
  `final_total_amount` existe, e no rascunho ele é o estimado (visto: "Valor Final R$ 37,50" em
  `COT-202612-POPS` recém-criada).
- O indicador "Valor em Análise" e os filtros por valor da lista usam `estimatedTotalAmount`.

Para o acerto dos dados já gravados: nas cotações sem vencedora, o `final_total_amount` atual
é o estimado e pode ser copiado para `estimated_total`. Nas que já tiveram vencedora, o
estimado original se perdeu, mas dá para recalcular pelos itens (`quotation_items.quantity` ×
`estimated_unit_price`).

Registros do banco de teste que mostram o problema: `COT-202612-POPS` (convertida) e
`COT-202612-H2UH` (cancelada).

## Comments

**16/Dez/2026 — pesquisa (código e produção, só leitura).**

Código:
- Dois caminhos criam cotação: `createQuotation` (`useQuotation.ts:638`, grava o estimado em
  `final_total_amount`) e "Iniciar Cotação" da SC (`useInventory.ts:806`, não grava nenhum dos
  dois e o item vai sem `estimated_unit_price`). `addItem`/`removeItem` (`useQuotation.ts:796`
  e `:853`) só mudam o estado local. Não há edição de preço estimado de item.
- Leem o valor: `useQuotation.ts:196` (`estimated_total || final_total_amount || 0`),
  `getQuotationAmountFromRow`/`getQuotationAmount` (`final ?? estimated`), as RPCs
  `quotation_record_decision` e `quotation_record_manager_decision`, a contagem da Home, o
  resumo diário, o PDF, o drawer, a lista e o modal do pedido.
- Nenhum gatilho de `quotations` mexe nos totais (`quotation_guard_info_edit` só registra
  título, descrição etc.).

Produção:
- 43 cotações: 41 `converted_to_purchase` e 2 `awaiting_manager_approval`. **Todas com
  `estimated_total` nulo**; todas têm `final_total_amount` (o total da vencedora). Nenhuma em
  rascunho ou análise, então hoje o R$ 0,00 não aparece; mas a tela mostra o total da vencedora
  como "Valor Estimado".
- 25 têm preço estimado nos itens (dá para recalcular `estimated_total` pela soma de
  `quantity × estimated_unit_price`); as outras 18 não têm estimativa e ficam nulas.

Proposta:
1. Um gatilho em `quotation_items` (INSERT/UPDATE/DELETE) recalcula
   `quotations.estimated_total`. Cobre os dois caminhos de criação e as mudanças de item sem
   depender da tela, e a regra fica num lugar só (a issue pedia função pura; no banco o
   cálculo é uma soma, testável no ensaio).
2. `createQuotation` deixa de gravar `final_total_amount`; ele fica só para a vencedora.
3. Acerto: recalcular `estimated_total` das 25 pelos itens, na mesma migration.
4. No front, `estimatedTotalAmount` passa a ler só `estimated_total` (sem cair no final).

**Achado de segurança (fora desta issue, vale issue própria):** em produção,
`quotation_items` tem a política `RLS SET` (`FOR ALL ... USING true`), que anula as políticas
`quotation_items_insert/update/delete` (`canManageRoles`): qualquer logado altera ou apaga
itens de qualquer cotação pela API. E `quotations_update` é `USING (true)`: qualquer logado
altera qualquer cotação (os gatilhos protegem status e campos de informação, mas não os
totais nem `selected_proposal_id`).
