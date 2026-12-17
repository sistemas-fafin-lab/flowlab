-- ============================================================================
-- Alçadas de aprovação: fecha a leitura sem login.
--
-- Achado em 09/12/2026 (.scratch/refactor/issues/31): a view antiga
-- user_approval_limits_with_profile, que nenhum código usa, rodava com as
-- permissões do dono (sem security_invoker), ignorando a RLS, e o papel anon
-- tinha todas as permissões nela. Com a chave anônima do site era possível ler
-- nome, e-mail, departamento e alçada de quem aprova cotações, sem login.
-- Confirmado no teste (37 linhas) e na produção (43 linhas).
--
-- Depois desta migration:
-- - a view user_approval_limits_with_profile deixa de existir;
-- - a user_approval_limits_with_details, que o app usa (Usuários e Cotações),
--   passa a rodar com as permissões de quem consulta (security_invoker), ou seja,
--   pela RLS das tabelas por trás. Quem está logado continua vendo o mesmo,
--   porque essas tabelas são legíveis por qualquer usuário logado;
-- - anon não tem permissão na user_approval_limits_with_details (já não tinha).
-- ============================================================================

BEGIN;

DROP VIEW IF EXISTS public.user_approval_limits_with_profile;

ALTER VIEW public.user_approval_limits_with_details SET (security_invoker = on);
REVOKE ALL ON public.user_approval_limits_with_details FROM anon;

COMMIT;
