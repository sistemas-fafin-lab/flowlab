-- ═══════════════════════════════════════════════════════════════════════════════
-- Anexos de pagamento, requisição e TI: a chave pública deixa de listar os buckets
-- Migration: 20261202170000_anexos_sem_listagem_anonima.sql
--
-- Os buckets payment-attachments, request-attachments e it-attachments são públicos
-- e tinham uma policy de SELECT em storage.objects para PUBLIC:
--   • payment_attachments_select  (20260310120000_fix_payment_attachments_storage_rls.sql)
--   • request_attachments_select  (20260310130000_multi_attachments.sql)
--   • it_attachments_select       (20260424130000_it_requests_attachments.sql)
-- Com só a chave pública do site, qualquer pessoa listava os buckets inteiros
-- (POST /storage/v1/object/list) e baixava cada arquivo pela URL pública: boletos,
-- notas e anexos de pagamento, anexos de compras e prints de chamados de TI. Em
-- 02/12/2026 a listagem anônima devolvia 159 anexos de pagamento, 71 de requisição
-- e as 19 pastas de usuário do bucket de TI. O mesmo valia para maintenance-images
-- (policy criada à mão no painel) e para a policy órfã de maintenance-attachments.
--
-- O SELECT passa a valer só para quem está logado. O app nunca lista esses buckets;
-- só envia, monta a URL pública e apaga (remove() pede SELECT + DELETE, e quem apaga
-- está logado). As URLs públicas já gravadas continuam abrindo: download de bucket
-- público não passa pela RLS e exige saber o nome do arquivo.
--
-- Fora do escopo (ver auditoria de 02/12/2026, S-05): tornar os buckets privados com
-- URL assinada, e limitar quem apaga (hoje qualquer usuário logado apaga qualquer
-- anexo de pagamento e de requisição).
--
-- Verificação: supabase/scripts/verificar_anexos_sem_listagem_anonima.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP POLICY IF EXISTS "payment_attachments_select" ON storage.objects;
CREATE POLICY "payment_attachments_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'payment-attachments');

DROP POLICY IF EXISTS "request_attachments_select" ON storage.objects;
CREATE POLICY "request_attachments_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'request-attachments');

-- it-attachments já tem it_attachments_storage_select (TO authenticated, 20260416130000).
DROP POLICY IF EXISTS "it_attachments_select" ON storage.objects;

-- Mesmo padrão nos buckets de manutenção. Essas policies foram criadas à mão no painel
-- (em 20260212120000_maintenance_requests.sql elas só aparecem comentadas); o app
-- (useMaintenanceRequest.ts) também não lista esses buckets.
DROP POLICY IF EXISTS "Allow public read on maintenance-images" ON storage.objects;
CREATE POLICY "Allow authenticated read on maintenance-images" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'maintenance-images');

DROP POLICY IF EXISTS "Allow public read on maintenance-attachments" ON storage.objects;
CREATE POLICY "Allow authenticated read on maintenance-attachments" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'maintenance-attachments');

COMMIT;
