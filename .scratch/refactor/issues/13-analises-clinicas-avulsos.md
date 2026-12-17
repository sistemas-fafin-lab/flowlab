# 13: Análises Clínicas: Laudos, Recoletas, Culturas e Importar agendamento

**What to build:** todas as telas de Análises Clínicas que ainda consultam o banco direto
(`LaudosPage`, `RecoletasPage`, `CulturasPage`, `ApoioImportarAgendamentoModal`, além das
duas chamadas avulsas encontradas em `PainelColetasPage` e `EnvioApoioPage`) passam a usar
hooks do react-query no módulo `src/modules/analises-clinicas`, compartilhando o catálogo
de exames (`ac_exames`) e mantendo o comportamento atual.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 11/12/2026; falta ir ao ar)

- [x] **Catálogo de exames (`ac_exames`) compartilhado** em `src/modules/analises-clinicas/hooks/`:
      - Hook `useExamesAtivos` (`['analises-clinicas', 'exames', 'ativos']`, colunas
        `id, nome, mnemonico, material, is_cultura`, `.eq('ativo', true).order('nome')`),
        consumido por `RecoletasPage`, `CulturasPage` (derivando `is_cultura === true` por
        função pura ou chave `['analises-clinicas', 'exames', 'culturas']`) e
        `PainelColetasPage`.
- [x] **Exames do laudo e agendamentos elegíveis (`LaudosPage`)**:
      - Hook `useExamesDoAgendamento(agendamentoId)` (`['analises-clinicas', 'agendamento-exames', agendamentoId]`,
        colunas `id, exame_nome, is_cultura, concluido`, ordem `created_at ASC, exame_nome ASC`).
      - Mutação `useAlternarExameConcluido` (`UPDATE ac_agendamento_exames SET concluido, concluido_em`)
        invalidando `['analises-clinicas', 'agendamento-exames', agendamentoId]` e acionando
        o recarregamento dos laudos (`onRefetch` / `useLaudos`, pois o trigger
        `trg_ac_exame_concluido_sync` atualiza `ac_laudos.exames_concluidos` no banco).
      - Hook `useAgendamentosParaNovoLaudo` (`['analises-clinicas', 'agendamentos-para-laudo']`)
        juntando `ac_agendamentos` (`em_coleta`/`coletado`), `ac_laudos` existentes e
        contagem de `ac_agendamento_exames`.
- [x] **Agendamentos recentes do LAB-HUB (`ApoioImportarAgendamentoModal` e `EnvioApoioPage`)**:
      - Hook `useAgendamentosLabhubRecentes` (`['analises-clinicas', 'agendamentos-labhub', 'recentes']`):
        `ac_agendamentos` com `labhub_id IS NOT NULL`, `data_hora DESC`, `limit(50)` para
        `ApoioImportarAgendamentoModal`.
      - Hook `useAgendamentosApoioResumo` (`['analises-clinicas', 'agendamentos-apoio']`):
        `ac_agendamentos` com `labhub_id IS NOT NULL`, `status IN ('recebido', 'em_coleta', 'coletado')`,
        `data_hora DESC`, `limit(200)` para `EnvioApoioPage`.
      - Manter `useDocumentosAgendamento` sem cache longo (as signed URLs do LAB-HUB vencem
        em ~15 min — ver comentário em `useDocumentosAgendamento.ts:73–76`).
- [x] **Funções puras extraídas para `src/modules/analises-clinicas/domain/` com teste:**
      - `LaudosPage`: cruzamento agendamentos × laudos existentes × contagem de exames,
        progresso percentual, filtro posto/busca e ordenação pt-BR, validação de contagem.
      - `RecoletasPage`: `diasDecorridos(iso, agora)` / `atrasada(recoleta, agora)`, cálculo
        de profundidade de tentativa encadeada (`tentativaPorId`, com proteção contra ciclo),
        normalização e filtro de exames por nome/mnemônico.
      - `CulturasPage`: `diasDecorridos`/`atrasada`, KPIs (incluindo taxa de positividade) e
        navegação de etapas (`proximaEtapa`, `etapaAnterior`).
      - `ApoioImportarAgendamentoModal`: `importavel(doc)`, pré-seleção de `pedido_medico`
        respeitando `vagas` e filtro de agendamentos por nome.
