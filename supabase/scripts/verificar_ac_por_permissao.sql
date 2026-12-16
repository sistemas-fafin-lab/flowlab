-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: dados de Análises Clínicas só para quem tem permissão do módulo
-- Migration verificada: 20261202180000_ac_por_permissao.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_ac_por_permissao.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202180000_ac_por_permissao.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_ac_por_permissao.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- Só conta linhas e tenta gravações que o ROLLBACK desfaz; as RPCs são chamadas com
-- um id inexistente, então nunca mexem em agendamento real.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Catálogo: nenhuma policy das tabelas ac_* (fora a agenda dos postos) ignora a
--    permissão, e o bucket de pedidos médicos também a exige.
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(format('%s.%s', tablename, policyname), ', ')
    INTO v_lista
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename LIKE 'ac\_%'
     AND tablename NOT IN ('ac_postos', 'ac_dias_excecao')
     AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%current_user_has_permission%';
  ASSERT v_lista IS NULL, format('policies ac_* sem checagem de permissão: %s', v_lista);

  SELECT string_agg(policyname, ', ')
    INTO v_lista
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%ac-apoio-requisicoes%'
     AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%current_user_has_permission%';
  ASSERT v_lista IS NULL, format('policies do bucket de pedidos médicos sem permissão: %s', v_lista);
  RAISE NOTICE 'ok: policies ac_* e do bucket de pedidos médicos exigem permissão';
END $$;

-- 2. Catálogo: as três RPCs checam permissão e o anon não as executa.
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['registrar_checkin', 'registrar_coleta', 'cancelar_agendamento'] LOOP
    ASSERT (SELECT prosrc ~ 'current_user_has_permission' FROM pg_proc
             WHERE proname = v_fn AND pronamespace = 'public'::regnamespace),
      format('%s não checa permissão', v_fn);
    ASSERT NOT (SELECT has_function_privilege('anon', oid, 'EXECUTE') FROM pg_proc
                 WHERE proname = v_fn AND pronamespace = 'public'::regnamespace),
      format('anon executa %s', v_fn);
  END LOOP;
  RAISE NOTICE 'ok: registrar_checkin, registrar_coleta e cancelar_agendamento checam permissão; anon sem EXECUTE';
END $$;

-- Totais reais (como dono) e as três pessoas usadas nos testes de comportamento.
SELECT set_config('verif.agendamentos', (SELECT count(*)::text FROM public.ac_agendamentos), true);
SELECT set_config('verif.pedidos',
  (SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'ac-apoio-requisicoes'), true);
SELECT set_config('verif.laudo', coalesce((SELECT id::text FROM public.ac_laudos ORDER BY id LIMIT 1), ''), true);

SELECT set_config('verif.sem_ac',
  coalesce((SELECT id::text FROM public.user_profiles
             WHERE deleted_at IS NULL AND disabled_at IS NULL
               AND NOT public.user_has_permission(id, 'canViewAnalisesClinicas')
               AND NOT public.user_has_permission(id, 'canManageColetas')
               AND NOT public.user_has_permission(id, 'canViewTemperatura')
               AND NOT public.user_has_permission(id, 'canDeleteAgendamentos')
             ORDER BY id LIMIT 1), ''), true);
SELECT set_config('verif.so_ver',
  coalesce((SELECT id::text FROM public.user_profiles
             WHERE deleted_at IS NULL AND disabled_at IS NULL
               AND public.user_has_permission(id, 'canViewAnalisesClinicas')
               AND NOT public.user_has_permission(id, 'canManageColetas')
             ORDER BY id LIMIT 1), ''), true);
SELECT set_config('verif.coletas',
  coalesce((SELECT id::text FROM public.user_profiles
             WHERE deleted_at IS NULL AND disabled_at IS NULL
               AND public.user_has_permission(id, 'canManageColetas')
             ORDER BY id LIMIT 1), ''), true);

DO $$
BEGIN
  IF current_setting('verif.sem_ac') = '' OR current_setting('verif.coletas') = '' THEN
    RAISE EXCEPTION 'O banco precisa de uma pessoa ativa sem permissão do módulo e de outra com canManageColetas.';
  END IF;
  IF current_setting('verif.agendamentos')::int = 0 THEN
    RAISE EXCEPTION 'ac_agendamentos está vazia: a contagem não provaria nada.';
  END IF;
