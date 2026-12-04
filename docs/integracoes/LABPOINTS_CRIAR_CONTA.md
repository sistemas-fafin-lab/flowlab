# Integração LabPoints: criar conta junto com o "Novo Usuário"

Quem tem `canManageUsers` cadastra o colaborador em **Usuários > Novo Usuário**. Com **Criar também no LabPoints** marcado (padrão), o FlowLab cria a conta no LabPoints com o **mesmo e-mail e a mesma senha temporária**. A pessoa recebe **um e-mail só**, o `welcome_new_user`, com o bloco do LabPoints. No primeiro login, cada sistema pede uma senha nova.

O LabPoints não tem mais tela de auto-cadastro, e esta passa a ser a única forma de nascer uma conta lá **depois que o cadastro público for desligado no painel do Supabase do LabPoints** (passo manual, não versionado: até lá a API de cadastro do Supabase continua aberta). O contrato do outro lado e as pendências conhecidas estão em `labpoints/docs/INTEGRACAO_FLOWLAB.md`.

Código: `api/_lib/createUser.ts` (orquestração), `api/_lib/consultaAcessos.ts` (busca "já existe?"), `api/_lib/labpoints/cliente.ts` (HTTP), `api/_lib/labpoints/blocoEmail.ts` (bloco do e-mail), `api/_lib/tempPassword.ts` (senha), `src/components/NewUserForm.tsx` com `NewUserFlowSection`, `NewUserLabpointsSection` e `NewUserAplisSection` (tela), `src/utils/acessosUsuario.ts` (o que a tela diz de cada sistema).

## Variáveis de ambiente (servidor)

| Variável | Para quê |
| --- | --- |
| `LABPOINTS_API_URL` | URL da Edge Function `create-account` do LabPoints. Só `https` (`http` só em `localhost`). |
| `LABPOINTS_API_KEY` | Segredo compartilhado, enviado em `Authorization: Bearer`. Igual ao secret `FLOWLAB_INTEGRATION_KEY` do LabPoints, com 32 caracteres ou mais. |
| `LABPOINTS_APP_URL` | Opcional. URL pública do LabPoints no e-mail. Padrão `https://labpoints.vercel.app`. |

Sem `LABPOINTS_API_URL` ou `LABPOINTS_API_KEY`, o modal desmarca e desabilita a opção ("não configurada neste ambiente") e o cadastro segue só no Flow. Trocar a chave = mudar a variável na Vercel e o secret no LabPoints.

## Ordem do cadastro (`modo: 'criar'` com `labpoints: { department }`)

1. Valida a entrada e o CPF. Com `labpoints`, **consulta o LabPoints** e confere se o setor escolhido existe lá. LabPoints fora do ar ou setor inválido recusam o cadastro inteiro: **nada é criado**.
2. Cria a conta e o perfil no Flow, com a senha temporária.
3. Cria a conta no LabPoints com o mesmo e-mail e a mesma senha.
4. Envia o `welcome_new_user`. A variável `labpoints_bloco` só vai preenchida se o passo 3 deu certo.
5. apLIS, se pedido (inalterado).

O **setor do LabPoints é escolhido à parte**, num select alimentado pelo próprio LabPoints (modo `setores_labpoints`). O Flow só envia um valor que existe lá, e o setor do Flow não é traduzido. A tela sugere o setor quando o nome casa (`Área técnica` → `area_tecnica`); Comercial, Marketing, Diretoria, Biologia Molecular e Equipe Médica não existem no LabPoints e ficam para a pessoa escolher.

## Onde criar: Flow, apLIS e LabPoints, em qualquer combinação

O modal tem três cartões: **Criar conta no Flow**, **Criar também no LabPoints** e **Criar também no apLIS**. Cada um pode ser marcado ou não, sozinho ou junto com os outros (pelo menos um). Padrão: Flow e LabPoints marcados, apLIS desmarcado.

| Marcado | Modo | O que acontece |
| --- | --- | --- |
| Flow (com ou sem os outros) | `criar` | Fluxo de sempre (seção "Ordem do cadastro"). |
| Só LabPoints e/ou apLIS | `acessos` | **Não cria conta no Flow.** Serve para quem já tem conta no Flow e para quem não tem nenhuma. |

No modo `acessos`:

