# 11: TI: chamados

**What to build:** o Kanban (`ITKanbanBoard`), a lista de chamados do solicitante
(`ITRequestManagement`), o detalhe do chamado (`ITTaskDrawer`), a resolução
(`ITResolucaoModal`), a promoção a projeto/card (`KanbanPromoteModal`) e os modelos de
resposta (`useModelosResposta`) deixam de consultar o banco direto e passam a usar hooks
do módulo `src/modules/ti` (nascido na issue 09). Arrastar um card entre colunas continua
atualizando o status na hora; a conversa do solicitante passa a usar a mesma chave de
comentários da issue 10; a Home da EVA continua recebendo `onUpdate` do `ITTaskDrawer`.

**Blocked by:** 01, 09, 10

**Status:** done (na branch `refactor/plano-arquitetura`, 11/12/2026; falta ir ao ar)

- [x] **Leitura dos chamados** no módulo `src/modules/ti`:
      - Kanban (`['ti', 'chamados', 'kanban']`): `it_requests` com `kanban_hidden = false`
        e joins (`requester`, `project`, `sprint`), `updated_at DESC` (manter o fallback de
        coluna ausente `42703` se ainda fizer sentido, ou documentar).
      - Lista do solicitante (`['ti', 'chamados', 'lista', escopo]`, onde `escopo` é
        `'todos'` para gestor de TI ou `userId` para solicitante): `it_requests` com
        `is_internal = false`, `created_at DESC`.
      - Equipe de TI e mapa de nomes (`['ti', 'equipe']` e `['ti', 'nomes-usuarios']` ou
        consulta única de `user_profiles` derivada por função pura) — preservando que
        `ITRequestManagement` filtra `!disabled_at && !deleted_at` para a equipe atribuível
        enquanto Kanban e Drawer hoje não filtram (ou padronizar explicitamente no PR).
- [x] **Mutações de chamados** no módulo `src/modules/ti` (todas invalidando
      `['ti', 'chamados']`, e as que alteram `project_id`/`sprint_id`/`status` invalidando
      também `['ti', 'painel']` da issue 09):
      - Abrir chamado (`ITRequestManagement`): sobe anexos em `it-attachments` e insere em
        `it_requests` (`kanban_hidden: true`).
      - Criar tarefa interna inline no Kanban (`is_internal: true`, herdando `sprint_id` e
        `project_id` no modo `by_sprint`).
      - Mover coluna / mudar status no Kanban (arrastar ou menu de contexto) com atualização
        otimista no cache `['ti', 'chamados', 'kanban']` e rollback em erro; enviar aviso /
        e-mail `it_ticket_resolved` (cooldown de 5 min) e atualizar `last_status_email_at`.
      - Ocultar do Kanban (`kanban_hidden: true`) com atualização otimista e rollback em erro.
      - Salvar campo, tags e responsáveis no `ITTaskDrawer` (mantendo o callback `onUpdate`
        para a Home da EVA, que edita o card no seu próprio estado local).
      - Mudar status e atribuir responsáveis na lista (`ITRequestManagement`), preservando a
        fila sequencial por chamado (`filaAtribuicao`) e a checagem `.select('id')` em
        `handleAtribuir`.
      - Promover / editar card / remover do Kanban (`KanbanPromoteModal`).
      - Resolver chamado (`ITResolucaoModal`): sobe anexos (`enviarAnexosIT`, desfaz com
        `descartarAnexosIT` em erro), chama `rpc('it_resolver_chamado')`, atualiza
        `last_status_email_at` se enviar e-mail e invalida `['ti', 'chamados']` **e**
        `['ti', 'chamado', chamadoId, 'comentarios']` (chave da issue 10).
- [x] **Conversa do solicitante (`ITRequestManagement`)** passa a usar os hooks e a chave
      de comentários da issue 10 (`['ti', 'chamado', chamadoId, 'comentarios']`), mantendo
      que enviar comentário pela lista do solicitante não dispara e-mail `it_ticket_update`.
