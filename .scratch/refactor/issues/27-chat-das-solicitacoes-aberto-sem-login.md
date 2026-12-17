# 27: Chat das solicitações aberto sem login

**What to build:** as mensagens do chat das Solicitações deixam de ser legíveis e
alteráveis sem login. Só quem está logado e pode ver a Solicitação lê e escreve no chat
dela; ninguém altera nem apaga mensagem de outra pessoa; marcar como lida usa o usuário
da sessão.

**Blocked by:** None (can start immediately)

**Status:** done (teste e produção em 09/12/2026, PR #45)

- [x] Conferir na **produção**, só leitura, as políticas e as permissões da tabela de
      mensagens: abertas, igual ao teste (09/12).
- [x] Migration que fecha a tabela para o papel anônimo e troca a política "tudo para
      todos" por políticas por operação, amarradas a quem pode ver a Solicitação
      (`20261209150000_request_messages_fechar_anon`).
- [x] Política de leitura para `authenticated` que mantenha o Realtime do chat
      funcionando (conferido por script e pelo navegador).
- [x] Função nova de marcar como lidas, numa operação só, com `read_by` como `uuid[]` e o
      usuário da sessão (`auth.uid()`), e o chat passa a chamá-la. As funções da
      migration de 05/12/2025 não existem em nenhum banco e usam `text[]`.
- [x] Ensaiar no banco de teste com `ROLLBACK` antes de aplicar (10 verificações por papel;
      sem a migration, a primeira falha).
- [x] Conferir: sem login, a chave anônima não lê mensagem (42501 na tabela e na função);
      logado, o chat continua em tempo real.
- [x] Aplicar na produção e repetir a conferência com a chave anônima da produção.

## Achado (09/Dez/2026)

Na pesquisa da issue 03, o banco de teste mostrou na tabela de mensagens das
Solicitações uma política `Enable RLS` para todos os comandos, para `public`, com
`true` nas duas condições, e todas as permissões concedidas ao papel anônimo. A chave
anônima fica no JavaScript do site. As migrations de segurança de 02/12 fecharam a
mensageria das cotações, mas não esta tabela. A tabela tinha 46 mensagens no teste.

**Produção (09/12/2026, só leitura pelo Supabase CLI):**
- Políticas iguais às do teste: `Enable RLS` (ALL, `public`, `true`/`true`), `Allow realtime
  for authenticated` e `Allow select for authenticated` (SELECT, `public`, `true`). Apesar
  dos nomes, as três valem para o papel anônimo.
- O papel anônimo tem DELETE, INSERT, SELECT, TRUNCATE, UPDATE e os demais na tabela.
- 51 mensagens em 32 Solicitações. A tabela está na publicação do Realtime, então a chave
  anônima também consegue assinar as mensagens novas.
- `read_by` é `uuid[]`; `request_id` é texto.

## Comments

**09/Dez/2026 — feito no teste.**
- Quem está logado lê e escreve no chat das Solicitações que consegue ver. Hoje a RLS de
  `requests` deixa qualquer logado ver qualquer Solicitação, então na prática o chat fica
  aberto a todos os logados, como já era para eles. O que fechou foi o acesso sem login.
- A migration aceita o app antigo (ele ainda grava `read_by` direto, e essa coluna
  continua liberada), então a ordem entre aplicar e publicar não importa.
- O Realtime do teste não funcionava para nenhuma tabela: a publicação `supabase_realtime`
  estava vazia. Foi igualada à produção (5 tabelas), e isso está no guia do banco de teste.
- As 5 mensagens de teste criadas na conferência foram apagadas.

**09/Dez/2026 — produção.** `supabase db push` depois de um `--dry-run` que mostrou só esta
migration pendente. Conferido: 3 políticas novas, nenhuma permissão para `anon`, a função
criada e as 51 mensagens intactas; a chave anônima da produção recebe `42501` na tabela e
na função. O app com a função entrou no ar pelo PR #45.
