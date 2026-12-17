# 04: Templates de notificação

**What to build:** o painel administrativo de notificações e o gerenciador de templates
deixam de consultar o banco direto e passam a usar os mesmos hooks. Ao criar, renomear ou
excluir um template no gerenciador e fechá-lo, o painel já mostra a lista atualizada.
Hoje ela só atualiza recarregando a página.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 09/12/2026; falta ir ao ar)

- [x] Hook dos templates de notificação: listar (a lista completa para o gerenciador e a
      resumida para o painel saem da mesma busca, ou de chaves que a gravação invalida
      juntas), criar, editar e excluir; gravar invalida a lista.
- [x] Hooks do painel para os usuários (destinatários) e para as últimas notificações
      enviadas (as 10 mais recentes, como hoje).
- [x] Nem o painel nem o gerenciador chamam o banco direto.
- [x] Conferir: criar um template, fechar o gerenciador e ver o template novo na lista do
      painel, sem recarregar.
- [x] Mudança visível registrada no PR: a lista do painel passa a atualizar sozinha depois
      de editar templates.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Como está hoje**
- O gerenciador de templates só abre de dentro do painel de notificações. Ele lista todos
  os campos, cria, edita (slug, nome, assunto e corpo) e exclui.
- O painel carrega três coisas, cada uma com seu carregando: os templates (id, slug, nome
  e assunto), os usuários (id, nome e e-mail) e as 10 últimas notificações enviadas.
- Ao fechar o gerenciador, o painel não busca os templates de novo. Um template novo ou
  renomeado não aparece até recarregar a página.
- Os templates também são lidos no servidor, pela função de e-mail da API, para montar os
  e-mails. Essa leitura não muda.

**Permissões**
- A rota do painel exige `canManageUsers`. Dentro dele, o que é de administrador de
  templates depende de `canManageEmailTemplates`.
- No banco de teste, a leitura dos templates é liberada para qualquer usuário logado, e
  criar, editar e excluir exigem `canManageEmailTemplates`
  (`current_user_has_permission`). A UI e o banco concordam.
- O painel confere a chave com `.includes` em vez do `hasPermission` que a documentação
  pede. Hoje dá no mesmo; trocar para `hasPermission` é opcional e não muda
  comportamento.

## Comments

**09/Dez/2026 — feito.**
- Módulo `src/modules/notificacoes`. Hooks em `hooks/useTemplatesDeNotificacao.ts`
  (`useTemplatesDeNotificacao`, `useCriar…`, `useEditar…`, `useExcluirTemplateDeNotificacao`) e
  `hooks/usePainelDeNotificacoes.ts` (`useDestinatarios`, `useUltimasNotificacoesEnviadas`, as 10 mais
  recentes). Chaves `['notificacoes', 'templates']`, `['notificacoes', 'destinatarios']` e
  `['notificacoes', 'ultimas-enviadas']`. O gerenciador e o painel leem **a mesma busca** de templates
  (todos os campos); criar, editar e excluir a invalidam.
- Regra pura com teste em `domain/templates.ts` (4 testes): `templateEscolhido` reproduz a escolha
  da primeira carga (o escolhido, senão `system_notification`, senão o primeiro) e passa a valer
  também quando a lista muda.
- O painel e o gerenciador não importam mais o `supabase`. O envio da notificação continua pelo
  `sendNotification` de `useNotificationCenter` (legado, fora desta issue); depois de enviar, o painel
  busca de novo as últimas enviadas, como antes.

**Mudanças visíveis (para o PR):**
- A lista de templates do painel atualiza sozinha depois de criar, renomear ou excluir no
  gerenciador, sem recarregar a página.
- Se o template escolhido no painel for excluído ou mudar de slug, o painel passa para
  `system_notification` ou para o primeiro da lista. Antes ficaria apontando para um slug que não
  existe e mandaria o e-mail com ele.
- "Atualizar" (últimas enviadas e lista do gerenciador) mantém a lista na tela e só gira o ícone;
  antes trocava a lista pelo carregando.
- Padrões do react-query (ADR 0002): as listas buscam de novo ao voltar o foco para a aba; um erro
  ao carregar espera as 3 tentativas antes de aparecer (o aviso do gerenciador demora uns segundos);
  o `console.error` das últimas enviadas saiu.
- O painel passa a trazer o `body_html` dos templates (a mesma busca do gerenciador). Não muda o que
  a tela mostra.

**Verificação:** typecheck com os 25 erros antigos e nenhum novo; lint sem problema nos arquivos
tocados; suíte com 291 arquivos e 3661 testes. No `npm run dev` contra o banco de teste, logado com
permissão de templates: criar "AAA Teste Issue 04" no gerenciador e fechar → o seletor do painel já
mostra o template novo; excluir pelo gerenciador → o painel volta sozinho para "Acesso ao LabPoints"
(o teste não tem `system_notification`); "Atualizar" das últimas enviadas busca de novo; console sem
erros. O template de teste foi apagado (o banco voltou aos 21).
