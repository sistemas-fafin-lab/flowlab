-- ═══════════════════════════════════════════════════════════════════════════════
-- user_profiles: CPF, nascimento e snapshot de exclusão fechados de novo (S-08)
-- Migration: 20261203100000_user_profiles_fechar_cpf_de_novo.sql
--
-- Desfaz 20261202220000_user_profiles_reabrir_leitura.sql, que devolveu SELECT na
-- tabela inteira a authenticated para destravar o app do WhatsApp (WAHA_LAB_TI), que
-- lia o perfil com select('*'). O WAHA_LAB_TI passou a pedir colunas explícitas no
-- commit f5c5d80 (server.js /api/auth/login e lib/auth/supabaseAdaptadores.js).
--
-- Volta ao privilégio por coluna de 20261202190000: authenticated lê todas as colunas
-- menos cpf, birth_date e deleted_snapshot. usuarios_cpfs(), active_user_profiles e
-- user_profiles_cpf_pendente não mudam (continuam como 20261202190000 deixou).
--
-- Antes de aplicar: o WAHA_LAB_TI com f5c5d80 no ar e nenhum outro sistema com
-- "permission denied for table user_profiles" nos logs do Postgres entre a aplicação
-- de 20261202190000 e o GRANT de 20261202220000.
--
-- Verificação: supabase/scripts/verificar_user_profiles_sem_cpf_para_todos.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

REVOKE SELECT ON public.user_profiles FROM authenticated, anon;
GRANT SELECT (id, email, name, role, created_at, updated_at, department, custom_role_id,
              deleted_at, is_active, disabled_at)
  ON public.user_profiles TO authenticated;

COMMIT;
