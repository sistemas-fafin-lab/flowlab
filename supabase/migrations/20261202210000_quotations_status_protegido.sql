-- ═══════════════════════════════════════════════════════════════════════════════
-- Cotações: aprovar, rejeitar e liberar para aprovação só pelas funções de decisão
-- Migration: 20261202210000_quotations_status_protegido.sql
--
-- Auditoria de segurança de 02/12/2026, S-10. A policy de UPDATE de quotations é
-- USING (true) WITH CHECK (true), e nenhum gatilho protegia o status: qualquer usuário
-- logado, sem cargo, punha status = 'approved' em qualquer cotação pela API do
-- Supabase, sem passar por quotation_record_decision (que confere aprovador e alçada).
-- Variantes no mesmo caminho:
--   • a policy "RLS set" (FOR ALL, true) e quotations_delete (true): qualquer um apagava
--     qualquer cotação, em qualquer status;
--   • quotation_approvals aceitava INSERT/UPDATE/DELETE de qualquer um: dava para forjar
--     ou apagar o registro de quem aprovou.
--
-- 1. Gatilho quotations_proteger_status (BEFORE INSERT OR UPDATE): para o client
--    (authenticated/anon), a cotação nasce em draft (ou open/pending, status antigos que
--    a tela lê como rascunho) e só faz as transições de src/modules/quotations/workflow/
--    stateMachine.ts que NÃO são decisão. approved, rejected e awaiting_approval, e
--    sair de approved para outra coisa que não converter/cancelar, ficam para
--    quotation_record_decision, quotation_record_manager_decision e
--    quotation_revert_from_approved (SECURITY DEFINER, current_user ≠ authenticated).
--    API (service_role) e RPCs não são afetadas, como em requests_proteger_decisao_sc.
-- 2. DELETE de quotations só em draft (o front já filtra; deleteQuotation). Sai a
--    policy "RLS set".
-- 3. quotation_approvals: o client não insere nem altera (só as RPCs gravam); apaga só a
--    linha do gestor (level 'manager') de cotação em under_review (clearManagerApproval).
--
-- Fora do escopo: quem pode converter em compra ou cancelar continua sem checagem de
-- permissão no banco; a leitura de cotações segue aberta a todo usuário logado.
--
-- Verificação: supabase/scripts/verificar_quotations_status_protegido.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Status ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.quotations_proteger_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_de text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- 'pending' é o DEFAULT da coluna; 'open' vem do fluxo antigo (useInventory).
    IF NEW.status NOT IN ('draft', 'open', 'pending') THEN
      RAISE EXCEPTION 'A cotação nasce em rascunho; o status % é dado pelo fluxo de aprovação.', NEW.status
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Status antigos lidos como a tela os mostra (mapLegacyStatus em useQuotation.ts).
  v_de := CASE OLD.status
            WHEN 'open' THEN 'draft' WHEN 'pending' THEN 'draft'
            WHEN 'in_progress' THEN 'waiting_responses' WHEN 'completed' THEN 'approved'
            ELSE OLD.status
          END;

  -- Transições que a tela faz direto (stateMachine.ts, menos as de decisão).
  IF (v_de, NEW.status) IN (
        ('draft', 'sent_to_suppliers'), ('draft', 'under_review'), ('draft', 'cancelled'),
        ('sent_to_suppliers', 'waiting_responses'), ('sent_to_suppliers', 'under_review'),
        ('sent_to_suppliers', 'draft'), ('sent_to_suppliers', 'cancelled'),
        ('waiting_responses', 'under_review'), ('waiting_responses', 'sent_to_suppliers'),
        ('waiting_responses', 'cancelled'),
        ('under_review', 'awaiting_manager_approval'), ('under_review', 'waiting_responses'),
        ('under_review', 'cancelled'),
        ('awaiting_manager_approval', 'under_review'), ('awaiting_manager_approval', 'cancelled'),
        ('awaiting_approval', 'under_review'), ('awaiting_approval', 'cancelled'),
        ('approved', 'converted_to_purchase'), ('approved', 'cancelled'),
        ('rejected', 'draft'),
        ('cancelled', 'draft')
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'A cotação não pode ir de % para % pela tela; aprovação e rejeição são registradas pelo fluxo de aprovação.',
    OLD.status, NEW.status
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trigger_quotations_proteger_status ON public.quotations;
CREATE TRIGGER trigger_quotations_proteger_status
  BEFORE INSERT OR UPDATE ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.quotations_proteger_status();

-- ─── 2. Exclusão de cotações ─────────────────────────────────────────────────────
DROP POLICY IF EXISTS "RLS set" ON public.quotations;
DROP POLICY IF EXISTS quotations_delete ON public.quotations;
CREATE POLICY quotations_delete ON public.quotations
  FOR DELETE TO authenticated
  USING (status = 'draft');

-- ─── 3. Registro de aprovações ───────────────────────────────────────────────────
DROP POLICY IF EXISTS quotation_approvals_insert ON public.quotation_approvals;
DROP POLICY IF EXISTS quotation_approvals_update ON public.quotation_approvals;
DROP POLICY IF EXISTS quotation_approvals_delete ON public.quotation_approvals;
CREATE POLICY quotation_approvals_delete ON public.quotation_approvals
  FOR DELETE TO authenticated
  USING (
    level = 'manager'
    AND EXISTS (SELECT 1 FROM public.quotations q
                 WHERE q.id = quotation_approvals.quotation_id AND q.status = 'under_review')
  );

COMMIT;
