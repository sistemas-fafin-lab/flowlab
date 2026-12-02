-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: a chave pública não lista os buckets de anexos
-- Migration verificada: 20261202170000_anexos_sem_listagem_anonima.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_anexos_sem_listagem_anonima.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261202170000_anexos_sem_listagem_anonima.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_anexos_sem_listagem_anonima.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- Só lê storage.objects (contagens); nada é gravado.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Nenhuma policy de leitura de storage.objects para PUBLIC/anon cobre esses buckets.
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(policyname, ', ')
    INTO v_lista
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND cmd IN ('SELECT', 'ALL')
     AND roles && ARRAY['public', 'anon']::name[]
     AND (qual IS NULL
          OR qual ~ '(payment-attachments|request-attachments|it-attachments|maintenance-images|maintenance-attachments)');
  ASSERT v_lista IS NULL, format('policies de leitura que ainda valem para anon: %s', v_lista);
  RAISE NOTICE 'ok: nenhuma policy de leitura para anon nos buckets de anexos';
END $$;

-- Totais reais, contados como dono, para comparar com o que cada papel enxerga.
SELECT set_config('verif.total',
  (SELECT count(*)::text FROM storage.objects
    WHERE bucket_id IN ('payment-attachments', 'request-attachments', 'it-attachments',
                        'maintenance-images', 'maintenance-attachments')), true);

-- 2. Anônimo não enxerga nenhum objeto desses buckets (é o que a listagem usa).
SELECT set_config('request.jwt.claims', '{"role": "anon"}', true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM storage.objects
   WHERE bucket_id IN ('payment-attachments', 'request-attachments', 'it-attachments',
                       'maintenance-images', 'maintenance-attachments');
  ASSERT v_qtd = 0, format('anon enxerga %s objeto(s) dos buckets de anexos', v_qtd);
  RAISE NOTICE 'ok: anon não enxerga objetos dos buckets de anexos';
END $$;
RESET ROLE;

-- 3. Logado continua enxergando tudo (remove() do app pede SELECT).
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated',
                    'sub', (SELECT id::text FROM public.user_profiles
                             WHERE deleted_at IS NULL AND disabled_at IS NULL ORDER BY id LIMIT 1))::text,
  true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  SELECT count(*) INTO v_qtd FROM storage.objects
   WHERE bucket_id IN ('payment-attachments', 'request-attachments', 'it-attachments',
                       'maintenance-images', 'maintenance-attachments');
  ASSERT v_qtd = current_setting('verif.total')::int,
    format('usuário logado enxerga %s de %s objetos', v_qtd, current_setting('verif.total'));
  RAISE NOTICE 'ok: usuário logado enxerga os % objetos', v_qtd;
END $$;
RESET ROLE;

ROLLBACK;
