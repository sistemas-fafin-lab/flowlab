-- ═══════════════════════════════════════════════════════════════════════════════
-- Cotações: só quem trabalha com Cotações grava nelas (issue 41)
-- Migration: 20261216190000_quotations_gravacao_por_permissao.sql
--
-- Problema (.scratch/refactor/issues/41): a tela exige canManageQuotations, o banco não.
-- Qualquer usuário logado, pela API do Supabase, alterava qualquer cotação (inclusive a
-- vencedora e o valor final, de que sai o nível de alçada) e criava, alterava ou apagava
-- itens, propostas, itens de proposta, fornecedores convidados e mensagens; e gravava o
-- histórico em nome de outra pessoa. A política "RLS SET" de quotation_items (FOR ALL,
-- true) anulava as de insert/update/delete, que pediam canManageRoles.
--
-- Regras (decisão do usuário em 16/12, comentário da issue):
--   1. quotations INSERT/UPDATE/DELETE e quotation_items: canManageQuotations ou
--      canApproveRequests ("Iniciar Cotação" na gestão de Solicitações, useInventory).
--      O DELETE continua só em rascunho.
--   2. quotation_proposals, quotation_proposal_items e quotation_invited_suppliers:
--      canManageQuotations.
--   3. quotation_audit_logs INSERT: só em nome próprio (performed_by = auth.uid()).
--   4. quotation_messages: o gatilho trigger_quotation_messages passa a SECURITY DEFINER
--      (enfileira o WhatsApp como dono, não como quem muda o status); INSERT/UPDATE pelo
--      client com canManageQuotations ou canManageUsers (a tela /messaging-settings,
--      MessagingService, que é dessa chave desde 20261202160000).
--   5. Vencedora e valores protegidos por gatilho (quotations_proteger_vencedora):
--      selected_proposal_id e final_total_amount mudam juntos, com o status parado em
--      waiting_responses, under_review, awaiting_manager_approval ou awaiting_approval
--      (canSelectWinner de stateMachine.ts), a proposta tem de ser da cotação e o valor
--      final é o total dela. Limpar os dois só voltando para análise (revertStatus).
--      estimated_total é do gatilho dos itens (issue 40); o client não o altera.
--
-- Ajuste à decisão, achado na implementação: o gestor do pedido troca a vencedora na
-- etapa dele (ManagerApprovalsPage → selectWinner), sem canManageQuotations ("Qualidade 2"
-- em produção). Para não quebrar isso, na etapa awaiting_manager_approval o gestor do
-- pedido (requester_manager_id = auth.uid()) atualiza a cotação e as propostas dela, mas
-- só a escolha da vencedora: na cotação, quotations_proteger_vencedora deixa mudar só
-- selected_proposal_id e final_total_amount (nem o status); na proposta,
-- quotation_proposals_proteger deixa mudar só is_winner, status e selected_at.
-- Escolher a vencedora fora da etapa do gestor pede canManageQuotations (a tela também
-- aceita canSelectWinnerQuotation, mas a rota /quotations exige canManageQuotations).
--
-- Quem não muda: as RPCs de decisão (quotation_record_decision,
-- quotation_record_manager_decision, quotation_revert_from_approved) e os gatilhos
-- SECURITY DEFINER passam por fora da RLS; o servidor usa a service role.
-- Fora do escopo: a leitura (preços e fornecedores) continua aberta a todo usuário
-- logado; as regras aprovadas em 16/12 não a restringem (fica a decidir).
--
-- Verificação: supabase/scripts/verificar_quotations_gravacao_por_permissao.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. quotations ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS quotations_insert ON public.quotations;
CREATE POLICY quotations_insert ON public.quotations
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
  );

DROP POLICY IF EXISTS quotations_update ON public.quotations;
CREATE POLICY quotations_update ON public.quotations
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
    OR (status = 'awaiting_manager_approval' AND requester_manager_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
    OR (status = 'awaiting_manager_approval' AND requester_manager_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS quotations_delete ON public.quotations;
CREATE POLICY quotations_delete ON public.quotations
  FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND (
      (SELECT public.current_user_has_permission('canManageQuotations'))
      OR (SELECT public.current_user_has_permission('canApproveRequests'))
    )
  );

COMMENT ON POLICY quotations_update ON public.quotations IS
  'canManageQuotations, canApproveRequests (Iniciar Cotação) ou o gestor do pedido na etapa dele (20261216190000).';

-- ─── 2. quotation_items ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "RLS SET" ON public.quotation_items;
DROP POLICY IF EXISTS quotation_items_insert ON public.quotation_items;
DROP POLICY IF EXISTS quotation_items_update ON public.quotation_items;
DROP POLICY IF EXISTS quotation_items_delete ON public.quotation_items;

CREATE POLICY quotation_items_insert ON public.quotation_items
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
  );
