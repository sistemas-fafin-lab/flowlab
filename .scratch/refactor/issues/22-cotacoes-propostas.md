# 22: Cotações: propostas

**What to build:** o hook de Cotações (cerca de 2400 linhas) é dividido começando pelas propostas: registrar, editar e excluir proposta de fornecedor viram um hook próprio que o hook de Cotações compõe.

**Blocked by:** None (can start immediately)

**Status:** done (na branch `refactor/plano-arquitetura`, 16/12/2026; falta ir ao ar)

- [x] O hook de Cotações devolve a mesma interface às telas de Cotações e de Aprovação do gestor.
- [x] Roteiro: criar cotação, convidar fornecedores, registrar proposta, escolher vencedora, aprovar como gestor e por alçada, converter em compra.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- `useQuotation.ts`: 2.425 linhas, 29 funções assíncronas, 34 consultas ao Supabase, 3 RPCs.
  14 commits em 90 dias. Usado por `QuotationManagementPage`, `CreateQuotationModal` e
  `ManagerApprovalsPage`.
- **Não há teste do hook.** Os testes do módulo cobrem só utilitários (`utils/*.test.ts`),
  `notifications` e `pendingApprovalDigest`. O plano conta com os testes existentes como rede
  de segurança, e aqui essa rede não existe.
- Proposta: antes de mover, tirar a lógica que não é consulta de `submitProposal` (cerca de
  200 linhas), `updateProposal` e `deleteProposal` para funções puras com teste. Depois o hook
  de propostas só consulta e chama essas funções.
- O roteiro grava no banco de teste (cotação, proposta, aprovação, compra). Anotar os registros
  criados para conferir ou limpar depois.

**16/Dez/2026 — propostas num hook próprio; roteiro feito até escolher a vencedora.**

- `hooks/useQuotationProposals.ts`: `submitProposal`, `updateProposal` e `deleteProposal`.
  `useQuotation` compõe o hook (passa `quotations`, `setQuotations`, `suppliers` e
  `addAuditLog`) e devolve as mesmas chaves de antes. `useQuotation.ts`: 2.425 → 2.031 linhas.
- `utils/proposals.ts` (com teste, 17 casos): `priceProposal` (itens, total com custos
  adicionais, maior prazo), `planLegacyItems` / `renameLegacyItems` (itens `_legacy_item` viram
  linhas reais), `statusAfterNewProposal`, `proposalChangeError` (quando editar/excluir é
  recusado) e as linhas do banco (`proposalItemRows`, `proposalFieldsRow`). Ficou em `utils/` e
  não em `domain/` porque as regras puras de Cotações já moram em `utils/`.
- A revisão de spec achou uma diferença: a troca dos ids sintéticos no estado local passou a
  usar a lista capturada antes do `await`. Corrigido: o setter aplica o `idMap` sobre o estado
  mais recente, como antes.
- **Continua fora do ADR 0002:** o hook novo grava com `useCallback` + `setQuotations`, não com
  `useMutation`. É de propósito: as telas dependem da interface atual, e a troca de padrão vale
  para o módulo inteiro, depois da 23.
- Verificação: typecheck com os mesmos 25 erros antigos, lint limpo nos arquivos novos (o
  `useQuotation.ts` mantém os 17 erros antigos, nenhum novo), suíte completa (330 arquivos,
  3.917 testes).
- Roteiro em `localhost:5173`, logado, contra o banco de teste:
  - Criar a cotação com 1 item (10 un) e 2 fornecedores convidados.
  - Proposta da A&B: R$ 4,00 + frete R$ 10 = R$ 50,00. Proposta da AC COELHO: R$ 35,00.
  - Proposta da ATACADAO, que não estava convidada: entra pelo caminho de convite automático,
    R$ 30,00.
  - No banco: totais, custos adicionais, prazo, forma de pagamento e observação do item
    conferem. O histórico registra cada `supplier_response`.
  - Editar a AC COELHO para R$ 3,20: grava R$ 32,00 e a observação, troca o item e registra
    "Proposta editada".
  - Excluir a A&B: a proposta e os itens saem (cascade) e o histórico registra "Proposta
    excluída". Depois a A&B foi registrada de novo, com R$ 40,00.
  - Avançar para análise e escolher a ATACADAO: `selected_proposal_id` e `final_total_amount`
    = 30 gravados, as outras propostas ficam `rejected`.
  - A tela de Aprovação do gestor abre sem erro.
