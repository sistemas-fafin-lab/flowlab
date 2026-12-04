# 37 — Google Workspace

**What to build:**
- **Agenda:** a pauta na hora real da reunião e o "fora do escritório" como ausência.
- **Anotações do Meet:** viram reuniões analisadas.
- **Gmail:** os e-mails para a TI viram chamados.
- **Reunião com Meet:** pedida pelo WhatsApp e pelo chat.

Tudo pela conta fixa da TI (`ti@laboratoriolab.com.br`), com uma conta de serviço.

Escolhas do usuário:
- **24/Nov:** "Google Agenda, Anotações do Meet (Drive), Gmail" e "Conta de serviço".
- **01/Dez:**
  - a conta fixa é `ti@laboratoriolab.com.br`, que organiza as reuniões e é a caixa dos chamados;
  - o e-mail de cada membro no FlowLab é diferente do Google.

Plano: §2 (D51 a D55) e §11.15.

**Blocked by:** 32 (o relógio da VPS chama a parte do Google a cada 10 min).

**Status:** done no código (01/Dez/2026). Falta configurar o Google, aplicar a migration, publicar, ligar e conferir.

- [x] **Conexão** (`google/cliente.ts`): conta de serviço com delegação, token assinado no servidor, erro em Configurações e na saúde das integrações.
- [x] **Agenda** (`google/agenda.ts`): a hora real da pauta e o "fora do escritório" como ausência, sem mexer na marcada à mão.
- [x] **Anotações do Meet** (`google/notas.ts`): as "Anotações do Gemini" dos eventos da conta fixa viram reuniões; uma é analisada por volta do relógio.
- [x] **Gmail** (`google/gmail.ts`):
  - o e-mail vira chamado, com resposta automática e o rótulo "EVA";
  - a resposta no mesmo assunto vira comentário;
  - resposta automática, lista e fora do domínio ficam de fora.
- [x] **Reunião com Meet** (`google/reuniao.ts`): pelo WhatsApp, com SIM, e pelo chat, com o cartão.
- [x] **Telas:**
  - o cartão Google Workspace em Configurações: teste, chaves, nome da reunião, solicitante padrão e últimos e-mails;
  - o e-mail do Google na aba Membros;
  - o selo "por e-mail" nos chamados.
- [ ] Configurar o Google (passo a passo abaixo).
- [ ] Aplicar `20261201162300_eva_google_workspace.sql` no projeto do app.
- [ ] Preencher o e-mail do Google de cada membro, testar a conexão, pôr o nome da reunião e ligar as chaves.
- [ ] Conferir:
  - um "fora do escritório" de teste;
  - um e-mail de teste para a conta fixa;
  - uma reunião com "Anotações do Gemini";
  - "marca uma reunião comigo amanhã às 10h" pelo WhatsApp.

## Passo a passo do Google (uma vez, com um super administrador do Workspace)

1. **Projeto no Google Cloud** (console.cloud.google.com), entrando com uma conta do Workspace:
   - crie um projeto, por exemplo "EVA FlowLab";
   - em **APIs e serviços → Biblioteca**, ative **Google Calendar API**, **Google Drive API** e **Gmail API**.
2. **Conta de serviço** (IAM e administrador → Contas de serviço → Criar):
   - nome "eva-flowlab", sem papéis no projeto;
   - em **Chaves → Adicionar chave → JSON**, baixe o arquivo. Ele é a senha da EVA: não mande por e-mail nem por chat;
   - anote o **ID do cliente** (o número em "Detalhes" da conta de serviço).
   - Se a criação de chave estiver bloqueada pela política da organização (`iam.disableServiceAccountKeyCreation`), o administrador libera para esse projeto.
3. **Delegação em todo o domínio** (admin.google.com, com o super administrador):
   - em **Segurança → Acesso e controle de dados → Controles de API → Gerenciar a delegação em todo o domínio → Adicionar novo**;
   - **ID do cliente:** o da conta de serviço;
   - **Escopos** (separados por vírgula):
     `https://www.googleapis.com/auth/calendar.events,https://www.googleapis.com/auth/drive.readonly,https://www.googleapis.com/auth/gmail.modify`
   - Pode levar alguns minutos para valer.
4. **Vercel** (projeto do FlowLab → Settings → Environment Variables, em Production):
   - `GOOGLE_SA_CLIENT_EMAIL`: o `client_email` do JSON;
   - `GOOGLE_SA_PRIVATE_KEY`: o `private_key` do JSON, inteiro, com o `-----BEGIN PRIVATE KEY-----` e os `\n` como estão;
   - `GOOGLE_EVA_CONTA`: `ti@laboratoriolab.com.br`.
   - Depois, um novo deploy (Redeploy) para as variáveis valerem.
5. **Anotações do Gemini:** a conta fixa precisa de uma licença com o "Anotações do Gemini" ("Take notes for me"). Nas reuniões que ela organiza, ligue as anotações (no Meet ou na configuração da Agenda). O documento é anexado ao evento sozinho.

**Sobre a segurança:**
- A delegação em todo o domínio deixa a conta de serviço ler a agenda, o Drive e o Gmail de qualquer pessoa do domínio. O código só usa a conta fixa, e o "fora do escritório" de quem está na aba Membros.
- Por isso, a chave fica só na Vercel. Se vazar, apague a chave no Google Cloud (Contas de serviço → Chaves) e gere outra.

## Comments

**01/Dez/2026 — implementado no código.**
- **Testes:**
  - `domain/google.test.ts`: o "fora do escritório" (o dia das 9h às 17h, a ausência à mão, a que sumiu), a reunião de hoje pelo título, as anotações anexadas, a leitura do e-mail (texto, HTML, histórico citado, automático) e o pedido de reunião;
  - `google/cliente.test.ts`: o JWT assinado (conferido com a chave pública), o token guardado e os erros do Google;
  - `google/agenda.test.ts`, `notas.test.ts`, `gmail.test.ts` e `rodar.test.ts`, com um banco em memória e um Google falso;
  - `comandos.test.ts`, `chat.test.ts`, `pauta.test.ts` e `saude.test.ts`: a reunião pelo WhatsApp com SIM, o cartão do chat, a pauta pela hora da agenda e o aviso `google_erro`.
- **Na tela:** os cartões de Configurações e do chat, num harness com dados fictícios, nos temas claro e escuro e em 390 px.
- **Com a IA real, dados fictícios** (Claude e Gemini): as 7 frases de reunião e de lembrete saíram certas, com dia e hora contados a partir da mensagem.
