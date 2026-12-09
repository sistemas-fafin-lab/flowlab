# 03: Chat da solicitação

**What to build:** o chat de uma Solicitação passa a buscar e enviar mensagens por hooks do
react-query. Quem conversa continua vendo as mensagens novas e as confirmações de leitura
em tempo real: o Realtime do Supabase atualiza o cache, sem recarregar a lista. Marcar
como lidas continua como hoje, só que dentro do hook.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Hook de mensagens da solicitação (chave do cache pela solicitação): lista em ordem,
      enviar mensagem e marcar como lidas.
- [ ] Assinatura do Realtime dentro do hook: INSERT acrescenta a mensagem ao cache e
      UPDATE troca a mensagem no cache. A assinatura é desfeita ao fechar o chat.
- [ ] Marcar como lidas vai para o hook, chamando a função `marcar_mensagens_solicitacao_lidas`
      que a issue 27 criou (o chat já a usa desde a branch `fix/chat-solicitacoes-rls`).
- [ ] O contador de não lidas do botão de chat de cada linha passa a vir do cache, em vez
      de uma consulta e um canal do Realtime por linha (hoje são 25 de cada na lista).
- [ ] O chat não chama o banco direto.
- [ ] Conferir com duas abas, com dois usuários na mesma Solicitação: a mensagem enviada
      numa aparece na outra, e o "lida" aparece para quem enviou.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Como está hoje**
- O chat é aberto só pela gestão de Solicitações. Ele busca as mensagens da
  solicitação, assina o Realtime filtrado pela solicitação (INSERT e UPDATE), envia com
  `read_by` já contendo o autor e mostra "lida" quando alguém além do autor leu.
- Ao abrir e a cada mensagem nova de outra pessoa, marca como lidas lendo todas as
  mensagens dos outros e regravando `read_by` de cada uma. São N gravações, e duas
  pessoas lendo ao mesmo tempo podem apagar a leitura uma da outra (cada uma regrava a
  lista sem a outra).
- A migration de 05/12/2025 cria `mark_message_as_read` e `mark_all_messages_as_read`
  (com `read_by` como `text[]`), mas **as duas funções não existem nem no teste nem na
  produção** (conferido em 09/12). A migration de 08/12/2025 recria `read_by` como
  `uuid[]`, que é o tipo em produção. A primeira provavelmente nunca foi aplicada como
  está no repositório. Uma função atômica de marcar como lida precisa ser criada de novo,
  com `uuid[]` e o usuário da sessão (issue 27).
- O hook `useUnreadMessages` é usado pelo `ChatButton`, que a gestão de Solicitações
  mostra em cada linha: cada linha faz uma consulta e abre um canal do Realtime próprio
  (25 de cada numa lista de 25). Corrigido em 09/12; a primeira pesquisa disse, errado,
  que o hook não era usado.

**Atenção à segurança (fora desta issue, ver issue 27).** No banco de teste, a tabela de
mensagens tem uma política que libera tudo para `public` e o papel anônimo tem todas as
permissões nela. Qualquer pessoa com a chave anônima do site lê, altera e apaga as
mensagens sem login. Quando a 27 fechar a tabela, o Realtime precisa de uma política de
leitura para `authenticated`, ou o chat para de receber mensagens. Esta issue não muda as
políticas.

**Produção confirmada (09/12):** as mesmas políticas abertas e todas as permissões do
papel anônimo na tabela de mensagens; 51 mensagens em 32 Solicitações; a tabela está na
publicação do Realtime.

## Comments
