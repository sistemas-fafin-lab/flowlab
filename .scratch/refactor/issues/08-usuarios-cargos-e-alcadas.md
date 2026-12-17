# 08: Usuários: cargos e alçadas

**What to build:** cargos, níveis de aprovação e limites de aprovação por usuário
(alçadas) saem da tela de Usuários para hooks. Os mesmos dados de alçada servem depois ao
hook de Cotações (issue 23), com o limite efetivo calculado num lugar só.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 10/12/2026; falta ir ao ar)

- [x] **Cargos** por hook (`['usuarios', 'cargos']`): listar (sistema primeiro, depois por
      nome), criar, editar e excluir. Gravar invalida os cargos; excluir também invalida
      `['usuarios', 'lista']`, porque os usuários do cargo ficam sem cargo.
- [x] **Níveis de alçada** (`approval_level_config`) por hook (`['usuarios', 'niveis-de-alcada']`):
      listar por `display_order` e salvar (update de cada nível). Salvar invalida os níveis e
      as alçadas, porque o limite efetivo depende do nível.
- [x] **Alçadas dos usuários** por hook (`['usuarios', 'alcadas']`) lendo a view
      `user_approval_limits_with_details`, e o upsert da alçada no envio da edição (encaixado
      no serviço de salvar da issue 07, ou antes dele se esta issue vier primeiro). O erro do
      upsert continua só no console, como hoje.
- [x] **Limite efetivo** como função pura com teste, no domínio de Usuários, para a issue
      23 reaproveitar: limite próprio, senão o do nível; valor `>= 999999999` vira sem limite;
      sem linha de alçada, não aprova (regra de `get_user_approval_limit` desde
      `20261015180000`).
- [x] Sai o caminho alternativo que lê a tabela quando a view falha: a view é criada em
      `20260220120000_user_approval_limits` e refeita em `20261015180000`, e existe no teste;
      o caminho só escondia erro. Conferir na produção, só leitura, antes de tirar.
- [x] Quem pode dar qual cargo no cadastro (`cargosQuePodeDar`: com `canManageRoles`,
      todos; sem, só cargos sem permissão além das de quem cadastra) vira função pura com
      teste. A rota `/api/users/create` aplica a mesma regra e não muda.
- [x] A tela não chama o banco direto.
- [x] Conferir: mudar o cargo de um usuário e o limite de aprovação; ao entrar de novo com
      ele, as permissões e o limite na aprovação de cotações são os novos.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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

**10/Dez/2026 — feito.**
- **Produção (somente leitura):** conferido via `HEAD` com `Prefer: count=exact` em `jqxeqmeikqclmmongclj.supabase.co/rest/v1/user_approval_limits_with_details` (`status: 206`, `content-range: */43`) antes de remover o caminho alternativo na tabela.
- **Módulo `src/modules/usuarios/`:**
  - `domain/alcada.ts`: regra pura `calcularLimiteEfetivo` + `normalizarValorAlcada` (`LIMITE_ILIMITADO = 999_999_999`, `SEM_ALCADA`; 5 testes em `alcada.test.ts`), pronta para reaproveitamento na issue 23.
  - `domain/cargosPermitidos.ts`: regra pura `cargosQuePodeDar` (3 testes em `cargosPermitidos.test.ts`), espelhando `/api/users/create`.
  - `services/cargos.ts`: `listarCargos` (`is_system DESC, name ASC`), `criarCargo`, `editarCargo` e `excluirCargo`.
  - `services/alcadas.ts`: `listarNiveisDeAlcada` (`display_order ASC`), `salvarNiveisDeAlcada`, `listarAlcadasDosUsuarios` (lendo direto `user_approval_limits_with_details` com `calcularLimiteEfetivo`, sem fallback na tabela) e `salvarAlcadaDoUsuario` (upsert em `user_approval_limits`, erro só no console).
  - `services/conta.ts`: `salvarEdicaoUsuario` passa a receber `alcada` e chamar `salvarAlcadaDoUsuario` na etapa 4, removendo o gancho temporário `gravarAlcada`.
  - `hooks/chaves.ts`, `hooks/useCargos.ts`, `hooks/useAlcadas.ts`, `hooks/useUsuarios.ts`: chaves `['usuarios', 'cargos']`, `['usuarios', 'niveis-de-alcada']` e `['usuarios', 'alcadas']`; editar/excluir cargo invalida `cargos` e `lista`; salvar níveis invalida `niveis-de-alcada` e `alcadas`; salvar edição de usuário invalida também `alcadas`.
- **`src/components/UserManagement.tsx`:** migrado para os novos hooks e funções puras; nenhuma chamada direta ao Supabase resta na tela.

**Verificação:**
- `npx tsc --noEmit -p tsconfig.app.json`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint src/modules/usuarios src/components/UserManagement.tsx`: 0 erros e 0 warnings.
- `npm test`: 299 arquivos, 3698 testes passando (8 novos nesta issue).
- `npm run build`: build limpo, `UserManagement` segue em chunk sob demanda.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`):
  - Aba "Cargos e Permissões": cargos carregados (sistema primeiro, depois nome); criado, editado e excluído cargo temporário `Teste Issue 08` com atualização imediata em tela.
  - Painel "Configurar Alçadas": Nível 3 alterado de `100000` para `105000` atualizou ao vivo a alçada de `TESTE Aprovador (alçada 100 mil)` para `Até R$ 105.000` sem recarregar; restaurado em seguida para `100000`.
  - Troca de cargo e alçada: `Teste Só Ver Calendário` (`teste.calendario.ver@flowlab.test`) alterado para `Operador` + Nível 2 personalizado `R$ 15.000` (`can_approve = true`); ao entrar de novo com ele, recebeu as permissões de `Operador` no menu e abriu `/quotations` com `effective_max_amount: 15000` e botão `Aprovar Cotação` habilitado em `COT-TESTE-C3` (`R$ 12.000,00`); restaurado ao estado original (`Teste - Só ver Calendário` e sem alçada) ao final.
