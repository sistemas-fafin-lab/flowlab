# 31: View de alçadas lida sem login

**What to build:** os nomes, e-mails, departamentos e alçadas de quem aprova cotações
deixam de ser lidos sem login. A view antiga `user_approval_limits_with_profile`, que
nenhum código usa, sai do banco (ou passa a respeitar a RLS).

**Blocked by:** None (can start immediately)

**Status:** done (teste e produção, 09/12/2026)

- [x] Conferir na **produção**, só leitura, se a view existe e se o papel anônimo a lê
      (contagem, sem baixar os dados): lê, 43 linhas (09/12).
- [x] Conferir que nada a usa: nem o app (`src/`), nem a API (`api/`), nem funções do banco.
- [x] Decidir com o usuário: apagar a view (escolhido: ninguém usa) ou recriá-la com
      `security_invoker = on` e sem permissão para `anon`.
- [x] Conferir também a `user_approval_limits_with_details`, que o app usa: hoje o anônimo
      não tem permissão nela, mas ela também roda com as permissões do dono e ignora a RLS.
      Recriar com `security_invoker = on` não muda o que quem está logado vê, porque as
      tabelas por trás são legíveis por qualquer logado.
- [x] Migration ensaiada no banco de teste com `ROLLBACK` antes de aplicar.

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

**09/Dez/2026 — feito no teste.** Migration `20261209180000_alcadas_view_sem_login`: apaga a
`user_approval_limits_with_profile` e liga `security_invoker` na `user_approval_limits_with_details`
(e tira o `anon` dela, que já não tinha permissão).
- Nada depende da view apagada: nenhum arquivo do repositório fora da documentação, nenhuma
  função nem view do banco.
- Ensaio com `ROLLBACK`, logado como um usuário com `canManageQuotations` e sem
  `canManageUsers`: a `with_details` devolve as mesmas 37 linhas, idênticas (mesmo hash),
  antes e depois.
- Aplicada com `COMMIT` e registrada no histórico. Com a chave anônima: a view apagada
  responde 404 e a `with_details` 401.
- Produção: `supabase db push --dry-run` mostra só esta migration pendente. Não aplicada.

**09/Dez/2026 — produção.** `supabase db push` depois de um `--dry-run` que mostrou só esta
migration pendente; registrada no histórico. Conferido: com a chave anônima da produção, a
view apagada responde 404 e a `with_details` 401; pela chave de serviço, as 43 linhas de
`user_approval_limits` e da `with_details` continuam. A leitura logada da `with_details` não
foi conferida na produção (sem usuário de teste lá); foi conferida no ensaio do teste. Nenhum
deploy do app foi preciso.

