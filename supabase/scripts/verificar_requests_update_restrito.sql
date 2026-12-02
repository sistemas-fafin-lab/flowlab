-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: só quem vê a solicitação a altera, e a justificativa não muda depois
-- Migration verificada: 20261202200000_requests_update_restrito.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_requests_update_restrito.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202200000_requests_update_restrito.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_requests_update_restrito.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- As escritas (justificativa com HTML sintético, anexos regravados com o mesmo valor)
-- são desfeitas pelo ROLLBACK.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Catálogo: nenhuma policy de UPDATE aberta em requests; o gatilho existe.
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies
                      WHERE schemaname = 'public' AND tablename = 'requests'
                        AND cmd IN ('UPDATE', 'ALL') AND coalesce(qual, 'true') = 'true'),
    'requests tem policy de UPDATE aberta (USING true)';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.requests'::regclass AND tgname = 'trigger_requests_proteger_conteudo'),
    'falta o gatilho trigger_requests_proteger_conteudo';
  RAISE NOTICE 'ok: UPDATE de requests restrito e gatilho de conteúdo presente';
END $$;

-- A solicitação usada e as três pessoas: outro setor, mesmo setor e quem aprova.
SELECT set_config('verif.sol',
  (SELECT r.id FROM public.requests r
    WHERE EXISTS (SELECT 1 FROM public.user_profiles up
                   WHERE up.department = r.department AND up.deleted_at IS NULL AND up.disabled_at IS NULL
                     AND NOT public.user_has_permission(up.id, 'canApproveRequests')
                     AND up.id IS DISTINCT FROM r.approver_id
                     AND up.id IS DISTINCT FROM r.requested_by_user_id)
    ORDER BY r.created_at DESC LIMIT 1), true);

SELECT set_config('verif.outro_setor',
  (SELECT up.id::text FROM public.user_profiles up, public.requests r
    WHERE r.id = current_setting('verif.sol')
      AND up.deleted_at IS NULL AND up.disabled_at IS NULL
      AND up.department IS DISTINCT FROM r.department
      AND NOT public.user_has_permission(up.id, 'canApproveRequests')
      AND up.id IS DISTINCT FROM r.approver_id
      AND up.id IS DISTINCT FROM r.requested_by_user_id
    ORDER BY up.id LIMIT 1), true);
SELECT set_config('verif.mesmo_setor',
  (SELECT up.id::text FROM public.user_profiles up, public.requests r
    WHERE r.id = current_setting('verif.sol')
      AND up.deleted_at IS NULL AND up.disabled_at IS NULL
      AND up.department = r.department
      AND NOT public.user_has_permission(up.id, 'canApproveRequests')
      AND up.id IS DISTINCT FROM r.approver_id
      AND up.id IS DISTINCT FROM r.requested_by_user_id
    ORDER BY up.id LIMIT 1), true);
SELECT set_config('verif.aprova',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND public.user_has_permission(id, 'canApproveRequests')
    ORDER BY id LIMIT 1), true);

DO $$
BEGIN
  IF current_setting('verif.sol', true) IS NULL OR current_setting('verif.outro_setor', true) IS NULL
     OR current_setting('verif.mesmo_setor', true) IS NULL OR current_setting('verif.aprova', true) IS NULL THEN
    RAISE EXCEPTION 'O banco precisa de uma solicitação, de alguém de outro setor, de alguém do mesmo setor e de alguém com canApproveRequests.';
  END IF;
END $$;

-- 2. Outro setor, sem permissão: não altera a solicitação (nem a justificativa).
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.outro_setor'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  BEGIN
    UPDATE public.requests SET reason = 'teste <img src=x onerror="alert(1)">'
     WHERE id = current_setting('verif.sol');
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'usuário de outro setor reescreve a justificativa de uma solicitação alheia';

  UPDATE public.requests SET attachments = attachments WHERE id = current_setting('verif.sol');
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 0, 'usuário de outro setor altera uma solicitação que não vê';
  RAISE NOTICE 'ok: outro setor não altera a solicitação';
END $$;
RESET ROLE;

-- 3. Mesmo setor: mexe nos anexos (tela), não na justificativa.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.mesmo_setor'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  UPDATE public.requests SET attachments = attachments WHERE id = current_setting('verif.sol');
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'quem é do setor deixou de alterar os anexos';

  BEGIN
    UPDATE public.requests SET reason = 'teste <img src=x onerror="alert(1)">'
     WHERE id = current_setting('verif.sol');
    RAISE EXCEPTION 'quem é do setor reescreve a justificativa';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok: mesmo setor altera anexos e não a justificativa';
END $$;
RESET ROLE;

-- 4. canApproveRequests: continua alterando (assinatura, itens, anexos), não a justificativa.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.aprova'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  UPDATE public.requests SET attachments = attachments, items = items WHERE id = current_setting('verif.sol');
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'quem aprova deixou de alterar a solicitação';

  BEGIN
    UPDATE public.requests SET reason = reason || ' ' WHERE id = current_setting('verif.sol');
    RAISE EXCEPTION 'quem aprova reescreve a justificativa';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok: canApproveRequests altera a solicitação e não a justificativa';
END $$;
RESET ROLE;

ROLLBACK;
