-- ═══════════════════════════════════════════════════════════════════════════════
-- user_profiles: CPF, nascimento e snapshot de exclusão saem do alcance de todos
-- Migration: 20261202190000_user_profiles_sem_cpf_para_todos.sql
--
-- Auditoria de segurança de 02/12/2026, S-08. A policy "Allow authenticated users to
-- read all profiles" (20250616124417_billowing_garden.sql) deixa qualquer usuário
-- logado, de qualquer cargo, ler todas as linhas de user_profiles. Nome, e-mail e
-- departamento são o diretório interno que muitas telas usam (notificações, quem pediu,
-- responsáveis), mas a mesma leitura entregava o CPF de todos os colaboradores (63 de
-- 73 perfis em 02/12/2026), a data de nascimento e o deleted_snapshot (cópia do perfil
-- excluído).
--
-- RLS é por linha, então a leitura dessas três colunas sai por privilégio de coluna:
--   • authenticated/anon perdem SELECT na tabela inteira e recebem SELECT em todas as
--     colunas, menos cpf, birth_date e deleted_snapshot. INSERT/UPDATE não mudam (a tela
--     de usuários continua gravando o CPF; perm_protege_perfil continua barrando quem
--     tenta trocar o próprio CPF).
--   • Quem tem canManageUsers lê os CPFs pela RPC usuarios_cpfs() (tela de usuários).
--   • user_profiles_cpf_pendente lê up.* (linha inteira) e já filtra por
--     canViewColaboradores no WHERE; passa a rodar como dona (security_invoker = off)
--     para continuar funcionando para o RH.
--   • active_user_profiles (security_invoker, SELECT *) passaria a falhar para qualquer
--     consulta, porque a view referencia as três colunas. É recriada sem elas, com o
--     mesmo filtro, as mesmas opções e os mesmos privilégios de 20261109120000. O único
--     uso no app (useResponsaveisTI) pede id e name.
--
-- Front alterado junto: AuthContext e UserManagement deixam de pedir select('*').
--
-- ATENÇÃO para migrations futuras: como o SELECT agora é por coluna, uma coluna nova em
-- user_profiles NÃO fica legível para authenticated até um GRANT SELECT (coluna) explícito.
--
-- Verificação: supabase/scripts/verificar_user_profiles_sem_cpf_para_todos.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

REVOKE SELECT ON public.user_profiles FROM authenticated, anon;
GRANT SELECT (id, email, name, role, created_at, updated_at, department, custom_role_id,
              deleted_at, is_active, disabled_at)
  ON public.user_profiles TO authenticated;

-- Tela de usuários (canManageUsers): CPFs de todos os perfis.
CREATE OR REPLACE FUNCTION public.usuarios_cpfs()
RETURNS TABLE (id uuid, cpf text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.current_user_has_permission('canManageUsers') THEN
    RAISE EXCEPTION 'Permissão negada: requer canManageUsers.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT up.id, up.cpf::text FROM public.user_profiles up;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.usuarios_cpfs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usuarios_cpfs() TO authenticated, service_role;

COMMENT ON FUNCTION public.usuarios_cpfs() IS
  'CPF de cada user_profile, só para canManageUsers (a coluna cpf não é legível por authenticated).';

-- Diretório de perfis ativos, sem as três colunas. Nada depende da view.
DROP VIEW IF EXISTS public.active_user_profiles;
CREATE VIEW public.active_user_profiles
WITH (security_invoker = true) AS
SELECT id, email, name, role, created_at, updated_at, department, custom_role_id,
       deleted_at, is_active, disabled_at
  FROM public.user_profiles
 WHERE deleted_at IS NULL;
REVOKE ALL ON public.active_user_profiles FROM PUBLIC, anon;
GRANT SELECT ON public.active_user_profiles TO authenticated;
COMMENT ON VIEW public.active_user_profiles IS 'Perfis ativos (exclui removidos), sem cpf, birth_date e deleted_snapshot. Use na aplicação em listagens.';

-- RH: a view lê up.* e se filtra por canViewColaboradores no próprio WHERE.
ALTER VIEW public.user_profiles_cpf_pendente SET (security_invoker = off);

COMMIT;
