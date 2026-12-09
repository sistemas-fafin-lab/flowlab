# 03 — Dados de Usuários fora da tela

**What to build:** o `components/UserManagement.tsx` (1839 linhas, 18 chamadas ao banco,
20 commits em 6 meses) deixa de chamar o Supabase direto. As consultas de perfis, cargos,
departamentos e CPFs (`usuarios_cpfs`) vão para hooks/serviços no padrão da issue 01.

Atenção às regras de CPF: as migrations de 02/12 e 03/12 fecharam o CPF para quem não
gerencia usuários. A tela não pode passar a ler o CPF por outro caminho.

Plano: §3 (linha Usuários), §4.

**Blocked by:** 01

**Status:** needs-triage

- [ ] Levar as consultas para hooks/serviços; a criação de usuário continua em `POST /api/users/create`.
- [ ] Conferir, logado com um usuário **sem** `canManageUsers`, que o CPF continua sem aparecer.
- [ ] Nenhum `.from(` no `UserManagement.tsx`.
- [ ] Verificação do PLANO §4: listar, filtrar, editar cargo e departamento, criar usuário (no banco de teste).

## Comments
