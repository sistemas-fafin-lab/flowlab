-- ═══════════════════════════════════════════════════════════════════════════════
-- Fecha à chave pública (anon) as tabelas de mensageria e de cotação
-- Migration: 20261202160000_fechar_anon_mensageria_cotacoes.sql
--
-- As policies criadas em 20260219120000_expand_quotations_module.sql,
-- 20260219130000_messaging_infrastructure.sql e 20260220120000_user_approval_limits.sql
-- não tinham cláusula TO, então valiam para PUBLIC, inclusive o papel anon. Com
-- só a chave pública do site (que está no bundle), qualquer pessoa na internet:
--   • lia e reescrevia messaging_providers.config (token e apiUrl do WAHA) — trocando
--     apiUrl, o token e as mensagens iam para o servidor de quem trocou;
--   • lia e gravava templates, mensagens a fornecedores, fila e logs de mensageria;
--   • criava, alterava e apagava aprovações, propostas, itens de proposta e
--     fornecedores convidados das cotações (aprovador e hash impressos no pedido);
--   • lia as alçadas de aprovação de todos os usuários;
--   • via código, título e status de todas as cotações pela view
--     quotation_message_status, que rodava como dona (sem security_invoker).
--
-- Todas as telas que usam essas tabelas exigem login (App.tsx só monta as rotas com
-- usuário), então a regra para quem está logado fica como estava, só com TO
-- authenticated — com uma exceção: gravar em messaging_providers passa a exigir
-- canManageUsers, a mesma chave da única tela que grava ali (/messaging-settings).
-- A leitura de messaging_providers continua aberta a quem está logado porque o
-- trigger trigger_quotation_messages roda como quem muda o status da cotação.
--
-- Fora do escopo (continua aberto a qualquer usuário logado, ver auditoria de
-- 02/12/2026): ler o token do WAHA em messaging_providers e alterar aprovações e
-- propostas de cotação.
--
-- Verificação: supabase/scripts/verificar_fechar_anon_mensageria_cotacoes.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── Mensageria ────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "messaging_providers_select" ON public.messaging_providers;
DROP POLICY IF EXISTS "messaging_providers_insert" ON public.messaging_providers;
DROP POLICY IF EXISTS "messaging_providers_update" ON public.messaging_providers;

CREATE POLICY "messaging_providers_select" ON public.messaging_providers
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "messaging_providers_insert" ON public.messaging_providers
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_has_permission('canManageUsers'));
CREATE POLICY "messaging_providers_update" ON public.messaging_providers
  FOR UPDATE TO authenticated
  USING (public.current_user_has_permission('canManageUsers'))
  WITH CHECK (public.current_user_has_permission('canManageUsers'));

DROP POLICY IF EXISTS "message_templates_select" ON public.message_templates;
DROP POLICY IF EXISTS "message_templates_insert" ON public.message_templates;
DROP POLICY IF EXISTS "message_templates_update" ON public.message_templates;

CREATE POLICY "message_templates_select" ON public.message_templates
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "message_templates_insert" ON public.message_templates
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "message_templates_update" ON public.message_templates
  FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "quotation_messages_select" ON public.quotation_messages;
DROP POLICY IF EXISTS "quotation_messages_insert" ON public.quotation_messages;
DROP POLICY IF EXISTS "quotation_messages_update" ON public.quotation_messages;

CREATE POLICY "quotation_messages_select" ON public.quotation_messages
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quotation_messages_insert" ON public.quotation_messages
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "quotation_messages_update" ON public.quotation_messages
  FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "message_retry_queue_select" ON public.message_retry_queue;
DROP POLICY IF EXISTS "message_retry_queue_insert" ON public.message_retry_queue;
DROP POLICY IF EXISTS "message_retry_queue_delete" ON public.message_retry_queue;

CREATE POLICY "message_retry_queue_select" ON public.message_retry_queue
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "message_retry_queue_insert" ON public.message_retry_queue
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "message_retry_queue_delete" ON public.message_retry_queue
  FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "provider_health_logs_select" ON public.provider_health_logs;
DROP POLICY IF EXISTS "provider_health_logs_insert" ON public.provider_health_logs;

CREATE POLICY "provider_health_logs_select" ON public.provider_health_logs
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "provider_health_logs_insert" ON public.provider_health_logs
  FOR INSERT TO authenticated WITH CHECK (true);

