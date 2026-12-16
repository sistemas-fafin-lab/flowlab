# 35: Arrastar card no Kanban com filtro move o card errado e gravações silenciosas na TI

**What to build:** arrastar um card entre colunas no Kanban de TI com qualquer filtro ativo
(busca, tipo, pessoa, projeto ou sprint) move o card certo na tela. Além disso, as gravações
no Kanban e no detalhe do chamado (`ITTaskDrawer`) passam a conferir erro e linhas afetadas
(fazendo rollback e avisando quando falhar), e a checagem de permissão de TI na tela deixa
de aceitar o nome do cargo `"Desenvolvedor"` sem `canManageIT`.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [ ] Reproduzir no banco de teste: abrir `/it/kanban`, aplicar um filtro (ex.: por pessoa
      ou busca) e arrastar um card para outra coluna — conferir que o card movido na tela
      não bate com o card atualizado no banco.
- [ ] Corrigir o movimento otimista em `ITKanbanBoard.handleDragEnd` para localizar o card
      pelo `draggableId` em vez de usar `source.index` da lista filtrada sobre a lista
      completa (`prev`).
- [ ] Fazer todas as gravações de `it_requests` em `ITKanbanBoard`, `ITTaskDrawer`,
      `ITRequestManagement` e `KanbanPromoteModal` lerem `{ error }` e conferirem
      `.select('id')` (como `handleAtribuir` e `evaService.atualizarCard` já fazem),
      desfazendo o otimista e avisando o usuário quando o banco recusar.
- [ ] Alinhar a checagem de permissão na UI com a RLS (`canManageIT` via `hasPermission`,
      sem `roleName === 'Desenvolvedor'`, seguindo o guia em `docs/CLAUDE.md`) e impedir
      edição de título/descrição em `ITTaskDrawer` para quem não tem `canManageIT`.
- [ ] Decidir com o usuário se escolher a coluna `"Concluído"` pelo dropdown do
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
