# 06 — Quebrar `bdLab.ts` do Faturamento

**What to build:** o `api/_lib/faturamento/bdLab.ts` (4776 linhas) é o arquivo que mais
muda no projeto: **86 commits em 6 meses**. Ele concentra todas as consultas ao MySQL de
backup do laboratório para o Faturamento. Quebrar em módulos por assunto (por exemplo
lotes, glosas e recursos, pendências, guias, recebidos, comparativos), mantendo a mesma
conexão e sem mudar nenhuma consulta.

Plano: §1 (tabela dos arquivos gigantes), §2 Fase 3.

**Blocked by:** —

**Status:** needs-triage

- [ ] Mapear as funções exportadas e quem importa cada uma (handlers em `api/_lib/handlers/faturamento-*`).
- [ ] Propor os módulos de destino com o vocabulário do `/codebase-design` e combinar com o usuário antes de mover.
- [ ] Mover sem mudar SQL; os testes que já existem continuam passando sem alteração.
- [ ] Verificação do PLANO §4, abrindo Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário e Situação de Guias.

## Comments
