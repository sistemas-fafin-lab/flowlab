# 10: TI: comentários e anexos do chamado

**What to build:** comentários e anexos de um chamado de TI passam a vir de hooks. O detalhe do chamado é usado também na Home da EVA, então as duas telas precisam continuar funcionando.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Comentar e anexar um arquivo num chamado, pelo Kanban e pela Home da EVA.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
