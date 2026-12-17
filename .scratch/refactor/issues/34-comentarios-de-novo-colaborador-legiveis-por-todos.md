# 34: Comentários e anexos de chamados de Novo Colaborador legíveis por qualquer usuário

**What to build:** comentários (inclusive o comentário de resolução) e registros de anexos
de chamados de TI passam a respeitar a mesma restrição de leitura do chamado (`it_requests`).
Quem não pode ver um chamado de `novo_colaborador` também não consegue ler seus comentários
nem a lista de anexos pela API.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — código pronto e aplicado no teste; falta produção e o teste logado.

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