- **Já era assim antes (não mudou):** registrar proposta calcula o novo status só no estado
  local (`waiting_responses` / `under_review`). A tela faz `refresh()` logo depois, então a
  cotação volta ao status gravado (Rascunho). Avançar é sempre manual.
- **Pendente do roteiro:** enviar para aprovação, aprovar como gestor e por alçada e converter
  em compra. Essas etapas mandam e-mail de verdade: o dev carrega o SMTP do `.env`. Não confirmei
  quem receberia, então ficaram para quando isso for combinado. São funções da issue 23.
- Registros criados no banco de teste: cotação `COT-202612-CE0S`
  (`b7ea2d55-f868-4662-aa93-e6cee2562eea`, em análise), propostas `26691f25…` (ATACADAO,
  vencedora), `5e1a55ad…` (AC COELHO) e `aed10534…` (A&B). A primeira proposta da A&B,
  `ed8a02dd…`, foi excluída. Há também as entradas de `quotation_audit_logs` dessa cotação.

**16/Dez/2026 — roteiro: etapa do gestor feita; a alçada parou na permissão.** Com o usuário
autorizando, os e-mails de "TESTE Gestor A", "TESTE Gestor B" e "TESTE Aprovador" foram trocados
por um endereço de teste. Depois foram restaurados e conferidos, inclusive na view das alçadas.
- Enviar para aprovação, com o gestor "TESTE Gestor A (sem alçada)": o status fica
  `awaiting_manager_approval` e sai 1 e-mail (`/api/notifications/email` → 200).
- Aprovar como gestor, decidido pelo administrador: grava `quotation_approvals` (`manager`,
  `approved`, com assinatura eletrônica), o status vai para `awaiting_approval` e saem 2 e-mails
  para os aprovadores por alçada (200).
- **Pendente:** aprovar por alçada e converter em compra. O banco recusou a aprovação por alçada
  com "Usuário sem permissão para aprovar/rejeitar cotações", porque o usuário logado é
  administrador mas não tem alçada. Isso é regra do banco (RPC), não da mudança. Para terminar, é
  preciso entrar como "TESTE Aprovador (alçada 100 mil)" ou dar uma alçada ao usuário logado. A
  cotação `COT-202612-CE0S` ficou em `awaiting_approval`.

**16/Dez/2026 — roteiro completo.**
- Aprovar por alçada: o usuário aprovou com uma conta que tem alçada (Gabriel Queiroz, Nível 1).
  Gravou `quotation_approvals` (`level_1`, `approved`), e o status foi para `approved`.
- Converter em compra (no dev, logado como administrador): gerou o pedido `PED-202612-EXJS`, de
  R$ 30,00, com 10 un de Luva Multiuso Amarela, pagamento Pix em 30 dias e entrega em 3 dias. A
  cotação ficou `converted_to_purchase`, com `purchase_order_id` `bc370dd6…` e
  `converted_to_purchase_at` gravados.
- **Achado antigo, não desta issue:** o modal do pedido e o PDF da Ordem de Compra mostram
  "Fornecedor Vencedor: —". `fetchQuotations` lê `q.selected_supplier_name`
  (`useQuotation.ts:260`), mas a coluna não existe em `quotations`. Depois de qualquer
  `refresh()`, o nome do vencedor some. Vem do commit que criou o módulo (`38b8e2ab`). Vale uma
  issue própria: buscar o nome pela proposta `selected_proposal_id` (o `supplier_name` dela).

**16/Dez/2026 — conferência antes de fechar.** Os três critérios estão marcados e conferem com
o código: `hooks/useQuotationProposals.ts` (commit `c74567a0`), regras em `utils/proposals.ts`
com teste, e o roteiro completo (as etapas que faltavam foram feitas no roteiro da 23, ver
"16/Dez/2026 — roteiro completo"). O achado do fornecedor vencedor virou a issue 39 (done).
Só falta trocar o Status para done. Registros de teste no banco de teste: `COT-202612-CE0S` e
as propostas listadas acima.
