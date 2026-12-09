# 04 — Dados de Solicitações fora das telas

**What to build:** as telas de Solicitações deixam de chamar o Supabase direto:
`components/RequestManagement.tsx` (9 chamadas), `RequestChat.tsx` (5),
`TemplateManagerModal.tsx` (4) e `RequestPeriodConfig.tsx` (4). As consultas vão para
hooks/serviços no padrão da issue 01, de preferência junto do `useInventory.ts` ou de um
hook de solicitações novo.

É o primeiro passo da issue 07: o `RequestManagement.tsx` só pode ser quebrado depois que
as consultas saírem dele.

Plano: §3 (linha Solicitações), §4.

**Blocked by:** 01

**Status:** needs-triage

- [ ] Levar as consultas para hooks/serviços; a regra do período de solicitações (`request_periods`) vira função pura com teste, se ainda não for.
- [ ] Chat da solicitação continua em tempo real (Realtime).
- [ ] Nenhum `.from(` nos quatro arquivos.
- [ ] Verificação do PLANO §4: criar SC/SM, aprovar, rejeitar, conversar no chat, usar template e mudar o período.

## Comments
