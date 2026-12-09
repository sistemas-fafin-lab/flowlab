# 08: Usuários: cargos e alçadas

**What to build:** cargos, níveis de aprovação e limites de aprovação por usuário (alçadas) saem da tela de Usuários para hooks. Os mesmos dados de alçada servem depois ao hook de Cotações (issue 23).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Mudar o cargo de um usuário e o limite de aprovação, e conferir que as permissões dele mudam ao entrar de novo.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
