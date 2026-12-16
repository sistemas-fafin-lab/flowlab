-- ═══════════════════════════════════════════════════════════════════════════════
-- TI — leitura dos chamados no banco e exclusão de anexos (issues 33 e 34)
-- Migration: 20261216170000_it_chamados_leitura_e_anexos.sql
--
-- Levantamento de 16/12/2026 em produção (.scratch/refactor/issues/33 e 34):
--   • it_task_comments_select e it_task_attachments_select eram USING (true): qualquer
--     logado lia, pela API, os comentários dos chamados de Novo Colaborador (10 citam
--     "senha"), que a regra do chamado esconde.
--   • it_requests_select liberava todos os outros chamados, inclusive as tarefas internas
--     do Kanban, para qualquer logado; o filtro "meus chamados" só existia na tela. E
--     liberava Novo Colaborador para quem é do departamento TI ou do cargo "Desenvolvedor"
--     pelo nome (2 Solicitantes do departamento TI, sem canManageIT, liam as senhas).
--   • it_attachments_delete deixava qualquer logado apagar qualquer arquivo do bucket.
--   • O gestor de TI via o botão de apagar anexo de outra pessoa, mas o registro só podia
--     ser apagado por quem enviou: o arquivo sumia e o registro ficava com link quebrado.
--
-- O que muda (decisões do usuário em 16/12):
--   1. it_requests: quem abriu; canManageIT; e, fora de Novo Colaborador, quem tem um
--      papel da EVA (ti_agente_pode, que respeita ti_agente_papeis). Novo Colaborador fica
--      só para quem abriu e canManageIT. Saem os atalhos por departamento e nome de cargo
--      (desde 20261015180000 as permissões vêm só das chaves do cargo).
--   2. Comentários e anexos herdam a leitura do chamado (EXISTS sobre it_requests, que
--      roda com a RLS de quem consulta).
--   3. Anexos: quem enviou ou canManageIT apaga o registro e o arquivo. Sai
--      it_attachments_delete; a exclusão no bucket passa a ser da própria pasta ou de quem
--      tem canManageIT.
--
-- Fica para depois (decisão do usuário): fechar o bucket público (URLs assinadas).
--
-- Quem não muda: o servidor (EVA do WhatsApp, Lab Brain) usa a service role, e as RPCs da
-- EVA são SECURITY DEFINER. Hoje todo cargo com chave da EVA também tem canManageIT.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.ti_agente_pode(text)') IS NULL THEN
    RAISE EXCEPTION 'Aplique antes 20261015160000_eva_papeis_por_pessoa.sql (ti_agente_pode).';
  END IF;
END;
$$;

-- ─── 1. Chamados ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS it_requests_select ON public.it_requests;
CREATE POLICY it_requests_select ON public.it_requests
  FOR SELECT TO authenticated
  USING (
    requested_by = (SELECT auth.uid())
    OR (SELECT public.current_user_has_permission('canManageIT'))
    OR (
      request_type::text <> 'novo_colaborador'
      AND (
        (SELECT public.ti_agente_pode('canManageAgenteTI'))
        OR (SELECT public.ti_agente_pode('canApproveAgenteTI'))
        OR (SELECT public.ti_agente_pode('canConfigureAgenteTI'))
      )
    )
  );

COMMENT ON POLICY it_requests_select ON public.it_requests IS
  'Quem abriu, canManageIT e, fora de Novo Colaborador, quem tem papel na EVA (20261216170000).';

-- ─── 2. Comentários e anexos herdam o chamado ─────────────────────────────────
DROP POLICY IF EXISTS it_task_comments_select ON public.it_task_comments;
CREATE POLICY it_task_comments_select ON public.it_task_comments
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.it_requests r WHERE r.id = it_task_comments.task_id));

COMMENT ON POLICY it_task_comments_select ON public.it_task_comments IS
  'Lê o comentário quem lê o chamado (it_requests_select), 20261216170000.';

DROP POLICY IF EXISTS it_task_attachments_select ON public.it_task_attachments;
CREATE POLICY it_task_attachments_select ON public.it_task_attachments
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.it_requests r WHERE r.id = it_task_attachments.task_id));

COMMENT ON POLICY it_task_attachments_select ON public.it_task_attachments IS
  'Lê o registro do anexo quem lê o chamado (it_requests_select), 20261216170000.';

-- ─── 3. Exclusão de anexos ────────────────────────────────────────────────────
DROP POLICY IF EXISTS it_task_attachments_delete_own ON public.it_task_attachments;
CREATE POLICY it_task_attachments_delete_own ON public.it_task_attachments
  FOR DELETE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT public.current_user_has_permission('canManageIT'))
  );

COMMENT ON POLICY it_task_attachments_delete_own ON public.it_task_attachments IS
  'Apaga quem enviou ou canManageIT (20261216170000).';

DROP POLICY IF EXISTS it_attachments_delete ON storage.objects;

DROP POLICY IF EXISTS it_attachments_storage_delete ON storage.objects;
CREATE POLICY it_attachments_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'it-attachments'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR (SELECT public.current_user_has_permission('canManageIT'))
    )
  );

COMMIT;
