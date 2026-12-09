# 07: Usuários: perfis e conta

**What to build:** a gestão de Usuários deixa de consultar perfis e CPFs direto e passa a
fazer por hooks as ações de conta: desativar, reativar, excluir, trocar e-mail, definir o
login do apLIS e salvar a edição do perfil (nome, cargo, departamento e CPF). A criação de
usuário continua pela API. A regra de 02/12 continua valendo: quem não gerencia usuários
não vê CPF.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Lista de usuários** por hook (`['usuarios', 'lista']`): perfis com o cargo e os CPFs
      pela RPC `usuarios_cpfs`, juntados por id. Se a RPC falhar, a lista aparece sem CPF,
      como hoje. A junção é função pura com teste.
- [ ] **Login do apLIS** lido sob demanda ao abrir a edição (`['usuarios', id, 'login-aplis']`,
      ou função de serviço), mantendo a regra de hoje: resposta atrasada de outro usuário é
      descartada e o que já foi digitado não é sobrescrito.
- [ ] **Mutações** para `deactivate_user`, `reactivate_user`, `soft_delete_user`,
      `change_user_email` e `definir_login_aplis`; todas invalidam `['usuarios', 'lista']`.
      As mensagens de erro continuam as do `RAISE` do banco.
- [ ] **Salvar a edição** por função de serviço que mantém a ordem de hoje: e-mail (com o
      aviso `user_email_changed` no endereço novo, sem derrubar a operação se falhar), login
      do apLIS, update do perfil (com o tratamento do CPF recusado), departamento pelo RH
      (`definirDepartamentoDoUsuario`). A alçada, que é gravada no mesmo envio, sai na
      issue 08; até lá continua onde está.
- [ ] A escolha da mensagem final (aviso do RH, troca do próprio e-mail, troca de e-mail,
      pedidos movidos) vira função pura com teste.
- [ ] Depois de cadastrar pelo `NewUserForm`, invalidar a lista em vez de chamar a busca.
- [ ] A tela não chama o banco direto para perfis, CPFs e conta (cargos e alçadas ficam
      para a issue 08).
- [ ] Logado com um usuário sem `canManageUsers`, o CPF dos colegas não aparece (a rota
      `/users` nem abre; conferir também que a RPC recusa).
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Como está hoje**
- A rota `/users` exige `canManageUsers`. A tela busca ao abrir, de uma vez: usuários (com
  CPFs), alçadas, níveis de alçada e cargos. Toda ação chama de novo a busca de usuários.
- O CPF não é legível na tabela por quem está logado
  (`20261202190000_user_profiles_sem_cpf_para_todos`); vem da RPC `usuarios_cpfs`, que exige
  `canManageUsers`. As RPCs de conta são `SECURITY DEFINER` e conferem a permissão dentro
  delas (`assert_can_manage_users`; excluir pede `assert_can_delete_users`).
- O envio do formulário de edição grava, em sequência e sem transação: e-mail (RPC),
  login do apLIS (RPC), perfil (update direto), alçada (upsert, erro só no console) e
  departamento (RPC do RH). As duas primeiras param tudo se falharem, de propósito.

**Fronteira com a issue 08.** O mesmo envio grava perfil e alçada, e o cargo do usuário é
o `custom_role_id` do perfil. Esta issue fica com o perfil (inclusive o cargo do usuário);
a 08 fica com o cadastro de cargos, os níveis de alçada e a alçada de cada usuário. Quem
fizer a segunda encaixa a sua parte no serviço de salvar que a primeira criar.

**Cache e privacidade.** A lista com CPFs fica no cache do cliente da parte logada, que é
recriado por usuário (ADR 0002). Não usar essa chave em nenhuma tela que quem não gerencia
usuários abra.

**Atenção, achado fora desta issue (ver issue 32).** No banco de teste, editar o perfil de
outra pessoa exige `canManageRoles` (política "Allow admins to update any profile"), mas a
tela abre com `canManageUsers`. O cargo RH tem `canManageUsers` sem `canManageRoles`: ao
salvar nome, cargo ou departamento de um colega, o update não altera nenhuma linha, sem
erro, e a tela diz "Usuário atualizado com sucesso!". O refactor mantém o comportamento; a
função de serviço pode conferir as linhas alteradas só se a issue 32 decidir assim.

## Comments
