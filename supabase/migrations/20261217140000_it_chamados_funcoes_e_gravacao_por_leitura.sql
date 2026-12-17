-- ═══════════════════════════════════════════════════════════════════════════════
-- TI — funções abertas sem login e comentário/anexo em chamado que a pessoa não lê
-- Migration: 20261217140000_it_chamados_funcoes_e_gravacao_por_leitura.sql
-- Complementa 20261216170000_it_chamados_leitura_e_anexos.sql (issues 33 e 34): as duas
-- vão juntas para produção, nesta ordem.
--
-- Levantamento de 17/12/2026 em produção (.scratch/refactor/issues/33 e 34):
--   • get_it_project_dashboard_metrics(uuid) e get_it_request_tags() são SECURITY DEFINER
--     e o EXECUTE do PUBLIC nunca foi revogado: rodam até sem login (anon), passando por
--     cima da RLS de it_requests. A primeira devolve nome, descrição, sprints e contagens
--     de um projeto (pede o UUID dele); a segunda, as tags de todos os chamados (nenhuma
--     tela usa).
--   • it_task_comments_insert e it_task_attachments_insert conferem só o autor: depois de
--     20261216170000, quem não lê um chamado ainda comentava nele ou registrava anexo
--     pela API, sabendo o id.
--
-- O que muda:
--   1. As duas funções passam a rodar com a RLS de quem chama (SECURITY INVOKER) e só para
--      quem está logado. Para quem tem canManageIT (o painel de projetos exige) o resultado
--      é o mesmo: it_projects e it_sprints já são legíveis por todos, e essas pessoas leem
--      todos os chamados. O corpo não é reescrito (no teste ele tem quebras \r\n).
--   2. Comentar e registrar anexo exigem ler o chamado (EXISTS sobre it_requests, com a RLS
--      de quem grava). O servidor (EVA, Lab Brain, Gmail) usa a service role e não muda.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Funções que liam chamados por cima da RLS ─────────────────────────────
ALTER FUNCTION public.get_it_project_dashboard_metrics(uuid) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.get_it_project_dashboard_metrics(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_it_project_dashboard_metrics(uuid) TO authenticated;

ALTER FUNCTION public.get_it_request_tags() SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.get_it_request_tags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_it_request_tags() TO authenticated;

-- ─── 2. Comentário e anexo só em chamado que a pessoa lê ─────────────────────
DROP POLICY IF EXISTS it_task_comments_insert ON public.it_task_comments;
CREATE POLICY it_task_comments_insert ON public.it_task_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.it_requests r WHERE r.id = it_task_comments.task_id)
  );

COMMENT ON POLICY it_task_comments_insert ON public.it_task_comments IS
  'Comenta em nome próprio quem lê o chamado (it_requests_select), 20261217140000.';

DROP POLICY IF EXISTS it_task_attachments_insert ON public.it_task_attachments;
CREATE POLICY it_task_attachments_insert ON public.it_task_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.it_requests r WHERE r.id = it_task_attachments.task_id)
  );

COMMENT ON POLICY it_task_attachments_insert ON public.it_task_attachments IS
  'Registra anexo em nome próprio quem lê o chamado (it_requests_select), 20261217140000.';

COMMIT;
