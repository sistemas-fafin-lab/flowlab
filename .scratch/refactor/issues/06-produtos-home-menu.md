# 06: Produtos, Home e menu

**What to build:** a Lista de produtos, o Adicionar produto, os cartões da Home e as categorias do menu deixam de consultar o banco direto. A Home reaproveita os hooks de solicitações da issue 05 e os de produtos desta issue.

**Blocked by:** 01, 05

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Cadastrar um produto e ver a lista e o cartão da Home atualizados sem recarregar.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
