# 07: Usuários: perfis e conta

**What to build:** a gestão de Usuários deixa de consultar perfis e CPFs direto e passa a fazer por hooks as ações de conta: desativar, reativar, excluir, trocar e-mail e definir o login do apLIS. A criação de usuário continua pela API. A regra de 02/12 continua valendo: quem não gerencia usuários não vê CPF.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] Logado com um usuário sem permissão de gerenciar usuários, o CPF dos colegas não aparece.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
