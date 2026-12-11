# 22: Cotações: propostas

**What to build:** o hook de Cotações (cerca de 2400 linhas) é dividido começando pelas propostas: registrar, editar e excluir proposta de fornecedor viram um hook próprio que o hook de Cotações compõe.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] O hook de Cotações devolve a mesma interface às telas de Cotações e de Aprovação do gestor.
- [ ] Roteiro: criar cotação, convidar fornecedores, registrar proposta, escolher vencedora, aprovar como gestor e por alçada, converter em compra.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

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