CREATE POLICY quotation_items_update ON public.quotation_items
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
  )
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
  );
CREATE POLICY quotation_items_delete ON public.quotation_items
  FOR DELETE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canApproveRequests'))
  );

-- ─── 3. Propostas, itens de proposta e convidados ────────────────────────────────
DROP POLICY IF EXISTS quotation_proposals_insert ON public.quotation_proposals;
DROP POLICY IF EXISTS quotation_proposals_update ON public.quotation_proposals;
DROP POLICY IF EXISTS quotation_proposals_delete ON public.quotation_proposals;

CREATE POLICY quotation_proposals_insert ON public.quotation_proposals
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_has_permission('canManageQuotations')));
CREATE POLICY quotation_proposals_update ON public.quotation_proposals
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR EXISTS (SELECT 1 FROM public.quotations q
                WHERE q.id = quotation_proposals.quotation_id
                  AND q.status = 'awaiting_manager_approval'
                  AND q.requester_manager_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR EXISTS (SELECT 1 FROM public.quotations q
                WHERE q.id = quotation_proposals.quotation_id
                  AND q.status = 'awaiting_manager_approval'
                  AND q.requester_manager_id = (SELECT auth.uid()))
  );
CREATE POLICY quotation_proposals_delete ON public.quotation_proposals
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageQuotations')));

COMMENT ON POLICY quotation_proposals_update ON public.quotation_proposals IS
  'canManageQuotations, ou o gestor do pedido na etapa dele só marcando a vencedora (quotation_proposals_proteger), 20261216190000.';

DROP POLICY IF EXISTS quotation_proposal_items_insert ON public.quotation_proposal_items;
DROP POLICY IF EXISTS quotation_proposal_items_update ON public.quotation_proposal_items;
DROP POLICY IF EXISTS quotation_proposal_items_delete ON public.quotation_proposal_items;

CREATE POLICY quotation_proposal_items_insert ON public.quotation_proposal_items
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_has_permission('canManageQuotations')));
CREATE POLICY quotation_proposal_items_update ON public.quotation_proposal_items
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageQuotations')))
  WITH CHECK ((SELECT public.current_user_has_permission('canManageQuotations')));
CREATE POLICY quotation_proposal_items_delete ON public.quotation_proposal_items
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageQuotations')));

DROP POLICY IF EXISTS quotation_invited_suppliers_insert ON public.quotation_invited_suppliers;
DROP POLICY IF EXISTS quotation_invited_suppliers_update ON public.quotation_invited_suppliers;
DROP POLICY IF EXISTS quotation_invited_suppliers_delete ON public.quotation_invited_suppliers;

CREATE POLICY quotation_invited_suppliers_insert ON public.quotation_invited_suppliers
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_has_permission('canManageQuotations')));
CREATE POLICY quotation_invited_suppliers_update ON public.quotation_invited_suppliers
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageQuotations')))
  WITH CHECK ((SELECT public.current_user_has_permission('canManageQuotations')));
CREATE POLICY quotation_invited_suppliers_delete ON public.quotation_invited_suppliers
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageQuotations')));

-- ─── 4. Histórico ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS quotation_audit_logs_insert ON public.quotation_audit_logs;
CREATE POLICY quotation_audit_logs_insert ON public.quotation_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (performed_by = (SELECT auth.uid()));

COMMENT ON POLICY quotation_audit_logs_insert ON public.quotation_audit_logs IS
  'Cada um registra só em nome próprio; o gatilho quotation_guard_info_edit grava como dono (20261216190000).';

-- ─── 5. Mensagens ────────────────────────────────────────────────────────────────
-- O gatilho roda como dono: quem muda a cotação para sent_to_suppliers enfileira o
-- WhatsApp sem precisar gravar em quotation_messages.
ALTER FUNCTION public.trigger_quotation_messages() SECURITY DEFINER;
ALTER FUNCTION public.trigger_quotation_messages() SET search_path = public;

DROP POLICY IF EXISTS quotation_messages_insert ON public.quotation_messages;
DROP POLICY IF EXISTS quotation_messages_update ON public.quotation_messages;
CREATE POLICY quotation_messages_insert ON public.quotation_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canManageUsers'))
  );
CREATE POLICY quotation_messages_update ON public.quotation_messages
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canManageUsers'))
  )
  WITH CHECK (
    (SELECT public.current_user_has_permission('canManageQuotations'))
    OR (SELECT public.current_user_has_permission('canManageUsers'))
  );

