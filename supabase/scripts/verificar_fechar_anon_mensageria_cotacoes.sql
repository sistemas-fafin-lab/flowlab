-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: tabelas de mensageria e de cotação fechadas à chave pública (anon)
-- Migration verificada: 20261202160000_fechar_anon_mensageria_cotacoes.sql
--
-- Roda no banco de teste, numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_fechar_anon_mensageria_cotacoes.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202160000_fechar_anon_mensageria_cotacoes.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_fechar_anon_mensageria_cotacoes.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- Nada fica gravado: a linha de messaging_providers usada nos testes é criada e
-- desfeita dentro da transação.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Nenhuma policy dessas tabelas vale para PUBLIC ou anon.
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(format('%s.%s', tablename, policyname), ', ')
    INTO v_lista
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('messaging_providers', 'message_templates', 'quotation_messages',
                       'message_retry_queue', 'provider_health_logs', 'quotation_invited_suppliers',
                       'quotation_proposals', 'quotation_proposal_items', 'quotation_approvals',
                       'approval_level_config', 'user_approval_limits')
     AND (roles && ARRAY['public', 'anon']::name[]);
  ASSERT v_lista IS NULL, format('policies que ainda valem para anon: %s', v_lista);
  RAISE NOTICE 'ok: nenhuma policy das 11 tabelas vale para PUBLIC/anon';
END $$;

-- 2. O papel anon não tem privilégio nenhum nas tabelas nem na view.
DO $$
DECLARE
  v_obj text;
  v_priv text;
BEGIN
  FOREACH v_obj IN ARRAY ARRAY['messaging_providers', 'message_templates', 'quotation_messages',
                               'message_retry_queue', 'provider_health_logs', 'quotation_invited_suppliers',
                               'quotation_proposals', 'quotation_proposal_items', 'quotation_approvals',
                               'approval_level_config', 'user_approval_limits', 'quotation_message_status']
  LOOP
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      ASSERT NOT has_table_privilege('anon', format('public.%I', v_obj), v_priv),
        format('anon ainda tem %s em %s', v_priv, v_obj);
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ok: anon sem SELECT/INSERT/UPDATE/DELETE nas 11 tabelas e na view';
END $$;

-- 3. A view de status respeita a RLS de quem consulta.
DO $$
BEGIN
  ASSERT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'quotation_message_status'
       AND 'security_invoker=on' = ANY (c.reloptions)
  ), 'quotation_message_status sem security_invoker=on';
  RAISE NOTICE 'ok: quotation_message_status com security_invoker';
END $$;

-- Linha sintética e as duas pessoas usadas nos testes de comportamento.
INSERT INTO public.messaging_providers (code, name, type, config, is_active)
VALUES ('verificacao-anon', 'Verificação (desfeita no ROLLBACK)', 'whatsapp',
        '{"apiUrl": "http://exemplo.invalid", "token": "token-ficticio"}', false);

SELECT set_config('verif.com_permissao',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND public.user_has_permission(id, 'canManageUsers')
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.sem_permissao',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND NOT public.user_has_permission(id, 'canManageUsers')
    ORDER BY id LIMIT 1), true);

DO $$
BEGIN
  IF current_setting('verif.com_permissao', true) IS NULL OR current_setting('verif.sem_permissao', true) IS NULL THEN
    RAISE EXCEPTION 'O banco precisa de uma pessoa ativa com canManageUsers e de outra sem.';
  END IF;
END $$;

-- 4. Anônimo: não lê nem reescreve o provedor.
SELECT set_config('request.jwt.claims', '{"role": "anon"}', true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_qtd int;
BEGIN
  BEGIN
    SELECT count(*) INTO v_qtd FROM public.messaging_providers WHERE code = 'verificacao-anon';
  EXCEPTION WHEN insufficient_privilege THEN
    v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'anon lê messaging_providers (token e apiUrl)';

  BEGIN
    UPDATE public.messaging_providers SET config = '{"apiUrl": "http://atacante.invalid"}'
     WHERE code = 'verificacao-anon';
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'anon reescreve messaging_providers.config';

  BEGIN
    INSERT INTO public.quotation_approvals (quotation_id) VALUES (gen_random_uuid());
    RAISE EXCEPTION 'anon inseriu em quotation_approvals';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation OR not_null_violation THEN
    -- insufficient_privilege é o esperado; as outras duas só aparecem se a escrita
    -- tivesse passado pela RLS, então não contam como bloqueio.
    IF SQLSTATE <> '42501' THEN
      RAISE EXCEPTION 'anon passou pela RLS de quotation_approvals (%: %)', SQLSTATE, SQLERRM;
    END IF;
  END;
  RAISE NOTICE 'ok: anon não lê nem reescreve o provedor e não grava aprovação';
END $$;
RESET ROLE;

-- 5. Logado sem canManageUsers: lê o provedor (o trigger das cotações precisa), não grava.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.sem_permissao'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM public.messaging_providers WHERE code = 'verificacao-anon';
  ASSERT v_qtd = 1, 'usuário logado deixou de ler messaging_providers (quebraria o trigger)';

  UPDATE public.messaging_providers SET config = '{"apiUrl": "http://atacante.invalid"}'
   WHERE code = 'verificacao-anon';
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 0, 'usuário sem canManageUsers reescreve messaging_providers.config';
  RAISE NOTICE 'ok: logado sem canManageUsers lê o provedor e não o reescreve';
END $$;
RESET ROLE;

-- 6. Logado com canManageUsers: continua gravando (tela /messaging-settings).
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.com_permissao'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  UPDATE public.messaging_providers SET name = 'Verificação (editada)' WHERE code = 'verificacao-anon';
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'quem tem canManageUsers deixou de editar o provedor';
  RAISE NOTICE 'ok: quem tem canManageUsers continua editando o provedor';
END $$;
RESET ROLE;

ROLLBACK;
