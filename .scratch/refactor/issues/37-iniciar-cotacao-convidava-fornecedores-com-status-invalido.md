# 37: "Iniciar Cotação" tentava convidar todos os fornecedores com status inválido

**What to build:** o botão "Iniciar Cotação" da Gestão de Solicitações
(`RequestManagement.handleStartQuotation` → `useInventory.createQuotation`) cria a cotação e
o item sem convidar fornecedores. Eles são escolhidos na tela de Cotações.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Tirar de `createQuotation` (`src/hooks/useInventory.ts`) o insert em
      `quotation_invited_suppliers` de todos os fornecedores ativos.
- [x] Typecheck sem erro novo, lint no arquivo, testes de `src/modules/estoque` e `src/hooks`.
- [x] Conferir no dev (banco de teste): "Iniciar Cotação" cria cotação e item, sem erro no
      console.

## Contexto (11/Dez/2026)

Achado ao testar a issue 15 no navegador. O insert mandava `status: 'invited'`, mas
`quotation_invited_suppliers_status_check` só aceita `pending`, `responded`, `declined` e
`no_response` (desde `20260219120000_expand_quotations_module`). O PostgREST devolvia 400
(23514), o erro só ia ao console e a cotação nascia sem convidados. O código era o mesmo no
`main`, então em produção o convite automático nunca gravou.

Trocar para `'pending'` foi descartado. O convite passaria a funcionar e cada cotação
iniciada por ali convidaria todos os ativos (96 no banco de teste, 24 com WhatsApp). Ao
enviar aos fornecedores, `trigger_quotation_messages` cria uma mensagem de WhatsApp para
cada convidado `pending` com número. Tirar o convite mantém o que já acontecia na prática.

## Fora desta issue

- Em `useQuotation`, `addSupplier` e `removeSupplier` só mudam o estado da tela e o histórico
  (`addAuditLog`). Não gravam nem apagam linha em `quotation_invited_suppliers`. Vale
  conferir se a tela de Cotações persiste os fornecedores por outro caminho.
- `handleStartQuotation` ainda barra a criação quando não há fornecedor ativo ("Cadastre
  fornecedores antes de criar cotações"). Essa checagem só fazia sentido por causa do
  convite automático.

## Comments

**Verificação:**
- `npx tsc --noEmit`: só os 25 erros antigos. `npx eslint src/hooks/useInventory.ts`: limpo.
  `vitest` em `src/modules/estoque` e `src/hooks`: 23 testes passando.
- `npm run dev` contra o banco de teste: "Iniciar Cotação" na REQ675 fez o POST de
  `quotations` (201) e de `quotation_items` (201), sem chamada a
  `quotation_invited_suppliers` e sem erro no console. Cotação apagada depois pelo pooler
  (cotações de volta a 5).
