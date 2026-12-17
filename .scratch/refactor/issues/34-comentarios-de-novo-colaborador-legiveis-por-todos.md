# 34: Comentários e anexos de chamados de Novo Colaborador legíveis por qualquer usuário

**What to build:** comentários (inclusive o comentário de resolução) e registros de anexos
de chamados de TI passam a respeitar a mesma restrição de leitura do chamado (`it_requests`).
Quem não pode ver um chamado de `novo_colaborador` também não consegue ler seus comentários
nem a lista de anexos pela API.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — testado logado no teste; falta só produção (`20261216170000` e depois `20261217140000`).

- [ ] Conferir na **produção**, só leitura, as políticas `SELECT` de `it_requests`,
      `it_task_comments` e `it_task_attachments`.
- [ ] Decidir com o usuário o escopo do `SELECT` em `it_requests`:
      - Se apenas fechar o vazamento de `novo_colaborador` em `it_task_comments` e
        `it_task_attachments` (verificando `EXISTS (SELECT 1 FROM it_requests r WHERE r.id = task_id)`
        para herdar a RLS do chamado); ou
      - Se também restringir no banco a leitura de outros chamados (hoje `it_requests_select`
        libera todos os chamados que não são `novo_colaborador`, inclusive tarefas internas
        `is_internal = true`, para qualquer logado — o filtro `requested_by = userId` só
        existe na tela).
- [ ] Checar impacto na EVA (`evaService`), no Kanban e na tela do solicitante antes de
      restringir `it_requests_select`.
- [ ] Ensaiar no banco de teste com `ROLLBACK` antes de aplicar.

## Achado (10/Dez/2026)

Na pesquisa da issue 11, conferido no banco de teste:
- `it_requests_select` protege explicitamente chamados `request_type = 'novo_colaborador'`
  (só quem abriu, quem tem `canManageIT`, quem tem `department = 'TI'` ou cargo
  `'Desenvolvedor'`), justamente porque esses chamados tratam de dados de admissão, acessos
  e senhas iniciais.
- Porém `it_task_comments_select` e `it_task_attachments_select` estão com `USING (true)`
  para qualquer usuário `authenticated`. Pela API do Supabase, qualquer logado consegue
  listar todos os comentários — incluindo o comentário `kind = 'resolution'` gravado pela
  RPC `it_resolver_chamado` — e todas as URLs públicas de anexos de chamados
  `novo_colaborador`.
- Além disso, `it_requests_select` libera a leitura de todos os outros chamados (e das
  tarefas internas do Kanban, `is_internal = true`) para qualquer logado pela API.

## Comments

**16/Dez/2026 — pesquisa na produção (só leitura, `supabase db query --linked`) e no código.**

Regras de acesso em produção iguais às do teste:
- `it_task_comments_select` e `it_task_attachments_select`: `USING (true)` para `authenticated`.
- `it_requests_select`: libera tudo que não é `novo_colaborador`; `novo_colaborador` para quem
  abriu, `canManageIT`, `department = 'TI'` ou cargo `Desenvolvedor`.

Tamanho da exposição:
- 16 chamados `novo_colaborador`, com 19 comentários (8 de resolução). **10 comentários citam
  "senha"**, e qualquer pessoa logada lê pela API. Nenhum anexo nesses chamados.
- As 16 descrições de `novo_colaborador` têm "senha", "password" ou "cpf" (essas já são
  protegidas pelo `it_requests_select`).
- Chamados no total: 268 suporte, 173 tarefas internas (`is_internal`), 35 desenvolvimento
  externo, 14 consultoria. Todos legíveis por qualquer logado pela API, exceto os de admissão.

Quem precisa ler todos os chamados:
- Tela: Kanban, painel, projetos e lista de gestão (`/it/*`, exigem `canManageIT`) e a EVA
  (`/it/eva`, abre também com `canApproveAgenteTI`/`canConfigureAgenteTI`), que lê o quadro em
  `evaService.ts:81`. A tela do solicitante já filtra por `requested_by`
  (`listarChamadosListaTI`).
- Hoje todo cargo com alguma chave da EVA também tem `canManageIT` (Administrador, Diretor,
  Desenvolvedor Master 1 e II) e `ti_agente_papeis` está vazia. Restringir ao
  `requested_by = auth.uid() OR canManageIT` não tira nada de ninguém hoje, mas um cargo futuro
  só com chave da EVA ficaria com a EVA vazia: incluir as chaves da EVA na regra, ou tirar da
  rota da EVA quem não tem `canManageIT`.
- Servidor (EVA do WhatsApp, Lab Brain) usa `getSupabaseAdminClient` (service role) e as RPCs
  da EVA são SECURITY DEFINER: não dependem destas regras.
- Comentários e anexos são lidos só por `src/modules/ti/services/comentarios.ts` e
  `anexos.ts` (drawer da TI e chat do solicitante, ambos de chamados que a pessoa já vê).
  Herdar a regra do chamado (`EXISTS (SELECT 1 FROM it_requests r WHERE r.id = task_id)`)
  não muda nada para eles.

Atenção na regra de `novo_colaborador`: o atalho `department = 'TI'` libera hoje **2 usuários
ativos com cargo Solicitante**, sem `canManageIT`. O cargo `Desenvolvedor` (o único citado pelo
nome) tem 0 ativos. Desde `20261015180000` as permissões vêm só das chaves do cargo; os dois
atalhos podem sair.

