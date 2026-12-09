# Refactor da arquitetura

Status: Fase 1 no ar (PR #44, 09/Dez/2026); Fases 2 a 4 abertas

## Contexto

Refactor em passos pequenos, cada um pronto para ir ao ar sozinho. O diagnóstico, as
fases e as regras estão em `docs/plans/refactor/PLANO_REFACTOR.md`. **Esse plano é a fonte
da verdade.** As issues abaixo citam as seções dele em vez de repetir o conteúdo.

## Decisões já fechadas com o usuário (09/Dez/2026), não reabrir sem motivo novo

- **Não migrar para Next.js agora.** A decisão volta na issue 11, depois das Fases 2 e 3.
- **Nada de branch longa de refactor.** Cada issue tem a própria branch curta e o próprio PR.
- **O deploy é só na Vercel.** O Docker/VPS do FlowLAB foi removido. O
  `docker-compose.yaml` (WAHA) fica.
- **Testes do repassador de dev pelo HTTP** (servidor do Vite de verdade), não pelas
  funções internas.

## Fases e issues

| # | Issue | Fase | Depende de |
|---|---|---|---|
| 01 | Padrão de acesso a dados: react-query ou hooks com `useDataCache` | 2 | — |
| 02 | Dados de TI fora das telas | 2 | 01 |
| 03 | Dados de Usuários fora da tela | 2 | 01 |
| 04 | Dados de Solicitações fora das telas | 2 | 01 |
| 05 | Consultas avulsas fora das telas | 2 | 01 |
| 06 | Quebrar `bdLab.ts` do Faturamento | 3 | — |
| 07 | Quebrar `RequestManagement.tsx` | 3 | 04 |
| 08 | Quebrar `useQuotation.ts` | 3 | — |
| 09 | Quebrar `AgendamentosPage.tsx` | 3 | — |
| 10 | Pendências da revisão da Fase 1 | 1 | — |
| 11 | Decidir sobre o Next.js | 4 | 02 a 09 |

## Convenções que valem para todas as issues

- **Verificação** (PLANO §4): typecheck sem erro novo, lint nos arquivos tocados,
  `npm test` e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.
- **Não muda comportamento.** Um bug achado no caminho vira issue nova.
- **Status** segue `docs/agents/triage-labels.md`: `needs-triage`, `ready-for-agent`,
  `ready-for-human`, `done`.
