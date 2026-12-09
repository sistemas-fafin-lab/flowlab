# 04: Templates de notificação

**What to build:** o painel administrativo de notificações e o gerenciador de templates
deixam de consultar o banco direto e passam a usar os mesmos hooks. Ao criar, renomear ou
excluir um template no gerenciador e fechá-lo, o painel já mostra a lista atualizada.
Hoje ela só atualiza recarregando a página.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Hook dos templates de notificação: listar (a lista completa para o gerenciador e a
      resumida para o painel saem da mesma busca, ou de chaves que a gravação invalida
      juntas), criar, editar e excluir; gravar invalida a lista.
- [ ] Hooks do painel para os usuários (destinatários) e para as últimas notificações
      enviadas (as 10 mais recentes, como hoje).
- [ ] Nem o painel nem o gerenciador chamam o banco direto.
- [ ] Conferir: criar um template, fechar o gerenciador e ver o template novo na lista do
      painel, sem recarregar.
- [ ] Mudança visível registrada no PR: a lista do painel passa a atualizar sozinha depois
      de editar templates.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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