- [x] **Checagem de CPF em Novo Colaborador (`ITRequestManagement`)**: `rpc('cpf_ja_cadastrado')`
      em hook (`['ti', 'cpf-cadastrado', digits]`, `enabled: isNovoColaborador && digits.length === 11`).
- [x] **Modelos de resposta (`useModelosResposta`)**: migrar de `useEffect` para hooks do
      react-query (`['ti', 'modelos-resposta']`) em `src/modules/ti`, com mutações de criar,
      editar e excluir invalidando a chave.
- [x] **Remover o `onDataChanged` temporário da issue 09** no `ITProjectManager`: gravar
      projeto ou sprint passa a invalidar `['ti', 'chamados']` diretamente pelo react-query.
- [x] **Funções puras extraídas para `src/modules/ti/domain/` com teste:**
      - `calcES` e soma de ES por coluna (hoje exportada de `ITKanbanBoard.tsx` e importada
        pelo `ITTaskDrawer.tsx`).
      - Hidratação de `ITRequest` a partir das linhas com joins + mapa de nomes.
      - Filtros e agrupamento por projeto/colunas do Kanban e filtros da lista de chamados.
      - Regra do cooldown de 5 min e montagem do aviso/e-mail de status (hoje duplicada em
        `ITKanbanBoard`, `ITTaskDrawer`, `ITResolucaoModal` e `useEvaHome`).
      - Normalização/dedupe de tags e validação de anexos da abertura do chamado.
- [x] Nenhuma das telas legadas de TI (`ITKanbanBoard`, `ITRequestManagement`,
      `ITTaskDrawer`, `KanbanPromoteModal`, `ITResolucaoModal`) importa `supabase`.
- [x] Conferir no dev (banco de teste): abrir chamado com anexo, comentar pela lista e ver
      o comentário no detalhe do Kanban sem recarregar, atribuir responsável, promover a
      card, arrastar no Kanban, editar campos/tags no detalhe, resolver chamado com anexo,
      usar modelos de resposta e abrir um card pela Home da EVA (`/it/inicio`).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**O que sobra de `supabase` na TI depois das issues 09 e 10**

| Arquivo | Chamadas da issue 11 | Observação |
|---|---|---|
| `ITKanbanBoard.tsx` | `it_requests` (select, insert inline, updates de coluna/status/`kanban_hidden`/`last_status_email_at`), `user_profiles` (select) | `it_projects`/`it_sprints` saem na 09 |
| `ITTaskDrawer.tsx` | `it_requests` (updates de campos, tags, responsáveis, `last_status_email_at`), `user_profiles` (equipe TI + e-mail do solicitante) | `it_projects`/`it_sprints` na 09; comentários e anexos na 10 |
| `ITRequestManagement.tsx` | `it_requests` (select, insert, updates status/atribuição), `user_profiles` (select), `it_task_comments` (select, insert), `storage('it-attachments')` (upload na abertura), `rpc('cpf_ja_cadastrado')` | Conversa deve usar a chave da issue 10 |
| `KanbanPromoteModal.tsx` | `it_requests` (3 updates: promover com projeto novo, editar card, remover do Kanban) | `it_projects`/`it_sprints` na 09 |
| `ITResolucaoModal.tsx` | `rpc('it_resolver_chamado')`, `user_profiles` (e-mail do solicitante), `it_requests` (`last_status_email_at`) | Usa `enviarAnexosIT`/`descartarAnexosIT` (`src/lib/itStorage.ts`) |
| `hooks/useModelosResposta.ts` | `it_modelos_resposta` (select, insert, update, delete) | Usado por `ModelosResposta.tsx` em `ITRequestManagement` e `ITResolucaoModal` |

**Consumidores externos que exigem cuidado**
- **Home da EVA (`src/modules/eva/components/EvaHomePage.tsx`)** monta `<ITTaskDrawer>`
  passando `onUpdate={home.atualizarCardAberto}` e recarrega `evaService.carregarDadosInicio`
  ao fechar. O `ITTaskDrawer` precisa continuar chamando `onUpdate` durante a edição.