-- ── Cotações ──────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "quotation_invited_suppliers_select" ON public.quotation_invited_suppliers;
DROP POLICY IF EXISTS "quotation_invited_suppliers_insert" ON public.quotation_invited_suppliers;
DROP POLICY IF EXISTS "quotation_invited_suppliers_update" ON public.quotation_invited_suppliers;
DROP POLICY IF EXISTS "quotation_invited_suppliers_delete" ON public.quotation_invited_suppliers;

CREATE POLICY "quotation_invited_suppliers_select" ON public.quotation_invited_suppliers
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quotation_invited_suppliers_insert" ON public.quotation_invited_suppliers
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "quotation_invited_suppliers_update" ON public.quotation_invited_suppliers
  FOR UPDATE TO authenticated USING (true);
CREATE POLICY "quotation_invited_suppliers_delete" ON public.quotation_invited_suppliers
  FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "quotation_proposals_select" ON public.quotation_proposals;
DROP POLICY IF EXISTS "quotation_proposals_insert" ON public.quotation_proposals;
DROP POLICY IF EXISTS "quotation_proposals_update" ON public.quotation_proposals;
DROP POLICY IF EXISTS "quotation_proposals_delete" ON public.quotation_proposals;

CREATE POLICY "quotation_proposals_select" ON public.quotation_proposals
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quotation_proposals_insert" ON public.quotation_proposals
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "quotation_proposals_update" ON public.quotation_proposals
  FOR UPDATE TO authenticated USING (true);
CREATE POLICY "quotation_proposals_delete" ON public.quotation_proposals
  FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "quotation_proposal_items_select" ON public.quotation_proposal_items;
DROP POLICY IF EXISTS "quotation_proposal_items_insert" ON public.quotation_proposal_items;
DROP POLICY IF EXISTS "quotation_proposal_items_update" ON public.quotation_proposal_items;
DROP POLICY IF EXISTS "quotation_proposal_items_delete" ON public.quotation_proposal_items;

CREATE POLICY "quotation_proposal_items_select" ON public.quotation_proposal_items
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quotation_proposal_items_insert" ON public.quotation_proposal_items
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "quotation_proposal_items_update" ON public.quotation_proposal_items
  FOR UPDATE TO authenticated USING (true);
CREATE POLICY "quotation_proposal_items_delete" ON public.quotation_proposal_items
  FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "quotation_approvals_select" ON public.quotation_approvals;
DROP POLICY IF EXISTS "quotation_approvals_insert" ON public.quotation_approvals;
DROP POLICY IF EXISTS "quotation_approvals_update" ON public.quotation_approvals;
DROP POLICY IF EXISTS "quotation_approvals_delete" ON public.quotation_approvals;

CREATE POLICY "quotation_approvals_select" ON public.quotation_approvals
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quotation_approvals_insert" ON public.quotation_approvals
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "quotation_approvals_update" ON public.quotation_approvals
  FOR UPDATE TO authenticated USING (true);
CREATE POLICY "quotation_approvals_delete" ON public.quotation_approvals
  FOR DELETE TO authenticated USING (true);

-- ── Alçadas de aprovação (só a leitura estava em PUBLIC) ──────────────────────

DROP POLICY IF EXISTS "approval_level_config_select" ON public.approval_level_config;
CREATE POLICY "approval_level_config_select" ON public.approval_level_config
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "user_approval_limits_select" ON public.user_approval_limits;
CREATE POLICY "user_approval_limits_select" ON public.user_approval_limits
  FOR SELECT TO authenticated USING (true);

-- ── Privilégios do papel anon (segunda barreira, caso volte uma policy sem TO) ─

REVOKE ALL ON
  public.messaging_providers,
  public.message_templates,
  public.quotation_messages,
  public.message_retry_queue,
  public.provider_health_logs,
  public.quotation_invited_suppliers,
  public.quotation_proposals,
  public.quotation_proposal_items,
  public.quotation_approvals,
  public.approval_level_config,
  public.user_approval_limits
FROM anon;

-- ── View de status: passa a respeitar a RLS de quem consulta ──────────────────

ALTER VIEW public.quotation_message_status SET (security_invoker = on);
REVOKE ALL ON public.quotation_message_status FROM anon;

COMMIT;
