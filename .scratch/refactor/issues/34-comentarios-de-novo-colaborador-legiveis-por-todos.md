# 34: Comentários e anexos de chamados de Novo Colaborador legíveis por qualquer usuário

**What to build:** comentários (inclusive o comentário de resolução) e registros de anexos
de chamados de TI passam a respeitar a mesma restrição de leitura do chamado (`it_requests`).
Quem não pode ver um chamado de `novo_colaborador` também não consegue ler seus comentários
nem a lista de anexos pela API.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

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
