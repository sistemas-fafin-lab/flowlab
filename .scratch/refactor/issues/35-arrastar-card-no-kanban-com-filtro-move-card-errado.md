# 35: Arrastar card no Kanban com filtro move o card errado e gravações silenciosas na TI

**What to build:** arrastar um card entre colunas no Kanban de TI com qualquer filtro ativo
(busca, tipo, pessoa, projeto ou sprint) move o card certo na tela. Além disso, as gravações
no Kanban e no detalhe do chamado (`ITTaskDrawer`) passam a conferir erro e linhas afetadas
(fazendo rollback e avisando quando falhar), e a checagem de permissão de TI na tela deixa
de aceitar o nome do cargo `"Desenvolvedor"` sem `canManageIT`.

**Blocked by:** None (can start immediately)

**Status:** done (produção: migration pendente; testado logado no teste)

- [ ] Reproduzir no banco de teste: abrir `/it/kanban`, aplicar um filtro (ex.: por pessoa
      ou busca) e arrastar um card para outra coluna — conferir que o card movido na tela
      não bate com o card atualizado no banco.
- [x] Corrigir o movimento otimista em `ITKanbanBoard.handleDragEnd` para localizar o card
      pelo `draggableId` em vez de usar `source.index` da lista filtrada sobre a lista
      completa (`prev`).
- [x] Fazer todas as gravações de `it_requests` em `ITKanbanBoard`, `ITTaskDrawer`,
      `ITRequestManagement` e `KanbanPromoteModal` lerem `{ error }` e conferirem
      `.select('id')` (como `handleAtribuir` e `evaService.atualizarCard` já fazem),
      desfazendo o otimista e avisando o usuário quando o banco recusar.
- [x] Alinhar a checagem de permissão na UI com a RLS (`canManageIT` via `hasPermission`,
      sem `roleName === 'Desenvolvedor'`, seguindo o guia em `docs/CLAUDE.md`) e impedir
      edição de título/descrição em `ITTaskDrawer` para quem não tem `canManageIT`.
- [x] Decidir com o usuário se escolher a coluna `"Concluído"` pelo dropdown do
      `ITTaskDrawer` ou do `KanbanPromoteModal` também deve exigir `ITResolucaoModal`
      quando o chamado é externo (`is_internal = false`), como já acontece ao arrastar.

## Achado (10/Dez/2026)

Na pesquisa da issue 11, pela leitura do código e das políticas do banco de teste:
- **Drag-and-drop com filtro (`ITKanbanBoard.tsx:959–993`):** `DraggableCard` recebe o
  `index` dentro da lista filtrada (`columnItems[col]`), mas `handleDragEnd` agrupa `prev`
  (lista completa, sem filtros) e faz `sourceList.splice(source.index, 1)`. Com filtro
  ativo, o otimista move o card errado na tela enquanto o `UPDATE` no banco atualiza
  `.eq('id', draggableId)`.
- **Erros silenciosos:** `ITKanbanBoard.tsx:810,855,1045` e
  `ITTaskDrawer.tsx:496,542,753,770,784,791` nem sequer leem `{ error }` do Supabase (e o
  `try/catch` em tags não captura erro do PostgREST). Se o banco recusar, a UI exibe
  sucesso e até dispara notificação/e-mail.
- **Divergência de permissão UI × RLS:** `ITTaskDrawer.tsx:373` e
  `ITRequestManagement.tsx:368–370` liberam controles para `roleName === 'Desenvolvedor'`,
  mas `it_requests_update_it_team` exige exclusivamente `current_user_has_permission('canManageIT')`
  (mesma classe da issue 32). E `EditableField` de título e descrição (`ITTaskDrawer.tsx:895,908`)
  não checa `isITManager`.

## Comments

**16/Dez/2026 — pesquisa depois da refatoração da TI (issue 11).**

- **Arrastar com filtro: continua.** A lógica saiu da tela para
  `reordenarCardsKanban` (`src/modules/ti/domain/kanban.ts:172`), usada pelo otimista de
  `useMoverCardKanbanTI` e por `useReordenarColunaKanbanTI` (`hooks/useChamadosTI.ts`). Ela
  monta as colunas com **todos** os cards e faz `splice(indiceOrigem)` com o índice da lista
  **filtrada** (`ITKanbanBoard.tsx:692`). Também na visão por projeto, onde o índice é dentro
  do grupo do projeto. O banco grava o card certo (`.eq('id', draggableId)`); o erro é só na
  tela, até o refetch depois do sucesso. Na reordenação dentro da coluna, que não grava, o
  card errado fica fora do lugar até recarregar.
  Correção: localizar o card por `draggableId` e calcular a posição de destino na coluna
  completa (antes/depois do card vizinho visível). Função pura, com teste (o
  `kanban.test.ts` já testa `reordenarCardsKanban` sem filtro).
- **Gravações que ignoravam `{ error }`: resolvido na issue 11.** Toda gravação da tela agora
  passa por serviços (`services/chamados.ts`) que lançam o erro, e as telas mostram a
  mensagem. **Falta** a conferência de linhas: só `atribuirChamadoTI` usa `.select('id')`;
  `moverCardKanbanTI`, `atualizarChamadoTI` e `ocultarCardKanbanTI` aceitam "zero linhas" como
  sucesso quando a RLS recusa.
- **Quem chega a ser recusado:** o Kanban exige `canManageIT` (a mesma da RLS). O
  `ITTaskDrawer` também abre pela EVA (`EvaHomePage.tsx`), que aceita `canApproveAgenteTI` e
  `canConfigureAgenteTI` sem `canManageIT`; ali título e descrição (`ITTaskDrawer.tsx:785` e
  `:798`) são editáveis sem checar permissão. Hoje ninguém está nesse caso (todos os cargos da
  EVA têm `canManageIT`), então é latente.
