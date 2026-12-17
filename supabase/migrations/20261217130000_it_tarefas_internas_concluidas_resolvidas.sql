-- Tarefas internas da TI paradas em "Concluído" com o status aberto (issue 35).
--
-- O menu de coluna do drawer e o KanbanPromoteModal gravavam só kanban_status = 'done'; o
-- arrastar grava também status = 'resolved'. Assim ficaram tarefas internas (is_internal) em
-- "Concluído" com status pending/in_progress. As telas agora usam a mesma regra do arrastar;
-- aqui as que já estão nesse estado viram 'resolved'.
--
-- Contagem em 16/12/2026 (produção, só leitura): 41 tarefas. Confira de novo antes de aplicar:
--   SELECT status, count(*) FROM it_requests
--    WHERE is_internal AND kanban_status = 'done' AND NOT kanban_hidden
--      AND status IN ('pending', 'in_progress') GROUP BY 1;
--
-- Sem mexer na ordem do quadro: o Kanban ordena por updated_at, e o gatilho dele levaria essas
-- tarefas para o topo de "Concluído". Os dois gatilhos de linha ficam desligados só durante o
-- UPDATE; resolved_at recebe o updated_at (a última mudança, quando a tarefa foi para
-- "Concluído") e resolved_by fica como está (vazio), porque não se sabe quem concluiu. Tarefa interna não
-- pede texto de resolução, então o gatilho de resolução não teria nada a barrar.
-- Chamados externos (is_internal = false) e tarefas canceladas não entram.

BEGIN;

ALTER TABLE public.it_requests DISABLE TRIGGER trg_it_requests_updated_at;
ALTER TABLE public.it_requests DISABLE TRIGGER trg_it_requests_exigir_resolucao;

DO $$
DECLARE
  v_qtd integer;
BEGIN
  UPDATE public.it_requests
     SET status      = 'resolved',
         resolved_at = COALESCE(resolved_at, updated_at)
   WHERE is_internal
     AND kanban_status = 'done'
     AND NOT kanban_hidden
     AND status IN ('pending', 'in_progress');

  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  RAISE NOTICE 'Tarefas internas em "Concluído" marcadas como resolvidas: %', v_qtd;
END;
$$;

ALTER TABLE public.it_requests ENABLE TRIGGER trg_it_requests_exigir_resolucao;
ALTER TABLE public.it_requests ENABLE TRIGGER trg_it_requests_updated_at;

COMMIT;
