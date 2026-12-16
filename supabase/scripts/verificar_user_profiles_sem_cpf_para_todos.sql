-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: CPF, nascimento e snapshot de user_profiles fora do alcance de todos
-- Migration verificada: 20261202190000_user_profiles_sem_cpf_para_todos.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_user_profiles_sem_cpf_para_todos.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202190000_user_profiles_sem_cpf_para_todos.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_user_profiles_sem_cpf_para_todos.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- A única escrita (UPDATE do CPF pelo administrador, para o mesmo valor) é desfeita
-- pelo ROLLBACK.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Catálogo: authenticated e anon não leem as três colunas.
DO $$
DECLARE
  v_papel text;
  v_col text;
BEGIN
  FOREACH v_papel IN ARRAY ARRAY['authenticated', 'anon'] LOOP
    FOREACH v_col IN ARRAY ARRAY['cpf', 'birth_date', 'deleted_snapshot'] LOOP
      ASSERT NOT has_column_privilege(v_papel, 'public.user_profiles', v_col, 'SELECT'),
        format('%s lê user_profiles.%s', v_papel, v_col);
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ok: authenticated e anon sem SELECT em cpf, birth_date e deleted_snapshot';
END $$;

SELECT set_config('verif.total', (SELECT count(*)::text FROM public.user_profiles), true);
SELECT set_config('verif.comum',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND NOT public.user_has_permission(id, 'canManageUsers')
      AND NOT public.user_has_permission(id, 'canViewColaboradores')
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.admin',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND public.user_has_permission(id, 'canManageUsers')
      -- a policy de UPDATE de outro perfil exige canManageRoles
      AND public.user_has_permission(id, 'canManageRoles')
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.alvo',
  coalesce((SELECT id::text FROM public.user_profiles WHERE cpf IS NOT NULL AND deleted_at IS NULL
             AND id::text <> current_setting('verif.admin') ORDER BY id LIMIT 1), ''), true);

DO $$
BEGIN
  IF current_setting('verif.comum', true) IS NULL OR current_setting('verif.admin', true) IS NULL THEN
    RAISE EXCEPTION 'O banco precisa de uma pessoa ativa com canManageUsers e de outra sem.';
  END IF;
END $$;

-- 2. Usuário comum: não lê o CPF de ninguém (nem o próprio), mas o diretório e o
--    próprio perfil continuam funcionando (colunas usadas por AuthContext).
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.comum'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  BEGIN
    SELECT count(cpf) INTO v_qtd FROM public.user_profiles;
    RAISE EXCEPTION 'usuário comum lê % CPF(s) de colaboradores', v_qtd;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.usuarios_cpfs();
    RAISE EXCEPTION 'usuário comum chama usuarios_cpfs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
            WHEN undefined_function THEN NULL;
  END;

  SELECT count(*) INTO v_qtd FROM public.user_profiles;
  ASSERT v_qtd = current_setting('verif.total')::int,
    format('diretório quebrou: usuário comum vê %s de %s perfis', v_qtd, current_setting('verif.total'));

  PERFORM id, email, name, department, created_at, updated_at, custom_role_id, deleted_at, disabled_at
     FROM public.user_profiles WHERE id = current_setting('verif.comum')::uuid;
  PERFORM id, name FROM public.active_user_profiles;
  RAISE NOTICE 'ok: usuário comum não lê CPF; diretório (% perfis) e próprio perfil funcionam', v_qtd;
END $$;
RESET ROLE;

-- 3. canManageUsers: lê os CPFs pela RPC e continua gravando o CPF de outra pessoa.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.admin'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM public.usuarios_cpfs();
  ASSERT v_qtd = current_setting('verif.total')::int,
    format('usuarios_cpfs devolve %s de %s perfis', v_qtd, current_setting('verif.total'));

  IF current_setting('verif.alvo') <> '' THEN
    -- Mesmo valor: passa pelos gatilhos sem mudar nada (cpf não é DISTINCT).
    UPDATE public.user_profiles up
       SET cpf = c.cpf, updated_at = now()
      FROM public.usuarios_cpfs() c
     WHERE c.id = up.id AND up.id = current_setting('verif.alvo')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    ASSERT v_qtd = 1, 'canManageUsers deixou de gravar o CPF de outra pessoa';
  END IF;
  RAISE NOTICE 'ok: canManageUsers lê os CPFs pela RPC e grava o CPF';
END $$;
RESET ROLE;

ROLLBACK;
