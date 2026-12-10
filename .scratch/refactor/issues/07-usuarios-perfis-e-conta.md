# 07: Usuários: perfis e conta

**What to build:** a gestão de Usuários deixa de consultar perfis e CPFs direto e passa a
fazer por hooks as ações de conta: desativar, reativar, excluir, trocar e-mail, definir o
login do apLIS e salvar a edição do perfil (nome, cargo, departamento e CPF). A criação de
usuário continua pela API. A regra de 02/12 continua valendo: quem não gerencia usuários
não vê CPF.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 10/12/2026; falta ir ao ar)

- [x] **Lista de usuários** por hook (`['usuarios', 'lista']`): perfis com o cargo e os CPFs
      pela RPC `usuarios_cpfs`, juntados por id. Se a RPC falhar, a lista aparece sem CPF,
      como hoje. A junção é função pura com teste.
- [x] **Login do apLIS** lido sob demanda ao abrir a edição (`['usuarios', id, 'login-aplis']`,
      ou função de serviço), mantendo a regra de hoje: resposta atrasada de outro usuário é
      descartada e o que já foi digitado não é sobrescrito.
- [x] **Mutações** para `deactivate_user`, `reactivate_user`, `soft_delete_user`,
      `change_user_email` e `definir_login_aplis`; todas invalidam `['usuarios', 'lista']`.
      As mensagens de erro continuam as do `RAISE` do banco.
- [x] **Salvar a edição** por função de serviço que mantém a ordem de hoje: e-mail (com o
      aviso `user_email_changed` no endereço novo, sem derrubar a operação se falhar), login
      do apLIS, update do perfil (com o tratamento do CPF recusado), departamento pelo RH
      (`definirDepartamentoDoUsuario`). A alçada, que é gravada no mesmo envio, sai na
      issue 08; até lá continua onde está.
- [x] A escolha da mensagem final (aviso do RH, troca do próprio e-mail, troca de e-mail,
      pedidos movidos) vira função pura com teste.
- [x] Depois de cadastrar pelo `NewUserForm`, invalidar a lista em vez de chamar a busca.
- [x] A tela não chama o banco direto para perfis, CPFs e conta (cargos e alçadas ficam
      para a issue 08).
- [x] Logado com um usuário sem `canManageUsers`, o CPF dos colegas não aparece (a rota
      `/users` nem abre; conferir também que a RPC recusa).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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

**10/Dez/2026 — feito.**
- **Módulo `src/modules/usuarios/`:**
  - `domain/listaDeUsuarios.ts`: regra pura `juntarUsuariosComCpfs` (3 testes em `listaDeUsuarios.test.ts`), juntando `user_profiles` + `custom_roles` aos CPFs de `usuarios_cpfs` (e devolvendo `cpf: null` quando a RPC falha/vem vazia).
  - `domain/mensagemEdicaoUsuario.ts`: regra pura `mensagemAposSalvarUsuario` (7 testes em `mensagemEdicaoUsuario.test.ts`), mantendo a precedência entre avisos do RH (`sem_colaborador`, `sem_departamento`), troca do próprio e-mail, troca de e-mail de terceiros e pedidos de pagamento movidos (singular e plural).
  - `services/conta.ts`: `listarUsuariosComCpfs`, `lerLoginAplis`, `desativarUsuario`, `reativarUsuario`, `excluirUsuario`, `alterarEmailDoUsuario`, `definirLoginAplisDoUsuario`, `ErroContaUsuario` e `salvarEdicaoUsuario` (preservando a ordem: e-mail + aviso `user_email_changed` best-effort → login do apLIS → update de `user_profiles` com recusa de CPF → gancho `gravarAlcada` até a issue 08 → `definirDepartamentoDoUsuario`).
  - `hooks/useUsuarios.ts`: `chavesUsuarios` (`['usuarios', 'lista']` e `['usuarios', id, 'login-aplis']`), `useUsuarios`, `useLoginAplis`, `useDesativarUsuario`, `useReativarUsuario`, `useExcluirUsuario`, `useAlterarEmailUsuario`, `useDefinirLoginAplis` e `useSalvarEdicaoUsuario` (`onSettled` para manter o cache coerente em falhas após etapas já commitadas).
- **`src/components/UserManagement.tsx`:** migrado para os hooks/serviços de `src/modules/usuarios`. Restam no componente apenas as consultas de cargos e alçadas (issue 08). Após cadastro no `NewUserForm` e exclusão de cargo, invalida `['usuarios', 'lista']`.

**Verificação:**
- `npx tsc --noEmit -p tsconfig.app.json`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint src/modules/usuarios src/components/UserManagement.tsx`: 0 erros/warnings em `src/modules/usuarios`; apenas 4 `no-explicit-any` antigos nos trechos de cargos/alçadas de `UserManagement.tsx`.
- `npm test`: 297 arquivos, 3690 testes passando (10 novos nesta issue).
- `npm run build`: build limpo, `UserManagement` segue em chunk sob demanda.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`):
  - Logado com permissão de administração (`/users`): 59 usuários listados; CPF carregado na edição (`Teste da silva`); `login_aplis` salvo (`teste.issue07`), recarregado ao reabrir a edição e restaurado para vazio; `Teste Só Ver Calendário` desativado (badge `Desativado` e botão `Reativar` sem recarregar) e reativado de volta ao estado original.
  - Privacidade: rota `/users` segue protegida por `canManageUsers` em `src/App.tsx`; logado como `teste.calendario.ver@flowlab.test` (sem `canManageUsers`), a RPC `usuarios_cpfs` recusou com `42501` (`Permissão negada: requer canManageUsers.`) e `SELECT user_profiles.cpf` recusou com `42501`.
