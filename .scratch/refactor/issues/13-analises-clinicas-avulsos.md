# 13: Análises Clínicas: Laudos, Recoletas, Culturas e Importar agendamento

**What to build:** as quatro telas de Análises Clínicas que ainda consultam o banco direto passam a usar hooks, ao lado dos hooks que o módulo já tem.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