- `useEvaHome.ts` e `evaService.ts` importam `type { ITRequest }` de `ITKanbanBoard.tsx`
  (manter o re-export do tipo ou mover o tipo para `src/modules/ti` mantendo re-export).
- `ITRequestManagement` e `ITKanbanBoard` chamam `useNotificationCenter(userId)` passando
  `userId` mesmo usando só `sendNotification` (abre assinatura Realtime extra; tratado na
  issue 16).

**Permissões e Realtime (banco de teste, 10/12)**
- `it_requests` (127 linhas no teste): `INSERT` exige `auth.uid() = requested_by`; `UPDATE` e
  `DELETE` exigem `canManageIT`. `SELECT` permite qualquer logado ler tudo **exceto**
  `request_type = 'novo_colaborador'` (restrito a `requested_by`, `canManageIT`,
  `department = 'TI'` ou cargo `'Desenvolvedor'`). A restrição "só vejo meus chamados" para
  não-gestores na tela `ITRequestManagement` é feita só no navegador.
- `it_task_comments`: `SELECT` está `USING (true)` para qualquer logado — **inclusive**
  comentários e resolução de chamados `novo_colaborador`, furando a proteção de
  `it_requests_select`. Aberto como **issue 34** (`needs-triage`).
- `it_modelos_resposta`: `SELECT/INSERT/UPDATE/DELETE` exigem `canManageIT` (UI e banco
  concordam).
- RPCs: `cpf_ja_cadastrado` (`SECURITY DEFINER`, só `authenticated`); `it_resolver_chamado`
  (`SECURITY INVOKER`, tem grant `anon` mas a RLS interna barra `anon`).
- Publicação `supabase_realtime`: contém `it_requests` e `it_task_comments`, mas nenhuma
  tela da issue 11 assina Realtime (só `useITProjectDashboard` da issue 09). Manter.

**Bugs encontrados (fora do refactor — manter comportamento aqui)**
- **Drag-and-drop com filtro ativo move o card errado no estado otimista**
  (`ITKanbanBoard.tsx:959–993`), porque usa `source.index` da lista filtrada para fazer
  `splice` na lista completa (`prev`). Além disso, vários `UPDATE`s no Kanban e no
  `ITTaskDrawer` não leem `{ error }` nem conferem linhas afetadas, e `ITTaskDrawer` /
  `ITRequestManagement` checam `roleName === 'Desenvolvedor' || canManageIT` enquanto a
  RLS exige só `canManageIT`. Aberto como **issue 35** (`needs-triage`).
- Pequenas inconsistências existentes (manter para não mudar comportamento): escolher coluna
  `"Concluído"` no dropdown do `ITTaskDrawer` ou `KanbanPromoteModal` não abre
  `ITResolucaoModal`; reabrir no `ITTaskDrawer` não limpa `resolution` no estado local;
  campos numéricos disparam `UPDATE` a cada tecla; anexos da abertura em
  `ITRequestManagement` não fazem rollback no bucket se o `INSERT` falhar; `ITKanbanBoard`
  tem 8 `console.log` de debug; `ITRequestManagement` e `ITKanbanBoard` não paginam acima
  de 1000 linhas (hoje há 127 no teste).

## Comments