Proposta (a decidir com o usuário):
1. Comentários e anexos herdam a leitura do chamado (fecha o vazamento das senhas).
2. `novo_colaborador` só para quem abriu e `canManageIT` (sai o atalho por departamento e nome
   de cargo).
3. Os outros chamados: quem abriu, `canManageIT` e as chaves da EVA. Tarefas internas só
   `canManageIT` + EVA.

**16/Dez/2026 — decisões e implementação.** Usuário aprovou: (34) a proposta de três passos;
(33) quem tem `canManageIT` apaga anexo de outra pessoa; fechar o bucket fica para depois.
Migration `20261216170000_it_chamados_leitura_e_anexos.sql`; `excluirAnexoChamadoTI` apaga o
registro primeiro conferindo `.select('id')` e o drawer mostra o erro. Ensaiada no teste com
`ROLLBACK` (Solicitante vê só o próprio chamado e nenhum comentário alheio; TI vê os 128 e o
comentário de Novo Colaborador; Solicitante não apaga anexo do TI; TI apaga o do Solicitante)
e aplicada/registrada no teste. **Falta:** produção e o teste logado no `npm run dev`.

**17/Dez/2026 — status atualizado.** Código e migration `20261216170000` prontos (commit `a00e8721`), aplicada no teste. Falta: aplicar em produção e o teste logado no `npm run dev`.

**17/Dez/2026 — pesquisa antes de levar à produção (só leitura, `supabase db query --linked`).**
- A produção está como em 16/Dez: a `20261216170000` não foi aplicada, e as regras de
  `it_requests`, `it_task_comments`, `it_task_attachments` e do bucket são as antigas. A
  `ti_agente_pode` já existe, então a checagem do início da migration passa.
- Os números mudaram pouco: 16 chamados `novo_colaborador`, agora com **22 comentários** (eram
  19). O bucket continua público, com 91 arquivos e 9 registros de anexo, todos com o arquivo
  existente.
- Quem muda: dos 63 usuários ativos, 8 têm `canManageIT` (Desenvolvedor Master 1 e II,
  Administrador e Diretor) e continuam vendo tudo. Os outros 55 passam a ver só os próprios
  chamados. Hoje nenhum cargo tem chave da EVA sem `canManageIT`.
- Os 2 Solicitantes do departamento TI (sem `canManageIT`) aparecem na lista de responsáveis
  (`derivarUsuariosTI` usa `department = 'TI'`), mas não abriram nem são responsáveis por nenhum
  chamado. Perder a leitura de Novo Colaborador não afeta nada que eles usem.
- Telas: todas as rotas `/it/*` que leem chamados de outras pessoas exigem `canManageIT`.
  `/it/requests` (`ITRequestManagement`) já filtra por `requested_by` para quem não tem. O
  servidor (EVA, Lab Brain) usa service role. No banco, a única função invoker que lê
  `it_requests` é `it_resolver_chamado`, usada só pela TI.
- **Achados fora da migration (não corrigidos):**
  - `get_it_project_dashboard_metrics(uuid)` e `get_it_request_tags()` são SECURITY DEFINER e
    podem ser executadas por `anon`, ou seja, sem login (o `GRANT ... TO authenticated` não
    revogou o `PUBLIC`). A primeira devolve nome, descrição, sprints e contagens do projeto,
    mas exige o UUID do projeto. A segunda devolve as tags de todos os chamados e não é usada
    por nenhuma tela.
  - `it_task_comments_insert` e `it_task_attachments_insert` conferem só `user_id = auth.uid()`.
    Depois da migration, quem não lê um chamado ainda consegue comentar nele ou registrar um
    anexo pela API, se souber o id.

**17/Dez/2026 — achados incluídos (decisão do usuário).** Nova migration
`20261217140000_it_chamados_funcoes_e_gravacao_por_leitura.sql`, que vai para produção junto
com a `20261216170000` e depois dela:
- `get_it_project_dashboard_metrics` e `get_it_request_tags` viram `SECURITY INVOKER`, sem
  `EXECUTE` para `PUBLIC`/`anon` (só logado). O corpo não foi reescrito, porque no teste e na
  produção ele difere (`\r\n`).
- Comentar e registrar anexo exigem ler o chamado.
- Ensaiada no teste com `ROLLBACK`: `anon` não executa mais as funções; para o gestor de TI, o
  painel de um projeto e as tags saem iguais aos de antes; o gestor comenta em qualquer chamado;
  o Solicitante comenta e anexa no próprio chamado e é barrado no de outra pessoa. Depois foi
  aplicada e registrada no teste.
- **Falta:** produção (as duas migrations, em ordem) e o teste logado no `npm run dev`.

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Usuários `teste.calendario.*` com cargos trocados só durante o teste (Administrador, Solicitante e RH) e devolvidos no fim; os dados criados foram apagados.
- Solicitante: lê só os próprios 3 chamados e os comentários deles; não lê os comentários de um chamado de Novo Colaborador de outra pessoa; comentar e anexar nele é recusado; no próprio chamado comenta e anexa (arquivo enviado ao bucket).
- RH (não é dono nem da TI) tentou apagar esse anexo: "Você não pode excluir este anexo…", e registro e arquivo ficaram.
- Gestor de TI vê o comentário e o anexo no drawer; ao apagar pela tela, somem o registro e o arquivo do bucket.