-- ─── 6. Vencedora e valores ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.quotations_proteger_vencedora()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_de       text;
  v_total    numeric;
  v_comprador boolean;
  v_colunas_da_vencedora text[] := ARRAY['selected_proposal_id', 'final_total_amount', 'updated_at'];
BEGIN
  -- RPCs e gatilhos SECURITY DEFINER (current_user = dono) e a service role passam.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  v_comprador := public.current_user_has_permission('canManageQuotations');

  IF TG_OP = 'INSERT' THEN
    IF NEW.selected_proposal_id IS NOT NULL OR NEW.final_total_amount IS NOT NULL THEN
      RAISE EXCEPTION 'A cotação nasce sem proposta vencedora e sem valor final.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- O gestor do pedido entra pela política só para trocar a vencedora na etapa dele:
  -- sem canManageQuotations nem canApproveRequests, nada mais muda (nem o status).
  IF NOT v_comprador
     AND NOT public.current_user_has_permission('canApproveRequests')
     AND (to_jsonb(NEW) - v_colunas_da_vencedora) IS DISTINCT FROM (to_jsonb(OLD) - v_colunas_da_vencedora) THEN
    RAISE EXCEPTION 'Na etapa do gestor só a escolha da proposta vencedora muda a cotação.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.estimated_total IS DISTINCT FROM OLD.estimated_total THEN
    RAISE EXCEPTION 'O valor estimado é calculado pelos itens da cotação.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.selected_proposal_id IS NOT DISTINCT FROM OLD.selected_proposal_id
     AND NEW.final_total_amount IS NOT DISTINCT FROM OLD.final_total_amount THEN
    RETURN NEW;
  END IF;

  -- Voltar para análise limpa a vencedora (revertStatus em useQuotationApproval).
  IF NEW.selected_proposal_id IS NULL AND NEW.final_total_amount IS NULL
     AND NEW.status = 'under_review' THEN
    RETURN NEW;
  END IF;

  -- Status antigo lido como a tela o mostra (mapLegacyStatus; só in_progress cai aqui).
  v_de := CASE OLD.status WHEN 'in_progress' THEN 'waiting_responses' ELSE OLD.status END;

  -- Mesmos status de canSelectWinner (stateMachine.ts), sem mudar o status junto.
  IF NEW.status IS DISTINCT FROM OLD.status
     OR v_de NOT IN ('waiting_responses', 'under_review', 'awaiting_manager_approval', 'awaiting_approval') THEN
    RAISE EXCEPTION 'A proposta vencedora só pode ser escolhida com a cotação em análise ou em aprovação.'
      USING ERRCODE = '42501';
  END IF;

  -- Quem aprova SC passa pela política (Iniciar Cotação), mas não escolhe vencedora.
  IF NOT (v_comprador OR (v_de = 'awaiting_manager_approval' AND OLD.requester_manager_id = auth.uid())) THEN
    RAISE EXCEPTION 'Você não tem permissão para escolher a proposta vencedora.'
      USING ERRCODE = '42501';
  END IF;

  SELECT total_amount INTO v_total
    FROM quotation_proposals
   WHERE id = NEW.selected_proposal_id AND quotation_id = NEW.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A proposta vencedora precisa ser uma proposta desta cotação.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.final_total_amount IS DISTINCT FROM v_total THEN
    RAISE EXCEPTION 'O valor final da cotação é o total da proposta vencedora (%).', v_total
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_quotations_proteger_vencedora ON public.quotations;
CREATE TRIGGER trigger_quotations_proteger_vencedora
  BEFORE INSERT OR UPDATE ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.quotations_proteger_vencedora();

-- O gestor do pedido (sem canManageQuotations) só marca a vencedora nas propostas.
CREATE OR REPLACE FUNCTION public.quotation_proposals_proteger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_colunas_da_vencedora text[] := ARRAY['is_winner', 'status', 'selected_at', 'updated_at'];
BEGIN
  IF current_user NOT IN ('authenticated', 'anon')
     OR public.current_user_has_permission('canManageQuotations') THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - v_colunas_da_vencedora) IS DISTINCT FROM (to_jsonb(OLD) - v_colunas_da_vencedora) THEN
    RAISE EXCEPTION 'Na etapa do gestor só a escolha da proposta vencedora muda a proposta.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_quotation_proposals_proteger ON public.quotation_proposals;
CREATE TRIGGER trigger_quotation_proposals_proteger
  BEFORE UPDATE ON public.quotation_proposals
  FOR EACH ROW EXECUTE FUNCTION public.quotation_proposals_proteger();

COMMIT;