**11/Dez/2026 — feito.**
- **Extensão de `src/modules/ti/`:**
  - `types.ts`: tipos `ITRequest`, `KanbanColumn`, `ITRequestType`, `ITRequestPriority`, `ITRequestStatus`, `AnexoAberturaChamado`, `UsuarioPerfilTI`, `ContatoSolicitanteTI` e `ModeloParaSalvar` (`ITKanbanBoard.tsx` mantém re-export de tipos `ITRequest`/`KanbanColumn` para a EVA).
  - `domain/kanban.ts` (`kanban.test.ts`, 9 testes): `calcES`, `somarESColuna`, `filtrarEDistribuirKanban`, `agruparColunasPorProjeto`, `reordenarCardsKanban`, `camposMovimentoKanban` e `aplicarMovimentoCardKanban`.
  - `domain/chamados.ts` (`chamados.test.ts`, 5 testes): `derivarUsuariosTI` (separando `equipeTIAtiva` sem desativados/excluídos e `equipeTITodos`), `hidratarChamadoTI`, `aplicarNomesResponsaveis`, `filtrarChamadosLista`, `adicionarTagChamado` e `removerTagChamado`.
  - `domain/anexos.ts` (`anexos.test.ts`, +1 teste): `validarAnexosAbertura`.
  - `domain/notificacaoStatus.ts` (`notificacaoStatus.test.ts`, 6 testes): `COOLDOWN_EMAIL_STATUS_MS`, `podeEnviarEmailStatus` e `montarAvisoStatusChamado` (reutilizado em `ITKanbanBoard`, `ITTaskDrawer`, `ITResolucaoModal`, `ITRequestManagement` e `useEvaHome`).
  - `services/chamados.ts`, `services/usuarios.ts`, `services/modelosResposta.ts`: todas as consultas e gravações de `it_requests`, `user_profiles`, `it_modelos_resposta`, bucket `it-attachments` e RPCs `cpf_ja_cadastrado` e `it_resolver_chamado`.
  - `hooks/chaves.ts`, `hooks/useChamadosTI.ts`, `hooks/useUsuariosTI.ts`, `hooks/useModelosRespostaTI.ts`: chaves `['ti', 'chamados', 'kanban']`, `['ti', 'chamados', 'lista', escopo]`, `['ti', 'usuarios']`, `['ti', 'cpf-cadastrado', digits]` e `['ti', 'modelos-resposta']`; `invalidarProjetosESprintsTI` passa a invalidar também `['ti', 'chamados']`; mutações otimistas de arrastar/mover e ocultar no Kanban com rollback; `useAtribuirChamadoListaTI` encapsulando a fila sequencial por chamado (`filaAtribuicao`) e adiando a invalidação até a fila do chamado esvaziar; `useResolverChamadoTI` invalidando `['ti', 'chamados']`, `['ti', 'painel']` e `['ti', 'chamado', chamadoId, 'comentarios']`.
- **Telas migradas:** `ITKanbanBoard.tsx`, `ITRequestManagement.tsx`, `ITTaskDrawer.tsx`, `KanbanPromoteModal.tsx`, `ITResolucaoModal.tsx`, `ITProjectManager.tsx` (removido `onDataChanged`), `ModelosResposta.tsx` (removido `src/hooks/useModelosResposta.ts`) e `useEvaHome.ts`. Nenhuma tela legada de TI importa `supabase` nem manipula `queryClient` diretamente.

**Verificação:**
- `npx tsc --noEmit`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint` nos arquivos tocados: 0 erros e 0 warnings.
- `npm test`: 311 arquivos, 3749 testes passando (21 novos nesta issue).
- `npm run build`: build limpo.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`):
  - `/requests/it`: aberto chamado `IT-228` com anexo (`teste-issue-11.png`); atribuição sequencial rápida (`Gabriel Queiroz` + `João Dos Santos Madeiro`, mudando status para `Em Andamento`); promoção a card no Backlog; criação, uso e exclusão de modelo de resposta (`Teste issue 11`) e envio de comentário pela lista.
  - `/it/kanban` (navegação SPA sem recarregar): `IT-228` apareceu no Backlog com o comentário imediatamente em `Atividade (1)`; adicionada tag `teste11` e `Qtd. Funções = 2` (`ES 3`); arrastado por teclado de `Backlog` para `Em Progresso` (ES atualizado na coluna); resolvido via `ITResolucaoModal` com anexo (`teste-issue-11.png`) movendo para `Concluído`; ocultado do Kanban ao final.
  - `/it/inicio` (Home da EVA): card `IT-055` aberto normalmente no `<ITTaskDrawer>`.
