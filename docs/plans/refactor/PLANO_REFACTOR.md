# Plano — Refactor da arquitetura do FlowLab

> **Status:** Fase 1 no ar (PR #44, 09/Dez/2026). Fase 2 começa pela issue 01 (cliente único do react-query); a Fase 3 pode começar em paralelo.
> **Criado em:** 09/Dez/2026, a partir da análise feita na branch `refactor/arquitetura`.
> **Issues:** `.scratch/refactor/spec.md` e `.scratch/refactor/issues/01` a `26`.

---

## 0. Objetivo

Deixar o código mais fácil de mudar sem trocar de stack de uma vez. O sistema tem cerca de
261 mil linhas e recebe mais de um commit por dia na `main`. Por isso, o refactor é feito
em passos pequenos, cada um pronto para ir ao ar sozinho, e não numa branch longa que
depois não volta mais para a `main`.

## 1. Diagnóstico (09/Dez/2026)

| O quê | Número | Observação |
|---|---|---|
| Tamanho | 959 arquivos em `src/`, 393 em `api/`, ~261 mil linhas | 286 arquivos de teste |
| Ritmo | 591 commits nos últimos 3 meses | Branch longa = merge impossível |
| Telas | 81 rotas no `App.tsx` | Todas carregadas de uma vez até a Fase 1 |
| Acesso ao banco pelo navegador | **548** chamadas `.from('tabela')` em **89** arquivos | A primeira contagem (188 em 51) só pegava `supabase.from(` numa linha só |
| Componentes que falam direto com o banco | **29** arquivos `.tsx` | Concentrados em TI, Usuários e Solicitações (ver §3) |
| react-query | Usado de fato só no módulo Qualidade (29 arquivos) | O resto usa hooks próprios com `useEffect` e o `useDataCache` |

Os módulos novos (`src/modules/*`) já separam o acesso a dados em `hooks/` e `services/`.
O que fala direto com o banco é sobretudo o núcleo antigo, em `src/components/`, como o
`ARCHITECTURE.md` já descrevia ("Módulos novos isolados, núcleo antigo não migrado").

**Arquivos gigantes, por quanto mudam** (commits nos últimos 6 meses):

| Arquivo | Linhas | Commits/6m |
|---|---|---|
| `api/_lib/faturamento/bdLab.ts` | 4776 | **86** |
| `src/components/RequestManagement.tsx` | 2829 | 25 |
| `src/modules/quotations/hooks/useQuotation.ts` | 2425 | 25 |
| `src/components/UserManagement.tsx` | 1839 | 20 |
| `src/modules/analises-clinicas/components/AgendamentosPage.tsx` | 2444 | 19 |
| `src/components/Dashboard.tsx` | 2327 | 1 |

O tamanho sozinho não justifica mexer. O `Dashboard.tsx` fica fora do plano porque quase
não muda.

## 2. Fases

### Fase 1 — Ganhos rápidos ✅ (no ar em 09/Dez/2026, PR #44)

- **Telas sob demanda:** cada tela é `React.lazy`. O JS antes do login caiu de 5,79 MB
  para 563 kB (de 1,5 MB para 168 kB com gzip). Depois de um deploy, uma tela que não
  carrega recarrega a página uma vez (`src/utils/recarregarAposDeploy.ts`).
- **Um só repassador de `/api` no dev:** o `vite.devApi.ts` roda o mesmo arquivo de `api/`
  que a Vercel roda. Ele substituiu 12 plugins (1016 linhas no `vite.config.ts`).
- **Fim do deploy Docker/VPS:** não estava em uso (verificado na VPS). A decisão "dois
  runtimes" foi revogada no `ARCHITECTURE.md`.

### Fase 2 — Acesso a dados fora das telas (issues 01 e 03 a 16)

Tirar dos componentes as chamadas ao banco e levá-las para hooks ou serviços do módulo.
Assim a tela só mostra os dados, a regra fica testável e a mesma consulta deixa de ser
repetida em várias telas.

**Decidido em 09/Dez/2026: react-query no app inteiro.** Hoje ele só existe na
Qualidade, com um cliente criado em cada rota, e o `useDataCache` serve a só 4 hooks. A
issue 01 monta o cliente único e migra a primeira tela; as issues 03 a 14 migram uma área
cada; as 15 e 16 tiram o `useDataCache`. Cada issue pode ir ao ar sozinha.

### Fase 3 — Quebrar os arquivos que mais mudam (issues 17 a 25)

Em ordem de quanto mudam: `bdLab.ts`, `RequestManagement.tsx`, `useQuotation.ts` e
`AgendamentosPage.tsx`. Cada quebra começa definindo os módulos de destino (vocabulário
do `/codebase-design`, como nas rodadas de `docs/architecture/oportunidades-melhoria-*`)
e não muda comportamento. O `RequestManagement.tsx` só entra depois que a Fase 2 tirar as
consultas de dentro dele (issue 05). O `bdLab.ts` é dividido em expande-e-contrai: o arquivo atual reexporta enquanto os assuntos saem (17 a 20) e só some no fim (21).

### Fase 4 — Next.js? (issue 26, decisão)

O maior ganho do Next.js para este projeto era juntar o dev e a API num servidor só, e
isso já veio na Fase 1. Como o sistema fica atrás de login, renderizar no servidor ajuda
pouco. Usar componentes de servidor exigiria levar a sessão do Supabase para cookies
(`@supabase/ssr`), o que mexe em permissões e RLS. A decisão fica para depois das Fases
2 e 3, com o código já organizado. Se for adiante, a migração é aos poucos: primeiro o
app atual dentro de uma rota que captura todos os caminhos (`app/[[...slug]]`), só no
navegador, como no guia oficial de migração a partir do Vite.

## 3. Onde estão os componentes que falam com o banco

Chamadas a `.from()`, `rpc()` e `storage` por arquivo `.tsx` (09/Dez/2026):

| Área | Arquivos (chamadas) | Issue |
|---|---|---|
| TI (legado) | `IT/ITTaskDrawer` (19), `IT/ITKanbanBoard` (11), `IT/ITRequestManagement` (10), `IT/ITProjectManager` (8), `IT/KanbanPromoteModal` (6), `pages/IT/ITProjectMindMap` (5), `IT/ITResolucaoModal` (3) | 09, 10, 11 |
| Usuários | `UserManagement` (18) | 07, 08 |
| Solicitações | `RequestManagement` (9), `RequestChat` (5), `TemplateManagerModal` (4), `RequestPeriodConfig` (4) | 01, 03, 04, 05 |
| Avulsos | `Home` (5), `ProductList` (3), `Layout` (3), `NotificationAdminPanel` (3), `AddProduct` (2), `guias/ConfigGuiasModal` (7), `analises-clinicas/LaudosPage` (5), `RecoletasPage` (1), `CulturasPage` (1), `ApoioImportarAgendamentoModal` (1), `faturamento/FiltrosReceber` (2), `rh/EnviarHoleritesSection` (2) | 04, 06, 12, 13, 14 |
| Fica como está | `contexts/AuthContext` (3) | — é o próprio login |

## 4. Regras que valem para todas as fases

- **Cada issue vai ao ar sozinha.** Branch curta, PR pequeno e merge na `main`, sem branch
  longa de refactor.
- **Não muda comportamento.** Rotas, permissões, RLS e o que a tela mostra ficam iguais.
  Se uma issue achar um bug, ele vira outra issue.
- **Testes nos seams combinados.** Regra pura sai da tela com teste; a tela não ganha
  teste de implementação.
- **Verificação:** `npx tsc --noEmit -p tsconfig.app.json` sem erro novo (hoje há 25
  antigos), `npm run lint` nos arquivos tocados, `npm test` e abrir as telas tocadas
  logado no `npm run dev`, contra o banco de teste.
