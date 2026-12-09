# 03: Chat da solicitação

**What to build:** as mensagens do chat de uma Solicitação passam a vir de um hook do react-query. Quem conversa continua vendo as mensagens novas em tempo real (Realtime do Supabase atualiza o cache, sem recarregar a tela).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Duas abas abertas na mesma Solicitação: a mensagem enviada numa aparece na outra.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
