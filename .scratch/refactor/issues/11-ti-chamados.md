# 11: TI: chamados

**What to build:** o Kanban, a lista de chamados, a resolução e a promoção de chamado a projeto deixam de consultar o banco direto. Arrastar um card entre colunas continua atualizando o status na hora.

**Blocked by:** 01, 09, 10

**Status:** ready-for-agent

- [ ] Nenhuma tela da área chama o banco direto; as consultas saem por hooks do react-query (padrão da ADR 0002), com as chaves de cache e a invalidação depois de gravar.
- [ ] Regra que estava dentro da tela vira função pura com teste; sem teste que só confira a sequência de chamadas ao Supabase.
- [ ] A conversa do solicitante (`ITRequestManagement`, leitura e envio em `it_task_comments`) usa a chave de comentários da issue 10 (`['ti', 'chamado', chamadoId, 'comentarios']`), para o que um lado grava aparecer no outro. Projetos e sprints vêm das chaves da issue 09.
- [ ] Roteiro: abrir chamado, arrastar no Kanban, resolver e promover a projeto.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
