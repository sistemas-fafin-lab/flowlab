# 41: Cotações, itens e propostas alteráveis por qualquer usuário logado

**What to build:** só quem trabalha com Cotações grava nelas pelo banco. Hoje qualquer usuário
logado consegue, pela API do Supabase, alterar qualquer cotação (inclusive a proposta
vencedora e os totais), e criar, alterar ou apagar itens, propostas, itens de proposta,
fornecedores convidados e mensagens de qualquer cotação. A tela exige `canManageQuotations`
(`App.tsx:294`); o banco não.

**Blocked by:** None (can start immediately)

**Status:** done (na branch `refactor/plano-arquitetura` e no banco de teste, 16/12/2026; falta a produção)

- [x] Tirar a política `RLS SET` de `quotation_items` (`FOR ALL ... USING true WITH CHECK
      true`). Como as políticas se somam, ela anula `quotation_items_insert/update/delete`.
      Conferir antes: essas três exigem `canManageRoles`, que não é a chave de Cotações;
      provavelmente a `RLS SET` foi criada porque elas barravam o uso normal.
- [x] Decidir com o usuário a chave de gravação por tabela: `canManageQuotations` para tudo,
      ou as chaves finas que a tela já usa (`canCreateQuotations`, `canStartQuotation`,
      `canSelectWinnerQuotation`, `canConvertQuotation`, `canAdministerQuotations` etc.).
- [x] Mapear quem grava sem ter `canManageQuotations`: a SC vira cotação em "Iniciar
      Cotação" (`useInventory.ts:806`, grava `quotations` e `quotation_items`); a aprovação
      do gestor e por alçada (as RPCs são SECURITY DEFINER, mas conferir os updates diretos de
      `useQuotationApproval.ts`); as mensagens (`trigger_send_quotation_messages`); a EVA ou
      outro servidor (service role passa).
- [ ] Leitura: hoje todas as tabelas de cotação são legíveis por qualquer logado. Decidir se
      fica assim (preços e fornecedores) ou se restringe.
- [x] Ensaiar no banco de teste com `ROLLBACK`, simulando um usuário sem permissão de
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

**16/Dez/2026 — mapa de quem grava (código e produção, só leitura).**

Contexto: a auditoria de 02/12 (`20261202210000_quotations_status_protegido.sql`, S-10) já
protegeu o status, tirou a `RLS set` de `quotations` e fechou `quotation_approvals`. Deixou de
fora, registrado lá, quem converte/cancela e a leitura. A `RLS SET` de `quotation_items` e as
tabelas de propostas não entraram.

Gravações pelo client (30 pontos): `useQuotation.ts`, `useQuotationProposals.ts`,
`useQuotationApproval.ts`, `useInventory.ts` e `MessagingService.ts`.

| Quem | Tela / caminho | Permissão que a tela exige | Grava direto |
|---|---|---|---|
| Comprador | `/quotations` | `canManageQuotations` | tudo de cotação |
| Quem aprova SC | "Iniciar Cotação" na gestão de Solicitações (`useInventory.ts:806`) | `canApproveRequests` | `quotations` (insert/update), `quotation_items` (insert/update) |
| Gestor do solicitante | `/quotations/manager-approvals` (sem guarda de rota) | nenhuma; o banco confere que é o gestor | decisão pela RPC (definer); `quotation_audit_logs` (insert, `manager_approved`, `approval_stage_waived`) |
| Aprovador por alçada | mesma tela / drawer | alçada | RPC (definer); `quotation_audit_logs` |
| Qualquer um que muda `quotations` | gatilho `trigger_send_quotation_messages` | — | `quotation_messages` (insert), **sem SECURITY DEFINER** |

Produção:
- Cargos com `canApproveRequests` **sem** `canManageQuotations`: Comercial (3 ativos) e
  Supervisor de RH (1). Fecham "Iniciar Cotação" se a regra for só `canManageQuotations`.
- Histórico de 180 dias (`quotation_audit_logs`): quase tudo de "Compras e Estoque"; o cargo
  "Qualidade 2", sem `canManageQuotations`, gravou 3 `manager_approved` (gestor).
- Gatilhos de `quotations`: `quotation_enforce_requester_manager`, `quotation_guard_info_edit`
  e `quotations_exigir_sc_aprovada` são definer; `quotations_proteger_status` e
  `trigger_quotation_messages` não.

