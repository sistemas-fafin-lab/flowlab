# 31: View de alçadas lida sem login

**What to build:** os nomes, e-mails, departamentos e alçadas de quem aprova cotações
deixam de ser lidos sem login. A view antiga `user_approval_limits_with_profile`, que
nenhum código usa, sai do banco (ou passa a respeitar a RLS).

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [x] Conferir na **produção**, só leitura, se a view existe e se o papel anônimo a lê
      (contagem, sem baixar os dados): lê, 43 linhas (09/12).
- [ ] Conferir que nada a usa: nem o app (`src/`), nem a API (`api/`), nem funções do banco.
- [ ] Decidir com o usuário: apagar a view (recomendado, ninguém usa) ou recriá-la com
      `security_invoker = on` e sem permissão para `anon`.
- [ ] Conferir também a `user_approval_limits_with_details`, que o app usa: hoje o anônimo
      não tem permissão nela, mas ela também roda com as permissões do dono e ignora a RLS.
      Recriar com `security_invoker = on` não muda o que quem está logado vê, porque as
      tabelas por trás são legíveis por qualquer logado.
- [ ] Migration ensaiada no banco de teste com `ROLLBACK` antes de aplicar.

## Achado (09/Dez/2026)

Na pesquisa da issue 08, no banco de teste:
- O papel anônimo tem todas as permissões na view `user_approval_limits_with_profile`. A
  view não tem `security_invoker`, então roda como o dono e ignora a RLS de
  `user_approval_limits` e `user_profiles`.
- Com a chave anônima do site (a que vai no navegador), `GET /rest/v1/user_approval_limits_with_profile`
  respondeu 206 com `content-range: 0-0/37`: as 37 linhas de alçada, com nome, e-mail,
  departamento, role antigo e nível de quem aprova. Só a contagem foi pedida.
- A mesma chamada na `user_approval_limits_with_details` respondeu 401.

**Produção (09/12/2026, só a contagem, com a chave anônima do site):** a mesma chamada
respondeu 206 com `content-range: 0-0/43`, ou seja, 43 linhas de alçada legíveis sem
login. A `user_approval_limits_with_details` respondeu 401, como no teste.

## Comments
