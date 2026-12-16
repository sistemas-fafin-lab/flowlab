-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: aprovar, rejeitar e liberar cotação só pelas funções de decisão
-- Migration verificada: 20261202210000_quotations_status_protegido.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_quotations_status_protegido.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202210000_quotations_status_protegido.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_quotations_status_protegido.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- Usa uma cotação existente, mudando o status dela só dentro da transação. Nunca passa
-- por sent_to_suppliers (o único status que enfileira WhatsApp aos fornecedores).
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Catálogo: gatilho presente; nenhuma policy aberta de DELETE/ALL em quotations;
--    o client não grava em quotation_approvals.
DO $$
DECLARE
  v_lista text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.quotations'::regclass AND tgname = 'trigger_quotations_proteger_status'),
    'falta o gatilho trigger_quotations_proteger_status';

  SELECT string_agg(policyname, ', ') INTO v_lista FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'quotations'
     AND cmd IN ('DELETE', 'ALL') AND coalesce(qual, 'true') = 'true';
  ASSERT v_lista IS NULL, format('quotations com DELETE/ALL aberto: %s', v_lista);

  SELECT string_agg(policyname, ', ') INTO v_lista FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'quotation_approvals' AND cmd IN ('INSERT', 'UPDATE', 'ALL');
  ASSERT v_lista IS NULL, format('quotation_approvals aceita escrita do client: %s', v_lista);
  RAISE NOTICE 'ok: gatilho de status presente; DELETE restrito; aprovações só pelas RPCs';
END $$;

-- Uma cotação qualquer e uma pessoa sem cargo de cotações.
SELECT set_config('verif.cot', (SELECT id::text FROM public.quotations ORDER BY created_at DESC LIMIT 1), true);
SELECT set_config('verif.pessoa',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND NOT public.user_has_permission(id, 'canAdministerQuotations')
    ORDER BY id LIMIT 1), true);

DO $$
BEGIN
  IF current_setting('verif.cot', true) IS NULL OR current_setting('verif.pessoa', true) IS NULL THEN
    RAISE EXCEPTION 'O banco precisa de uma cotação e de uma pessoa ativa sem canAdministerQuotations.';
  END IF;
END $$;

-- Como dono: a cotação aguardando a aprovação de alçada.
UPDATE public.quotations SET status = 'awaiting_approval' WHERE id = current_setting('verif.cot')::uuid;

SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.pessoa'))::text, true);
SET LOCAL ROLE authenticated;

-- 2. Sem cargo: não aprova, não rejeita, não libera para a alçada, não apaga;
--    não forja registro de aprovação.
DO $$
DECLARE
  v_qtd int;
  v_alvo text;
BEGIN
  FOREACH v_alvo IN ARRAY ARRAY['approved', 'rejected', 'completed'] LOOP
    BEGIN
      UPDATE public.quotations SET status = v_alvo WHERE id = current_setting('verif.cot')::uuid;
      GET DIAGNOSTICS v_qtd = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
    END;
    ASSERT v_qtd = 0, format('usuário sem cargo põe a cotação em %s direto pela API', v_alvo);
  END LOOP;

  DELETE FROM public.quotations WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 0, 'usuário sem cargo apaga cotação fora do rascunho';

  BEGIN
    INSERT INTO public.quotation_approvals (quotation_id, level, approver_id, approver_name, status, approved_at)
    VALUES (current_setting('verif.cot')::uuid, 'level_1', current_setting('verif.pessoa')::uuid,
            'Verificação', 'approved', now());
    RAISE EXCEPTION 'usuário sem cargo forja um registro de aprovação';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok: sem cargo não aprova, não rejeita, não apaga e não forja aprovação';
END $$;

-- 3. O fluxo da tela continua: voltar para análise, pedir o gestor, cancelar.
DO $$
DECLARE
  v_qtd int;
BEGIN
  UPDATE public.quotations SET status = 'under_review' WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'a tela deixou de voltar a cotação para análise';

  BEGIN
    UPDATE public.quotations SET status = 'awaiting_approval' WHERE id = current_setting('verif.cot')::uuid;
    RAISE EXCEPTION 'usuário sem cargo pula a etapa do gestor (under_review → awaiting_approval)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.quotations SET status = 'cancelled' WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'a tela deixou de cancelar a cotação';
  RAISE NOTICE 'ok: voltar para análise e cancelar continuam; pular a etapa do gestor não';
END $$;
RESET ROLE;

-- 4. Aprovada (pelo fluxo): a tela converte em compra.
UPDATE public.quotations SET status = 'approved' WHERE id = current_setting('verif.cot')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  UPDATE public.quotations SET status = 'converted_to_purchase' WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'a tela deixou de converter a cotação aprovada em compra';
  RAISE NOTICE 'ok: cotação aprovada continua sendo convertida em compra';
END $$;
RESET ROLE;

-- 5. Em análise: a tela apaga a linha do gestor antes de reenviar (clearManagerApproval).
UPDATE public.quotations SET status = 'under_review' WHERE id = current_setting('verif.cot')::uuid;
INSERT INTO public.quotation_approvals (quotation_id, level, approver_id, approver_name, status)
VALUES (current_setting('verif.cot')::uuid, 'manager', current_setting('verif.pessoa')::uuid, 'Verificação', 'rejected')
ON CONFLICT (quotation_id, level) DO UPDATE SET status = EXCLUDED.status;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  DELETE FROM public.quotation_approvals
   WHERE quotation_id = current_setting('verif.cot')::uuid AND level = 'manager';
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'a tela deixou de limpar a etapa do gestor';
  RAISE NOTICE 'ok: a tela limpa a etapa do gestor da cotação em análise';
END $$;
RESET ROLE;

ROLLBACK;