Proposta de regras (a decidir):
- `quotations` UPDATE e `quotation_items` INSERT/UPDATE/DELETE: `canManageQuotations` ou
  `canApproveRequests` (Iniciar Cotação). Sai a `RLS SET`.
- `quotation_proposals`, `quotation_proposal_items`, `quotation_invited_suppliers`:
  `canManageQuotations`.
- `quotation_audit_logs` INSERT: só com `performed_by = auth.uid()` (o gestor continua
  gravando; ninguém grava em nome de outro).
- `quotation_messages`: `trigger_quotation_messages` vira SECURITY DEFINER antes de fechar o
  INSERT; UPDATE só `canManageQuotations` (conferir quem usa `MessagingService` — a tela de
  configuração de mensageria).
- Proteger `selected_proposal_id` e `final_total_amount` fora de `under_review` (um gatilho,
  como o do status), para ninguém trocar a vencedora de cotação em aprovação.

**16/Dez/2026 — decisão do usuário:** aprovadas as regras da proposta acima, inclusive
"Iniciar Cotação" por quem tem `canApproveRequests` (gravar `quotations` e `quotation_items`
com `canManageQuotations` ou `canApproveRequests`).

**16/Dez/2026 — implementado.** Migration
`supabase/migrations/20261216190000_quotations_gravacao_por_permissao.sql`, verificação em
`supabase/scripts/verificar_quotations_gravacao_por_permissao.sql`. Aplicada e registrada no
banco de teste; **falta a produção**.

- Regras aprovadas aplicadas. `quotations` INSERT/UPDATE/DELETE (DELETE continua só em
  rascunho) e `quotation_items`: `canManageQuotations` ou `canApproveRequests`; sai a `RLS SET`
  e as políticas `canManageRoles`. Propostas, itens de proposta e convidados:
  `canManageQuotations`. Histórico: só `performed_by = auth.uid()`.
  `trigger_quotation_messages` virou SECURITY DEFINER. `quotation_messages` INSERT/UPDATE:
  `canManageQuotations` ou `canManageUsers` (a tela `/messaging-settings`, que usa o
  `MessagingService`, é de `canManageUsers`).
- Gatilho `quotations_proteger_vencedora`: vencedora e valor final mudam juntos, a proposta
  tem de ser da cotação e o valor é o total dela. Limpar os dois só voltando para análise.
  `estimated_total` não muda pelo client (é do gatilho dos itens).
- **Ajustes à decisão**, achados no código:
  1. O gestor do pedido troca a vencedora na etapa dele (`ManagerApprovalsPage` →
     `selectWinner`), sem `canManageQuotations`. Para não quebrar isso, ele grava a cotação
     e as propostas dela só em `awaiting_manager_approval`, e só as colunas da vencedora
     (gatilhos `quotations_proteger_vencedora` e `quotation_proposals_proteger`). Não cancela,
     não muda status nem valores.
  2. A troca da vencedora ficou liberada nos 4 status de `canSelectWinner`
     (`waiting_responses`, `under_review`, `awaiting_manager_approval`, `awaiting_approval`),
     e não só em `under_review`. A tela troca a vencedora nas duas etapas de aprovação. O que
     barra a fraude é a proposta ter de ser da cotação e o valor ter de ser o total dela; a RPC
     de decisão confere a alçada pelo valor na hora de aprovar.
- Ensaios: o script passa (8 blocos) com ROLLBACK e depois de aplicado. Ele simula um
  usuário sem cargo, quem aprova SC, o comprador e o gestor do pedido. O aprovador por
  alçada não foi simulado à parte: ele só grava por RPC (definer) e no histórico em nome
  próprio. Na tela (localhost:5173), o comprador escolheu a vencedora e o histórico gravou.
  Pela API (supabase-js com `teste.calendario.cr`): um usuário qualquer ficou barrado, e o
  gestor do pedido trocou a vencedora mas não conseguiu forjar o valor nem mudar a proposta.
  O banco de teste voltou ao estado de antes dos testes.
- Fica em aberto: a leitura de todas as tabelas de cotação continua aberta a qualquer logado
  (as regras aprovadas não tratam disso).


**17/Dez/2026 — decisão do usuário:** aprovados os dois ajustes (o gestor do pedido troca a
vencedora na etapa dele; a troca fica nos 4 status de `canSelectWinner`). A migration ainda
não vai para a produção, por decisão do usuário.