- [x] Nenhum `.tsx` em `src/modules/analises-clinicas/` importa `supabase` (`LaudosPage`,
      `RecoletasPage`, `CulturasPage`, `ApoioImportarAgendamentoModal`, `PainelColetasPage`
      e `EnvioApoioPage` limpos). Os hooks legados em `hooks/` (`useLaudos`, `useRecoletas`,
      `useCulturas`, `usePostos`, etc.) podem continuar como estão — já estão fora das telas.
- [x] Conferir no dev (banco de teste): abrir Laudos (marcar/desmarcar exame e abrir modal
      de Novo laudo), Recoletas (abrir Nova recoleta e buscar exame), Culturas (abrir Nova
      cultura), Painel de Coletas (buscar exame) e Envio ao Apoio (abrir Importar
      agendamento).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**Todos os `.tsx` em `src/modules/analises-clinicas/` que importam `supabase` (6 arquivos)**

| Arquivo | Consultas diretas | Status no plano |
|---|---|---|
| `LaudosPage.tsx` (5 chamadas) | `ac_agendamento_exames` (select no modal, update `concluido`, select contagem no novo laudo), `ac_agendamentos` (select `em_coleta`/`coletado`), `ac_laudos` (select `agendamento_id`) | Issue 13 |
| `RecoletasPage.tsx` (1 chamada) | `ac_exames` (`ativo = true`, ordem `nome`) | Issue 13 |
| `CulturasPage.tsx` (1 chamada) | `ac_exames` (`ativo = true`, `is_cultura = true`, ordem `nome`) | Issue 13 |
| `ApoioImportarAgendamentoModal.tsx` (1 chamada) | `ac_agendamentos` (`labhub_id IS NOT NULL`, `limit(50)`) | Issue 13 |
| `PainelColetasPage.tsx` (1 chamada, L851–855) | `ac_exames` (`ativo = true`, ordem `nome`, inclui `is_cultura`) | **Fora da §3** — mesma consulta de `ac_exames`, entra junto aqui |
| `EnvioApoioPage.tsx` (1 chamada, L608–614) | `ac_agendamentos` (`labhub_id IS NOT NULL`, `status IN (...)`, `limit(200)`) | **Fora da §3** — 1 query simples, fecha 100% do módulo |

Nenhum hook em `src/modules/analises-clinicas/hooks/` usa react-query hoje; todos usam
`useEffect`. O catálogo `ac_exames` tem 529 linhas no banco de teste e é lido igual em 3
telas — compartilhar a chave elimina buscas repetidas ao abrir os modais.

**Permissões (banco de teste, 10/12)**
- `ac_agendamento_exames`, `ac_agendamentos`, `ac_laudos`, `ac_exames`, `ac_recoletas`,
  `ac_culturas`, `ac_cultura_etapas`: `SELECT` exige `canViewAnalisesClinicas` ou
  `canManageColetas`; `INSERT`/`UPDATE`/`DELETE` exigem `canManageColetas` (exceto
  `ac_agendamentos`, sem escrita direta pelo navegador).
- `ac_postos`: `SELECT` liberado para qualquer `authenticated`; escrita exige
  `canManageAnalisesClinicas`.
- Bucket `ac-apoio-requisicoes` (usado indiretamente por `EnvioApoioPage` via `apoioApi.ts`):
  privado (`public = false`), `SELECT`/`INSERT`/`DELETE` exigem `canManageColetas`.
- UI e banco concordam; todas as 4 rotas da issue exigem `canManageColetas`.

**Detalhes e pontos de atenção encontrados (manter comportamento ou avaliar separado)**
- `LaudosPage.tsx:436–457` (`NovoLaudoModal`): busca `ac_agendamentos` sem limite e passa
  todos os IDs no `.in()` de `ac_laudos` e `ac_agendamento_exames` sem ler `{ error }`.
  No teste há só 7 agendamentos e 8 exames, mas em produção acima de 1000 exames o
  PostgREST corta silenciosamente a contagem; e se `ac_laudos` falhar, oferece agendamentos
  que já têm laudo.
- `LaudosPage.tsx:748–752`: os KPIs "Aguarda" e "Parcial" zeram na aba "Liberados" porque
  filtram `filtradas` em vez da lista de andamento.
- `LaudosPage.tsx:147,179`: enquanto `exames` ainda carrega (`null`), `temExames` é `false`
  e permite salvar contagens manuais sobre um laudo com exames.
- `RecoletasPage.tsx:254,572–574`: erro ao carregar `ac_exames` e erro ao mudar status
  (`setStatus`) são ignorados silenciosamente; limpar o posto numa recoleta encadeada salva
  `posto_id: null` com o `local_posto` da origem (`L293–294`).
