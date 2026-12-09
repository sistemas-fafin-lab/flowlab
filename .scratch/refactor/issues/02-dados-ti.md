# 02 — Dados de TI fora das telas

**What to build:** as telas legadas de TI deixam de chamar o Supabase direto. As
consultas vão para hooks ou serviços no padrão escolhido na issue 01. O que a tela mostra
e as permissões não mudam.

Arquivos (chamadas ao banco): `components/IT/ITTaskDrawer.tsx` (19),
`ITKanbanBoard.tsx` (11), `ITRequestManagement.tsx` (10), `ITProjectManager.tsx` (8),
`KanbanPromoteModal.tsx` (6), `ITResolucaoModal.tsx` (3) e
`pages/IT/ITProjectMindMap.tsx` (5).

Plano: §3 (linha TI), §4.

**Blocked by:** 01

**Status:** needs-triage

- [ ] Agrupar as consultas por tabela (`it_requests`, `it_projects`, `it_sprints`...) e ver quais se repetem entre as telas.
- [ ] Decidir se os hooks ficam em `src/hooks/` ou se nasce `src/modules/ti/` (a EVA em `modules/eva` já lê as mesmas tabelas: reaproveitar o que der).
- [ ] Levar as consultas para os hooks/serviços; regra pura que sair junto ganha teste.
- [ ] Nenhum `.tsx` de TI com `.from(` (`grep -rE "\.from\(['\"]" src/components/IT src/pages/IT`).
- [ ] Verificação do PLANO §4, abrindo Hub, Chamados, Kanban (arrastar card), Projetos e Mind Map.

## Comments
