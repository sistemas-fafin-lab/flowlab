# Integração LabPoints: criar conta junto com o "Novo Usuário"

Quem tem `canManageUsers` cadastra o colaborador em **Usuários > Novo Usuário**. Com **Criar também no LabPoints** marcado (padrão), o FlowLab cria a conta no LabPoints com o **mesmo e-mail e a mesma senha temporária**. A pessoa recebe **um e-mail só**, o `welcome_new_user`, com o bloco do LabPoints. No primeiro login, cada sistema pede uma senha nova.

O LabPoints não tem mais tela de auto-cadastro, e esta passa a ser a única forma de nascer uma conta lá **depois que o cadastro público for desligado no painel do Supabase do LabPoints** (passo manual, não versionado: até lá a API de cadastro do Supabase continua aberta). O contrato do outro lado e as pendências conhecidas estão em `labpoints/docs/INTEGRACAO_FLOWLAB.md`.

Código: `api/_lib/createUser.ts` (orquestração), `api/_lib/labpoints/cliente.ts` (HTTP), `api/_lib/labpoints/blocoEmail.ts` (bloco do e-mail), `api/_lib/tempPassword.ts` (senha), `src/components/NewUserForm.tsx` e `NewUserLabpointsSection.tsx` (tela).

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

## Se o LabPoints falhar depois da conta do Flow

A conta do Flow **fica** (resposta `201` com `labpoints.status` diferente de `criado` e um aviso), e o e-mail sai **sem** o bloco do LabPoints. O modal mostra o motivo e **Tentar o LabPoints de novo** (`modo: 'somente_labpoints'`):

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
