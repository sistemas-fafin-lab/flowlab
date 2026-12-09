# 05: Lista e ações de SC/SM

**What to build:** a gestão de Solicitações (SC e SM) deixa de consultar solicitações, produtos, movimentações de estoque, cotações e período direto. Listar, filtrar, aprovar, rejeitar e dar baixa no estoque continuam iguais. É o primeiro passo da issue 24, que divide a tela.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Roteiro: criar SC e SM, aprovar, rejeitar, gerar cotação a partir da solicitação e baixar o estoque.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