- **Atalho por nome de cargo:** `ITTaskDrawer.tsx:362` e `ITRequestManagement.tsx:333` ainda
  aceitam `roleName === 'Desenvolvedor'`. Em produção esse cargo tem `canManageIT` e 0
  usuários ativos: tirar não muda nada para ninguém.
- **Decisão pendente:** mover para "Concluído" pelo menu do drawer ou pelo
  `KanbanPromoteModal` deve exigir o modal de resolução em chamado externo, como o arrastar?

**16/Dez/2026 — decisão do usuário:** sim, mover um chamado externo para "Concluído" pelo menu
do drawer ou pelo `KanbanPromoteModal` também exige o modal de resolução, como o arrastar.

**16/Dez/2026 — verificação detalhada.**
- **Visão por projeto:** os cards são desenhados agrupados por projeto, mas o `index` de cada
  um é `items.indexOf(item)` (`ITKanbanBoard.tsx:1158`), a posição na coluna filtrada sem
  agrupamento. Os índices ficam fora da ordem em que os cards aparecem, o que a biblioteca de
  arrastar não espera. A correção pelo `draggableId` resolve o otimista; os índices da visão
  por projeto precisam seguir a ordem de desenho.
- **"Concluído" sem resolução:** o banco já barra concluir chamado externo sem texto
  (`trg_it_requests_exigir_resolucao`, quando `status` vira `resolved`). O arrastar grava
  `status: 'resolved'` junto (`camposMovimentoKanban`) e por isso abre o modal antes. Já o
  dropdown de coluna do drawer (`ITTaskDrawer.tsx:1201`, `saveField('kanban_status')`) e o
  `KanbanPromoteModal` (`:138`, `:160`) gravam só `kanban_status`: o card vai para "Concluído"
  com o chamado aberto, sem resolução e sem aviso ao solicitante.
- **Produção (só leitura), cards visíveis em "Concluído":** chamados externos, 39, todos
  `resolved` (o caso ainda não aconteceu). Tarefas internas: 77 `resolved`, mas **41 com status
  `pending` ou `in_progress`** e 1 `cancelled`, vindas desse caminho.
- Proposta (decisão do usuário): nos dois caminhos, "Concluído" usa a mesma regra do arrastar
  (`camposMovimentoKanban`), e chamado externo abre o modal de resolução. Decidir se as 41
  tarefas internas são acertadas para `resolved`.

**16/Dez/2026 — decisão do usuário:** sim, acertar as 41 tarefas internas paradas em
"Concluído" (status `pending`/`in_progress`) para `resolved`, junto com a correção. Conferir a
contagem de novo na hora de aplicar.

**17/Dez/2026 — implementado.**
- **Arrastar:** `reordenarCardsKanban` acha o card pelo `draggableId` e o põe antes do card visível
  que ficou abaixo (ou depois do de cima), sem mexer nos escondidos por filtro. A visão por projeto
  usa índices na ordem de desenho (`cardsNaOrdemDaTela`). Testes em `kanban.test.ts`.
- **Linhas afetadas:** `moverCardKanbanTI`, `ocultarCardKanbanTI`, `atualizarChamadoTI` e
  `registrarEmailStatusChamadoTI` passam por `gravarChamadoTI`, que confere `.select('id')` (como
  `atribuirChamadoTI`). As telas mostram a mensagem do banco (`mensagemDoErro`, movido de
  `pagamentos/domain` para `src/utils`). No drawer, gravação recusada desfaz o otimista e mostra um
  aviso no topo; antes não havia aviso nenhum, e a notificação de status saía mesmo assim.
- **Permissão:** sem `roleName === 'Desenvolvedor'` no drawer e na tela de Solicitações; título e
  descrição no drawer só editáveis com `canManageIT`.
- **"Concluído":** o menu de coluna do drawer e o `KanbanPromoteModal` gravam
  `camposMovimentoKanban` (com `status: 'resolved'`); chamado externo aberto passa antes pelo
  `ITResolucaoModal` (`concluirCard`). No `KanbanPromoteModal`, a resolução vem primeiro e projeto,
  sprint e `kanban_hidden` são gravados depois; se essa segunda gravação falhar, o chamado fica
  resolvido em "Concluído" e o modal mostra o erro.
- **Tarefas internas:** `20261217130000_it_tarefas_internas_concluidas_resolvidas.sql` aplicada e
  registrada no banco de teste (38 tarefas). Mantém `updated_at` (ordem do quadro) e usa ele como
  `resolved_at`. **Produção: falta aplicar**, recontando antes (SELECT no cabeçalho do arquivo).
- **Não verificado no navegador:** o arrastar com filtro foi coberto pela função pura; a tela não
  foi aberta.

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Usuários `teste.calendario.*` com cargos trocados só durante o teste (Administrador, Solicitante e RH) e devolvidos no fim; os dados criados foram apagados.
- Filtro "Suporte" no Kanban: arrastei o 2º card visível de "A Fazer" (IT-084; sem filtro o 2º seria o IT-095) para "Revisão". No banco só o IT-084 mudou de coluna. Ele voltou à coluna e à data de antes.
- Drawer, coluna "Concluído" num chamado externo: abre "Resolver chamado"; cancelando, o card fica em Backlog. Não confirmei, porque a resolução manda e-mail ao solicitante.
- Tarefa interna nova levada a "Concluído" pelo drawer: sem modal, `status = resolved` com `resolved_at`.
- "Kanban" → "Adicionar como Card" na tela de Solicitações com "Concluído": abre a resolução antes; cancelando, nada muda.
