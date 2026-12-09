# 09: TI: projetos e sprints

**What to build:** o gerenciador de projetos de TI, o Mind Map (com as visões do projeto)
e o painel de projetos passam a buscar e gravar projetos, sprints e visões por hooks.
Todas as telas que listam projetos e sprints (Kanban, detalhe do chamado, promoção de
chamado a card) leem das mesmas chaves: criar uma sprint no gerenciador já aparece no
detalhe do chamado e na promoção, sem recarregar.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Módulo novo `src/modules/ti`** com os hooks de projetos e sprints. A EVA só lê essas
      tabelas, com outro recorte e paginação, para o Início (`evaService.carregarDadosInicio`):
      não há gravação dela para reaproveitar. Os tipos `ProjetoTI`/`SprintTI` da EVA são um
      subconjunto; o módulo de TI usa os tipos completos de hoje (`ITProject`, `ITSprint`) e a
      EVA continua como está.
- [ ] **Projetos** (`['ti', 'projetos']`): listar todos os campos, criar (com `created_by`),
      editar e excluir. **Sprints** (`['ti', 'sprints']`): listar, criar, editar e excluir.
      Cada tela ordena o que mostra (hoje o Kanban e o gerenciador ordenam por criação, o
      detalhe do chamado, o Mind Map e a promoção por nome); a ordenação vira função pura.
- [ ] Gravar projeto ou sprint invalida `['ti', 'projetos']` e `['ti', 'sprints']`, e também
      os cards do Kanban, que mostram nome e cor do projeto (o `onDataChanged` de hoje chama
      `fetchProjects`, `fetchSprints` e `fetchRequests`). Enquanto os cards não estiverem no
      react-query (issue 11), o gerenciador mantém o `onDataChanged` só para os cards.
- [ ] Leitores que passam a usar as chaves: `ITProjectManager`, `ITKanbanBoard`
      (`fetchProjects`/`fetchSprints`), `ITTaskDrawer` (`fetchProjects`/`fetchSprints`),
      `KanbanPromoteModal` (projetos; sprints do projeto escolhido, filtradas do cache ou por
      `['ti', 'sprints', projetoId]`) e o Mind Map (projetos). A criação de projeto dentro da
      promoção usa a mesma mutação.
- [ ] **Visão do projeto** (`it_project_visions`) por hook (`['ti', 'visao', projetoId]`) e
      mutação de salvar (insert ou update), que invalida a chave. A montagem do registro a
      partir do formulário (uma linha por item, aparar espaços, licenças como número) vira
      função pura com teste.
- [ ] **Painel de projetos** (`useITProjectDashboard`, RPC `get_it_project_dashboard_metrics`)
      no `useQuery` (`['ti', 'painel', projetoId]`). A assinatura do Realtime continua e passa
      a invalidar a chave em vez de buscar direto.
- [ ] Nenhuma dessas telas chama o banco direto para projetos, sprints e visões.
- [ ] Conferir: criar projeto e sprint no gerenciador e vê-los no detalhe de um chamado e na
      promoção; abrir o Mind Map, salvar uma visão e ver o mapa atualizado; abrir o painel do
      projeto.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Quem lê e grava projetos e sprints hoje**

| Arquivo | Projetos | Sprints | Visões |
|---|---|---|---|
| `ITProjectManager` | lê `*` por criação; cria, edita, exclui | lê `*`; cria, edita, exclui | |
| `ITKanbanBoard` | lê `*` por criação | lê `*` por criação | |
| `ITTaskDrawer` | lê `*` por nome | lê `*` por criação | |
| `KanbanPromoteModal` | lê `*` por nome; cria | lê as do projeto por criação | |
| `pages/IT/ITProjectMindMap` | lê `id, name, color, description` por nome | | lê e grava |
| `useITProjectDashboard` | RPC de métricas + Realtime | | |
| EVA (`evaService`) | lê `id, name, color` paginado | lê ativas e planejadas | |

Quatro telas fazem a mesma leitura completa de projetos e de sprints, cada uma com seu
estado. Com uma chave só, a lista é baixada uma vez por sessão e atualizada quando alguém
grava.

**Permissões (banco de teste, 09/12)**
- Leitura das três tabelas para qualquer logado.
- `it_projects`: criar exige só `created_by` igual a quem cria (**qualquer logado cria
  projeto** pela API); editar e excluir exigem `canManageIT`.
- `it_sprints` e `it_project_visions`: criar, editar e excluir exigem `canManageIT`.
- O Mind Map confere `canManageIT` com `.includes` em vez do `hasPermission` que a
  documentação pede; hoje dá no mesmo, trocar é opcional.

**Realtime.** O painel assina `it_requests` e `it_sprints` filtrados pelo projeto, mas
`it_sprints` não está na publicação do Realtime (nem no teste nem, pelo guia do banco de
teste, na produção). Só as mudanças de chamados atualizam o painel sozinhas; uma sprint
nova só aparece ao reabrir. O refactor mantém; incluir a tabela na publicação muda
comportamento e fica fora.

## Comments
