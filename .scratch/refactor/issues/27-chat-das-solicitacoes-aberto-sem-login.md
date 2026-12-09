# 27: Chat das solicitações aberto sem login

**What to build:** as mensagens do chat das Solicitações deixam de ser legíveis e
alteráveis sem login. Só quem está logado e pode ver a Solicitação lê e escreve no chat
dela; ninguém altera nem apaga mensagem de outra pessoa; marcar como lida usa o usuário
da sessão.

**Blocked by:** None (can start immediately)

**Status:** needs-triage (prioridade alta: confirmado em produção)

- [x] Conferir na **produção**, só leitura, as políticas e as permissões da tabela de
      mensagens: abertas, igual ao teste (09/12).
- [ ] Migration que fecha a tabela para o papel anônimo e troca a política "tudo para
      todos" por políticas por operação, amarradas a quem pode ver a Solicitação.
- [ ] Política de leitura para `authenticated` que mantenha o Realtime do chat
      funcionando.
- [ ] Função nova de marcar como lidas, numa operação só, com `read_by` como `uuid[]` e o
      usuário da sessão (`auth.uid()`), e o chat passa a chamá-la. As funções da
      migration de 05/12/2025 não existem em nenhum banco e usam `text[]`.
- [ ] Ensaiar no banco de teste com `ROLLBACK` antes de aplicar (guia do banco de teste).
- [ ] Conferir: sem login, a chave anônima não lê mensagem; logado, o chat continua em
      tempo real.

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
