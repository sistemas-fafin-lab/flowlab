# 03: Chat da solicitação

**What to build:** o chat de uma Solicitação passa a buscar e enviar mensagens por hooks do
react-query. Quem conversa continua vendo as mensagens novas e as confirmações de leitura
em tempo real: o Realtime do Supabase atualiza o cache, sem recarregar a lista. Ao abrir
o chat, as mensagens dos outros são marcadas como lidas de uma vez, no banco, e não mais
uma a uma.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Hook de mensagens da solicitação (chave do cache pela solicitação): lista em ordem,
      enviar mensagem e marcar como lidas.
- [ ] Assinatura do Realtime dentro do hook: INSERT acrescenta a mensagem ao cache e
      UPDATE troca a mensagem no cache. A assinatura é desfeita ao fechar o chat.
- [ ] Marcar como lidas usa a função do banco que já existe para isso
      (`mark_all_messages_as_read`), em vez de ler e regravar `read_by` mensagem por
      mensagem. Mesmo resultado, numa operação só.
- [ ] Sai o hook de mensagens não lidas exportado pelo chat, que ninguém usa.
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
- A migration de 05/12/2025 criou `mark_message_as_read` e `mark_all_messages_as_read`,
  que acrescentam o leitor com `array_append`, só onde ele ainda não está. Ninguém as
  chama.
- O hook `useUnreadMessages`, exportado pelo chat, não é importado em lugar nenhum.

**Atenção à segurança (fora desta issue, ver issue 27).** No banco de teste, a tabela de
mensagens tem uma política que libera tudo para `public` e o papel anônimo tem todas as
permissões nela. Qualquer pessoa com a chave anônima do site lê, altera e apaga as
mensagens sem login. Quando a 27 fechar a tabela, o Realtime precisa de uma política de
leitura para `authenticated`, ou o chat para de receber mensagens. Esta issue não muda as
políticas.

**A função de marcar como lidas recebe o id do usuário como parâmetro**, em vez de usar o
usuário da sessão. Usá-la mantém o comportamento de hoje (o app já grava o id que quiser
em `read_by`). Trocar o parâmetro pelo usuário da sessão fica para a issue 27.

## Comments