- `CulturasPage.tsx:644–648`: o `<Stepper>` passa `onStepClick` sem checar `canManage`, e
  `avancar`/`retroceder`/`onStepClick` ignoram o erro retornado por `updateCultura`.
- `ApoioImportarAgendamentoModal.tsx:265,273–277`: a busca por nome filtra apenas em
  memória os 50 agendamentos mais recentes do LAB-HUB.

## Comments

**11/Dez/2026 — feito.**
- **Regras puras em `src/modules/analises-clinicas/domain/`** (45 novos testes):
  - `datas.ts` (`datas.test.ts`, +3 testes): `diasDecorridos(iso, agora)`.
  - `exames.ts` (`exames.test.ts`, 6 testes): `normalizarBusca`, `filtrarExamesDeCultura` e `filtrarExamesPorTermo` (com suporte a `excluirIds` e `limite`).
  - `laudos.ts` (`laudos.test.ts`, 17 testes): `cruzamentoAgendamentosParaLaudo`, `filtrarAgendamentosParaLaudo`, `progressoExames`, `postosDosLaudos`, `filtrarEOrdenarLaudos` (pt-BR), `validarContagemManualLaudo` e `validarExamesTotalOpcional`.
  - `recoletas.ts` (`recoletas.test.ts`, 5 testes): `recoletaAtrasada` e `calcularTentativasPorId` (com proteção contra ciclos e auto-referências).
  - `culturas.ts` (`culturas.test.ts`, 7 testes): `culturaAtrasada`, `calcularKpisCulturas` (incluindo taxa de positividade) e navegação de etapas (`proximaEtapa`, `etapaAnterior`).
  - `apoioImportacao.ts` (`apoioImportacao.test.ts`, 7 testes): `importavel`, `preSelecionarPedidosMedicos`, `filtrarAgendamentosPorNome` e `agendamentosApoioPendentes`.
- **Hooks react-query em `src/modules/analises-clinicas/hooks/`** (reexportados em `src/modules/analises-clinicas/index.ts`):
  - `useExamesAtivos.ts`: `useExamesAtivos` (`['analises-clinicas', 'exames', 'ativos']`), compartilhado por `RecoletasPage`, `CulturasPage` (derivando `is_cultura` via `filtrarExamesDeCultura`) e `PainelColetasPage`.
  - `useLaudoExames.ts`: `useExamesDoAgendamento(agendamentoId)` (`['analises-clinicas', 'agendamento-exames', agendamentoId]`), `useAlternarExameConcluido` (invalidando a chave e acionando `onRefetch` para sincronizar com o trigger `trg_ac_exame_concluido_sync`), `useAgendamentosParaNovoLaudo` (`['analises-clinicas', 'agendamentos-para-laudo']`) e `useInvalidarAgendamentosParaNovoLaudo`.
  - `useAgendamentosLabhub.ts`: `useAgendamentosLabhubRecentes` (`['analises-clinicas', 'agendamentos-labhub', 'recentes']`) para `ApoioImportarAgendamentoModal` e `useAgendamentosApoioResumo` (`['analises-clinicas', 'agendamentos-apoio']`) para `EnvioApoioPage`. `useDocumentosAgendamento` mantido sem cache longo.
- **Telas migradas:** `LaudosPage.tsx`, `RecoletasPage.tsx`, `CulturasPage.tsx`, `ApoioImportarAgendamentoModal.tsx`, `PainelColetasPage.tsx` e `EnvioApoioPage.tsx` — nenhum `.tsx` em `src/modules/analises-clinicas/` importa `supabase`.

**Verificação:**
- `npx tsc --noEmit`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint` nos arquivos tocados: 0 erros e 0 warnings.
- `npm test`: 317 arquivos, 3803 testes passando (45 novos nesta issue).
- `npm run build`: build limpo.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`): conferidos `/analises-clinicas/laudos` (marcação e desmarcação de `17 ALFA HIDROXIPROGESTERONA` refletindo 0→1→0 de 3 exames no modal e no card, e modal `Novo laudo`), `/analises-clinicas/recoletas` (`Nova recoleta` com busca acento-insensível `acido` no catálogo), `/analises-clinicas/culturas` (`Nova cultura` reutilizando o cache de `ac_exames` filtrado por cultura), `/analises-clinicas/coletas` e `/analises-clinicas/envio-alvaro` (`Importar do agendamento` listando e filtrando os 7 agendamentos do LAB-HUB).
