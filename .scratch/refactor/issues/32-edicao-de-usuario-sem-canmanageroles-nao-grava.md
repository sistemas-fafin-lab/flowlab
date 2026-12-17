# 32: Edição de usuário por quem não gerencia cargos diz que salvou e não grava

**What to build:** quem abre a gestão de Usuários sem `canManageRoles` (no teste, o cargo
RH) não vê mais "Usuário atualizado com sucesso!" quando nada foi gravado. Ou essa pessoa
passa a poder editar o que a tela oferece, ou a tela deixa de oferecer o que o banco recusa
e avisa quando a gravação não alterou nada.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — testado logado no teste; falta só produção (`20261217160000`).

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

**17/Dez/2026 — pesquisa (produção só leitura, `supabase db query --linked`, e código).**

Em produção o caso existe: o cargo **Supervisor de RH** (1 usuário ativo) tem `canManageUsers`
sem `canManageRoles`, além de `canManageColaboradores` e `canManageDepartamentos`. Os outros
cargos com `canManageUsers` (Administrador, Diretor, Desenvolvedor Master 1 e II) têm
`canManageRoles`.

Regras de hoje:
- `user_profiles`: UPDATE só do próprio perfil ou com `canManageRoles`. O gatilho
  `perm_protege_perfil` recusa, com erro, mudança de cargo, departamento, e-mail, CPF ou situação
  sem `canManageRoles`.
- `custom_roles`: INSERT, UPDATE e DELETE só com `canManageRoles`.

O que acontece quando o Supervisor de RH edita um colega (`salvarEdicaoUsuario`, em ordem):
| Etapa | Caminho | Resultado |
|---|---|---|
| CPF | RPC `usuario_trocar_cpf` (`canManageRoles`) | erro, a tela avisa e para |
| E-mail | RPC `change_user_email` (`canManageUsers`) | grava |
| Login do apLIS | RPC `definir_login_aplis` (`canManageUsers`) | grava |
| Nome e cargo | UPDATE direto em `user_profiles` | **0 linhas, sem erro**: não grava e a tela segue |
| Alçada | `user_approval_limits` (`canManageUsers`) | grava |
| Departamento | RPC `usuario_definir_departamento` (`canManageColaboradores`) | grava pelo colaborador, e o gatilho do RH leva para a conta |

Como a RLS esconde a linha antes de o gatilho rodar, nem a troca de cargo dá erro: some em
silêncio. O resultado é a "edição pela metade" do achado, e a tela diz "Usuário atualizado com
sucesso!".

Aba "Cargos e Permissões": aparece para qualquer um que abre `/users`. Editar ou excluir cargo
sem `canManageRoles` altera 0 linhas e a tela mostra sucesso. Criar dá erro, e a tela avisa.

Cadastro de usuário: `/api/users/create` deixa quem não tem `canManageRoles` dar só cargos cujas
permissões estão todas entre as suas (`cargosQuePodeDar`). O Supervisor de RH pode criar, por
exemplo, Solicitante.

Proposta (a decidir):
1. Nome: o RH pode corrigir o nome dos colegas? Se sim, uma RPC `usuario_definir_nome` com
   `canManageUsers` (sem abrir o UPDATE da tabela). Se não, o campo fica só leitura sem
   `canManageRoles`.
2. Cargo: sem `canManageRoles`, o seletor fica só leitura (o banco já recusa).
3. O UPDATE de `user_profiles` e as gravações de cargo conferem `.select('id')` e avisam quando
   nada foi alterado.
4. A aba de cargos fica só leitura (ou escondida) sem `canManageRoles`.

**17/Dez/2026 — decisões do usuário e implementação.** Quem gerencia usuários corrige o nome;
cargos ficam só leitura sem `canManageRoles`.
- Migration `20261217160000_usuario_definir_nome.sql`: RPC `usuario_definir_nome` (com
  `canManageUsers` ou `canManageRoles`), que grava só o nome; o UPDATE da tabela continua fechado.
- `salvarEdicaoUsuario`: com `canManageRoles`, o UPDATE direto confere `.select('id')`; sem ela,
  o nome vai pela RPC e o cargo não é enviado. Se o departamento não muda pelo RH (sem
  colaborador ou sem o departamento), a tela avisa que ele não mudou (`departamentoNaoGravado`,
  com teste).
- Modal de edição: seletor de cargo só leitura sem `canManageRoles`. Aba de cargos: sem os botões
  de criar, editar e excluir, com aviso de só leitura. `editarCargo` e `excluirCargo` conferem
  `.select('id')`.
- Ensaiada no teste com `ROLLBACK` (cargo temporário só com `canManageUsers`) e
  aplicada/registrada.
- **Falta:** produção e o teste logado com o cargo Supervisor de RH (ou um igual no teste).

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Usuários `teste.calendario.*` com cargos trocados só durante o teste (Administrador, Solicitante e RH) e devolvidos no fim; os dados criados foram apagados.
- RH (`canManageUsers` sem `canManageRoles`): aba de cargos com o aviso de só leitura, sem criar, editar ou excluir; no modal, o aviso e só o cargo atual liberado. Trocou o nome de um colega e o banco gravou, com o cargo igual. Trocar o departamento de usuário sem colaborador no RH mostrou "Usuário atualizado, mas o departamento não mudou" e o departamento ficou igual.
- Administrador: seletor de cargo liberado, "Novo Cargo" visível, e o nome voltou ao original pela gravação direta.
