# 41: Cotações, itens e propostas alteráveis por qualquer usuário logado

**What to build:** só quem trabalha com Cotações grava nelas pelo banco. Hoje qualquer usuário
logado consegue, pela API do Supabase, alterar qualquer cotação (inclusive a proposta
vencedora e os totais), e criar, alterar ou apagar itens, propostas, itens de proposta,
fornecedores convidados e mensagens de qualquer cotação. A tela exige `canManageQuotations`
(`App.tsx:294`); o banco não.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [ ] Tirar a política `RLS SET` de `quotation_items` (`FOR ALL ... USING true WITH CHECK
      true`). Como as políticas se somam, ela anula `quotation_items_insert/update/delete`.
      Conferir antes: essas três exigem `canManageRoles`, que não é a chave de Cotações;
      provavelmente a `RLS SET` foi criada porque elas barravam o uso normal.
- [ ] Decidir com o usuário a chave de gravação por tabela: `canManageQuotations` para tudo,
      ou as chaves finas que a tela já usa (`canCreateQuotations`, `canStartQuotation`,
      `canSelectWinnerQuotation`, `canConvertQuotation`, `canAdministerQuotations` etc.).
- [ ] Mapear quem grava sem ter `canManageQuotations`: a SC vira cotação em "Iniciar
      Cotação" (`useInventory.ts:806`, grava `quotations` e `quotation_items`); a aprovação
      do gestor e por alçada (as RPCs são SECURITY DEFINER, mas conferir os updates diretos de
      `useQuotationApproval.ts`); as mensagens (`trigger_send_quotation_messages`); a EVA ou
      outro servidor (service role passa).
- [ ] Leitura: hoje todas as tabelas de cotação são legíveis por qualquer logado. Decidir se
      fica assim (preços e fornecedores) ou se restringe.
- [ ] Ensaiar no banco de teste com `ROLLBACK`, simulando um usuário sem permissão de
      Cotações e os papéis que gravam (comprador, gestor, aprovador por alçada).

## Achado (16/Dez/2026)

Na pesquisa da issue 40, em produção (só leitura, `supabase db query --linked`). Todas as
políticas abaixo são para `authenticated`; sem login não há acesso.

| Tabela | Aberto para qualquer logado |
|---|---|
| `quotations` | SELECT, INSERT, UPDATE (`USING true`); DELETE só em `draft` |
| `quotation_items` | tudo (`RLS SET`, FOR ALL) |
| `quotation_proposals` | SELECT, INSERT, UPDATE, DELETE |
| `quotation_proposal_items` | SELECT, INSERT, UPDATE, DELETE |
| `quotation_invited_suppliers` | SELECT, INSERT, UPDATE, DELETE |
| `quotation_messages` | SELECT, INSERT, UPDATE |
| `quotation_audit_logs` | SELECT, INSERT (o histórico pode ser forjado) |
| `quotation_approvals` | SELECT; DELETE só do nível `manager` com condição |

Os gatilhos de `quotations` protegem o status (`trigger_quotations_proteger_status`), os
campos de informação (`trigger_quotation_guard_info_edit`), o gestor
(`trigger_quotation_enforce_requester_manager`) e a SC aprovada
(`trigger_quotations_exigir_sc_aprovada`), mas não `selected_proposal_id`,
`final_total_amount` nem `estimated_total`. Ou seja, um usuário qualquer pode trocar a
vencedora ou o valor de uma cotação que espera aprovação, e o nível de alçada sai desse valor.

## Comments
