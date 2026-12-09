# 08 — Quebrar `useQuotation.ts`

**What to build:** o `modules/quotations/hooks/useQuotation.ts` (2425 linhas, 25 commits
em 6 meses) é um hook que faz quase tudo das cotações. Separar as consultas, as ações de
cada etapa do fluxo (a máquina de estados já está em `workflow/stateMachine.ts`) e a
geração de documentos, mantendo a interface que as telas usam hoje.

Plano: §1, §2 Fase 3.

**Blocked by:** —

**Status:** needs-triage

- [ ] Mapear o que o hook devolve e quem usa cada parte.
- [ ] Propor a divisão (vocabulário do `/codebase-design`) e combinar com o usuário.
- [ ] As telas de Cotações e de Aprovação do gestor não mudam.
- [ ] Verificação do PLANO §4: criar cotação, enviar ao fornecedor, aprovar como gestor, gerar PDF.

## Comments
