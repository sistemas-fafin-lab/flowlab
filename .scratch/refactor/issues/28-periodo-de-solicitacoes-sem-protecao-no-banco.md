# 28: Período de solicitações sem proteção no banco

**What to build:** o Período de solicitações passa a valer também no banco, e não só na
tela. Só quem tem `canConfigureRequestPeriods` muda o período, e o departamento da Área
Técnica deixa de ter duas linhas.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [x] Conferir na **produção**, só leitura, as políticas da tabela de períodos e as linhas
      que existem: iguais ao teste (09/12).
- [ ] Política de gravação exigindo `canConfigureRequestPeriods`
      (`current_user_has_permission`); leitura para qualquer usuário logado.
- [ ] Decidir com o usuário o que fazer com a linha `Área Técnica` (com T maiúsculo), que
      o app não lê, e tornar o departamento único sem diferenciar maiúsculas.
- [ ] Decidir com o usuário se o banco deve barrar SM fora do período (hoje só a tela
      barra), e se o período pode virar o mês (início maior que o fim, hoje nunca abre).
- [ ] Ensaiar no banco de teste com `ROLLBACK` antes de aplicar.

## Achado (09/Dez/2026)

Na pesquisa da issue 01, no banco de teste:
- A única política da tabela de períodos libera todos os comandos para qualquer usuário
  logado. A tela confere `canConfigureRequestPeriods`, mas qualquer logado consegue mudar
  o período pela API do Supabase.
- Existem as linhas `Área técnica` (dias 1 a 5) e `Área Técnica` (dias 1 a 20). O app lê
  só a primeira; o único do departamento diferencia maiúsculas.
- Nenhuma migration do repositório cria a tabela, e nada no banco impede uma SM fora do
  período.

**Produção (09/12/2026, só leitura pelo Supabase CLI):** a mesma política única
(ALL para `authenticated`, `true`/`true`) e as mesmas três linhas: `Área técnica` 1 a 5,
`Área Técnica` 1 a 20 e `general` 20 a 25. O papel anônimo tem permissões concedidas na
tabela, mas a política só vale para `authenticated`, então sem login a leitura e a
gravação são barradas.

## Comments
