# 08: Usuários: cargos e alçadas

**What to build:** cargos, níveis de aprovação e limites de aprovação por usuário
(alçadas) saem da tela de Usuários para hooks. Os mesmos dados de alçada servem depois ao
hook de Cotações (issue 23), com o limite efetivo calculado num lugar só.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Cargos** por hook (`['usuarios', 'cargos']`): listar (sistema primeiro, depois por
      nome), criar, editar e excluir. Gravar invalida os cargos; excluir também invalida
      `['usuarios', 'lista']`, porque os usuários do cargo ficam sem cargo.
- [ ] **Níveis de alçada** (`approval_level_config`) por hook (`['usuarios', 'niveis-de-alcada']`):
      listar por `display_order` e salvar (update de cada nível). Salvar invalida os níveis e
      as alçadas, porque o limite efetivo depende do nível.
- [ ] **Alçadas dos usuários** por hook (`['usuarios', 'alcadas']`) lendo a view
      `user_approval_limits_with_details`, e o upsert da alçada no envio da edição (encaixado
      no serviço de salvar da issue 07, ou antes dele se esta issue vier primeiro). O erro do
      upsert continua só no console, como hoje.
- [ ] **Limite efetivo** como função pura com teste, no domínio de Usuários, para a issue
      23 reaproveitar: limite próprio, senão o do nível; valor `>= 999999999` vira sem limite;
      sem linha de alçada, não aprova (regra de `get_user_approval_limit` desde
      `20261015180000`).
- [ ] Sai o caminho alternativo que lê a tabela quando a view falha: a view é criada em
      `20260220120000_user_approval_limits` e refeita em `20261015180000`, e existe no teste;
      o caminho só escondia erro. Conferir na produção, só leitura, antes de tirar.
- [ ] Quem pode dar qual cargo no cadastro (`cargosQuePodeDar`: com `canManageRoles`,
      todos; sem, só cargos sem permissão além das de quem cadastra) vira função pura com
      teste. A rota `/api/users/create` aplica a mesma regra e não muda.
- [ ] A tela não chama o banco direto.
- [ ] Conferir: mudar o cargo de um usuário e o limite de aprovação; ao entrar de novo com
      ele, as permissões e o limite na aprovação de cotações são os novos.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Quem mais lê esses dados**
- `useQuotation` (`fetchUserApprovalLimit`) lê a alçada do usuário logado pela mesma view,
  com o mesmo caminho alternativo, e trata `>= 999999999` como sem limite.
- `useQuotationsAwaitingApprovalCount` (cartão da Home) lê a mesma view, versão enxuta.
- As três leituras repetem a regra do limite efetivo de jeitos um pouco diferentes (a tela
  de Usuários usa `effective_max_amount || custom_max_amount || 0`). A função pura desta
  issue é o lugar único; as cotações passam a usá-la na issue 23.

**Permissões (banco de teste, 09/12)**
- `custom_roles`: leitura para qualquer logado; criar, editar e excluir exigem
  `canManageRoles`; cargo de sistema não se exclui.
- `approval_level_config`: leitura para qualquer logado; editar exige `canManageUsers`.
- `user_approval_limits`: leitura para qualquer logado; gravar exige `canManageUsers`.
- A aba de cargos aparece para quem abre a tela (`canManageUsers`). Quem não tem
  `canManageRoles` (o cargo RH, no teste) recebe "Erro ao salvar cargo." ao criar, mas ao
  **editar ou excluir** o banco não altera nenhuma linha, sem erro, e a tela diz que deu
  certo. Mesmo problema da issue 32; o refactor mantém o comportamento.
- As permissões vêm do cargo e são lidas no login. Mudar o cargo de alguém não muda a
  sessão já aberta dessa pessoa; por isso o roteiro pede entrar de novo.

**Atenção, achado fora desta issue (ver issue 31).** A view antiga
`user_approval_limits_with_profile`, que nenhum código usa, é lida **sem login** no banco de
teste: com a chave anônima do site, a API devolve as 37 linhas (nome, e-mail, departamento
e alçada de quem aprova). A view roda com as permissões do dono e ignora a RLS. Esta issue
não mexe nela.

## Comments