- **Quem é a pessoa.** Se já há conta no Flow com o e-mail, o CPF dela **precisa ser informado e conferir** (evita um e-mail digitado errado cair em outra pessoa) e o nome vem da conta do Flow. Se não há, o CPF é opcional e vale o nome digitado. CPF que já é de outra conta do Flow, ou conta do Flow removida: `409`, nada é criado.
- **Tudo que dá para conferir sem gravar vem antes** (formato, modelo do apLIS, setor e e-mail no LabPoints, duplicados). Qualquer recusa deixa **tudo como estava**.
- Depois cria o LabPoints (senha temporária **nova**, e-mail `labpoints_access`) e, por último, o apLIS (irreversível). Cada um é independente: se um falha o outro segue, e a resposta traz o desfecho de cada. `201` se algo foi criado; sem nada criado, o status e a mensagem são os da primeira falha.
- Não sai o e-mail `welcome_new_user` (não há conta nova no Flow). A senha inicial do apLIS segue como sempre: a digitada na tela.

## A busca "esta pessoa já existe?" (modo `consultar`)

Só leitura, sem criar nada. A tela chama sozinha, um instante depois de parar de digitar, quando há e-mail válido (e CPF válido ou vazio). Mostra um selo em cada cartão e trava o "criar" de quem já existe.

| Sistema | Busca por | O que volta | Limite |
| --- | --- | --- | --- |
| Flow | e-mail e CPF (`user_profiles`) | nome e e-mail da conta, se está desativada ou removida, e conflito entre CPF e e-mail | — |
| apLIS | login, CPF, e-mail e nome (`autusuario`, no backup) | login, nome, se está inativo e **por que casou**. Nunca e-mail nem CPF | O backup atrasa cerca de 1 dia: quem foi criado hoje ainda não aparece |
| LabPoints | e-mail (lá não há CPF) | se existe e o setor | Exige a função `create-account` do LabPoints publicada com a ação `lookup` |

No apLIS, **forte** é o mesmo login ou o mesmo CPF de um usuário **ativo**: trava o "criar" e o servidor recusa (`409`). **Fraco** é só e-mail, nome ou CPF de inativo: a tela avisa "Possível duplicado" e deixa criar, porque e-mail compartilhado (recepção, por exemplo) e homônimos existem.

Um sistema que não responde aparece como "Não conferido" e **não trava nada**: a consulta ajuda a decidir, mas quem manda é o servidor, que confere tudo de novo ao cadastrar. Isso vale também para o modo `criar`, que agora recusa antes de criar a conta do Flow se o e-mail já tem conta no LabPoints ou se o CPF já é de usuário ativo do apLIS.

Publicar o FlowLab **antes** da função nova do LabPoints não quebra o cadastro: a consulta falha com "Publique de novo a função create-account", nada é criado por engano (a função antiga recusa o pedido por falta de nome) e a criação continua protegida pelo `409` dela.

## Se o LabPoints falhar depois da conta do Flow

A conta do Flow **fica** (resposta `201` com `labpoints.status` diferente de `criado` e um aviso), e o e-mail sai **sem** o bloco do LabPoints. O modal mostra o motivo e **Tentar o LabPoints de novo** (`modo: 'somente_labpoints'`; quando o cadastro foi sem conta nova no Flow, repete pelo modo `acessos`, que não exige conta lá):

- exige conta do Flow com o mesmo e-mail e CPF;
- gera uma **nova** senha temporária (a do Flow só existe no e-mail original) e manda o template `labpoints_access`;
- nunca sobrescreve: se a conta já existir no LabPoints, responde `409` e nada muda lá.

| `labpoints.status` | Significado | Repetir? |
| --- | --- | --- |
| `criado` | Conta criada | — |
| `ja_existe` | Já havia conta com este e-mail; nada foi alterado | Não (usar o Admin do LabPoints) |
| `setor_invalido` / `recusado` | O LabPoints recusou os dados | Sim |
| `indisponivel` | Fora do ar, chave recusada ou erro conhecido; nada foi criado | Sim |
| `incerto` | Sem resposta confiável: a conta **pode** ter sido criada | Sim (se existir, o LabPoints recusa sem alterar) |
| `nao_configurado` | Variáveis ausentes | Sim, depois de configurar |

## E-mail

- `welcome_new_user` recebe `{{labpoints_bloco}}` (migration `20261204130000_welcome_labpoints.sql`, que insere o placeholder sem sobrescrever o template). **Aplique a migration antes de usar**, senão o e-mail sai sem o bloco mesmo com a conta criada.
- `labpoints_access` é o e-mail curto do modo `somente_labpoints`.
- O e-mail do FlowLab não acompanha o do LabPoints: se o e-mail do Flow for trocado depois (`change_user_email`), troque também no LabPoints (Admin > Usuários).

## Segurança

- O segredo só existe no servidor. A tela não fala com o LabPoints: ela usa `/api/users/create` (autorizado por `canManageUsers`), inclusive para listar os setores.
- A senha vai ao LabPoints por HTTPS, só no corpo do `POST`. Não aparece em log, mensagem de erro nem resposta da API.
- O LabPoints cria toda conta como `colaborador`; o papel nunca vem do Flow.
