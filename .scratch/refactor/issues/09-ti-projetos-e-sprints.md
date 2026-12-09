# 09: TI: projetos e sprints

**What to build:** o gerenciador de projetos de TI, o Mind Map (com as visões do projeto) e o painel de projetos passam a buscar e gravar projetos e sprints por hooks. Antes de criar hooks novos, ver o que os serviços e o domínio da EVA já fazem com as mesmas tabelas e reaproveitar.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Criar projeto e sprint, abrir o Mind Map e salvar uma visão.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
