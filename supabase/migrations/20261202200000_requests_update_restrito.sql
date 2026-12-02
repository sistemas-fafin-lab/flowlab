-- ═══════════════════════════════════════════════════════════════════════════════
-- Solicitações: só quem vê a solicitação a altera, e a justificativa não muda depois
-- Migration: 20261202200000_requests_update_restrito.sql
--
-- Auditoria de segurança de 02/12/2026, S-09. A policy "Allow authenticated users to
-- update requests" (20250610200221_nameless_dawn.sql) é USING (true) WITH CHECK (true):
-- qualquer usuário logado reescrevia qualquer solicitação, inclusive a justificativa
-- (reason), que a tela exibe como HTML para aprovadores e administradores. O front
-- passou a escapar esse HTML (src/utils/textoFormatado.ts); aqui o banco deixa de
-- aceitar a escrita.
--
-- 1. UPDATE só nas solicitações que a pessoa vê na tela (canSeeRequest em
--    src/utils/requestActions.ts): quem tem canApproveRequests, quem é do mesmo setor,
--    o aprovador da SC e quem a criou.
-- 2. Gatilho requests_proteger_conteudo: depois de criada, o client não muda reason,
--    requested_by, requested_by_user_id, department nem request_date. A tela nunca
--    edita esses campos; a API (service_role) e as RPCs SECURITY DEFINER não são
--    afetadas, no mesmo padrão de requests_proteger_aprovador e
--    requests_proteger_decisao_sc.
--
-- Fora do escopo: SELECT continua aberto a todo usuário logado (a lista filtra no
-- front), e mudar o status de SM/SA ainda não exige canApproveRequests no banco.
--
-- Verificação: supabase/scripts/verificar_requests_update_restrito.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP POLICY IF EXISTS "Allow authenticated users to update requests" ON public.requests;
DROP POLICY IF EXISTS requests_update_quem_ve ON public.requests;
CREATE POLICY requests_update_quem_ve ON public.requests
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canApproveRequests'))
    OR approver_id = (SELECT auth.uid())
    OR requested_by_user_id = (SELECT auth.uid())
    OR department = (SELECT up.department FROM public.user_profiles up WHERE up.id = (SELECT auth.uid()))
  )
  WITH CHECK (
    (SELECT public.current_user_has_permission('canApproveRequests'))
    OR approver_id = (SELECT auth.uid())
    OR requested_by_user_id = (SELECT auth.uid())
    OR department = (SELECT up.department FROM public.user_profiles up WHERE up.id = (SELECT auth.uid()))
  );

CREATE OR REPLACE FUNCTION public.requests_proteger_conteudo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.reason IS DISTINCT FROM OLD.reason
          OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
          OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id
          OR NEW.department IS DISTINCT FROM OLD.department
          OR NEW.request_date IS DISTINCT FROM OLD.request_date) THEN
    RAISE EXCEPTION 'A justificativa, o solicitante, o setor e a data da solicitação não podem ser alterados.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_requests_proteger_conteudo ON public.requests;
CREATE TRIGGER trigger_requests_proteger_conteudo
  BEFORE UPDATE ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.requests_proteger_conteudo();

COMMIT;