END $$;

-- 3. Logado SEM permissão do módulo: não lê, não grava, não chama as RPCs.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.sem_ac'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM public.ac_agendamentos;
  ASSERT v_qtd = 0, format('usuário sem permissão lê %s agendamento(s) de pacientes', v_qtd);

  SELECT count(*) INTO v_qtd FROM storage.objects WHERE bucket_id = 'ac-apoio-requisicoes';
  ASSERT v_qtd = 0, format('usuário sem permissão enxerga %s pedido(s) médico(s)', v_qtd);

  IF current_setting('verif.laudo') <> '' THEN
    -- Sem SELECT o UPDATE não acha a linha; conta 0.
    UPDATE public.ac_laudos SET id = id WHERE id = current_setting('verif.laudo')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    ASSERT v_qtd = 0, 'usuário sem permissão altera laudo';
  END IF;

  BEGIN
    PERFORM public.registrar_checkin(gen_random_uuid(), 'verificacao', 'liberado', NULL, NULL);
    RAISE EXCEPTION 'registrar_checkin não pediu permissão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
            WHEN raise_exception THEN
              RAISE EXCEPTION 'registrar_checkin chegou à lógica sem permissão (%)', SQLERRM;
  END;

  BEGIN
    PERFORM public.cancelar_agendamento(gen_random_uuid(), 'verificacao', NULL);
    RAISE EXCEPTION 'cancelar_agendamento não pediu permissão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
            WHEN raise_exception THEN
              RAISE EXCEPTION 'cancelar_agendamento chegou à lógica sem permissão (%)', SQLERRM;
  END;
  RAISE NOTICE 'ok: sem permissão do módulo não lê pacientes nem pedidos, não altera laudo, não chama as RPCs';
END $$;
RESET ROLE;

-- 4. Só canViewAnalisesClinicas (ex.: Faturamento): lê tudo, não grava.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', nullif(current_setting('verif.so_ver'), ''))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  IF current_setting('verif.so_ver') = '' THEN
    RAISE NOTICE 'pulado: nenhuma pessoa só com canViewAnalisesClinicas neste banco';
    RETURN;
  END IF;
  SELECT count(*) INTO v_qtd FROM public.ac_agendamentos;
  ASSERT v_qtd = current_setting('verif.agendamentos')::int,
    format('quem só visualiza lê %s de %s agendamentos', v_qtd, current_setting('verif.agendamentos'));

  IF current_setting('verif.laudo') <> '' THEN
    UPDATE public.ac_laudos SET id = id WHERE id = current_setting('verif.laudo')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    ASSERT v_qtd = 0, 'quem só visualiza altera laudo';
  END IF;
  RAISE NOTICE 'ok: só canViewAnalisesClinicas lê os % agendamentos e não altera laudo', v_qtd;
END $$;
RESET ROLE;

-- 5. canManageColetas: continua lendo, gravando, vendo os pedidos e chamando as RPCs.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.coletas'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM public.ac_agendamentos;
  ASSERT v_qtd = current_setting('verif.agendamentos')::int,
    format('canManageColetas lê %s de %s agendamentos', v_qtd, current_setting('verif.agendamentos'));

  SELECT count(*) INTO v_qtd FROM storage.objects WHERE bucket_id = 'ac-apoio-requisicoes';
  ASSERT v_qtd = current_setting('verif.pedidos')::int,
    format('canManageColetas enxerga %s de %s pedidos médicos', v_qtd, current_setting('verif.pedidos'));

  IF current_setting('verif.laudo') <> '' THEN
    UPDATE public.ac_laudos SET id = id WHERE id = current_setting('verif.laudo')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    ASSERT v_qtd = 1, 'canManageColetas deixou de alterar laudo';
  END IF;

  -- Passa da checagem e para em "não encontrado" (id inexistente).
  BEGIN
    PERFORM public.registrar_checkin(gen_random_uuid(), 'verificacao', 'liberado', NULL, NULL);
    RAISE EXCEPTION 'registrar_checkin aceitou um id inexistente';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM LIKE '%não encontrado%', format('registrar_checkin falhou por outro motivo: %s', SQLERRM);
  END;
  RAISE NOTICE 'ok: canManageColetas lê, grava, vê os pedidos e chama registrar_checkin';
END $$;
RESET ROLE;

ROLLBACK;
