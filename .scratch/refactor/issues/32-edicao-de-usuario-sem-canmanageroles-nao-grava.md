# 32: Edição de usuário por quem não gerencia cargos diz que salvou e não grava

**What to build:** quem abre a gestão de Usuários sem `canManageRoles` (no teste, o cargo
RH) não vê mais "Usuário atualizado com sucesso!" quando nada foi gravado. Ou essa pessoa
passa a poder editar o que a tela oferece, ou a tela deixa de oferecer o que o banco recusa
e avisa quando a gravação não alterou nada.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [ ] Reproduzir no banco de teste logado com um usuário do cargo RH: editar o nome de um
      colega e salvar; editar um cargo na aba de cargos e salvar.
- [ ] Conferir na **produção**, só leitura, as políticas de `user_profiles` e de
      `custom_roles` e quais cargos têm `canManageUsers` sem `canManageRoles`.
- [ ] Decidir com o usuário o que o RH pode fazer: editar nome e departamento dos colegas
      (política nova para `canManageUsers`, mantendo cargo, e-mail, CPF e situação com o
      gatilho `perm_protege_perfil`) ou só ver.
- [ ] Toda gravação da tela confere as linhas alteradas (`.select('id')`) e avisa quando o
      banco não alterou nada, como já faz o `evaService.atualizarCard` da EVA.
- [ ] A aba de cargos fica só para quem tem `canManageRoles`, ou só leitura para os outros.

## Achado (09/Dez/2026)

Na pesquisa das issues 07 e 08, no banco de teste (deduzido das políticas; não reproduzido
logado):
- A rota `/users` abre com `canManageUsers`. Alterar o perfil de outra pessoa exige
  `canManageRoles` (política "Allow admins to update any profile"). O cargo RH tem
  `canManageUsers` sem `canManageRoles` (1 usuário no teste).
- O update sem permissão pela RLS não dá erro: altera zero linhas, e a tela segue para
  "Usuário atualizado com sucesso!". O mesmo vale para editar e excluir cargo
  (`custom_roles` exige `canManageRoles`). Criar cargo dá erro e a tela avisa.
- As ações por RPC (desativar, reativar, trocar e-mail, login do apLIS, alçada e
  departamento pelo RH) conferem `canManageUsers` e funcionam para o RH. O resultado é uma
  edição pela metade: e-mail e alçada mudam, nome e cargo não.

## Comments
