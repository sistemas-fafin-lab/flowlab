-- ═══════════════════════════════════════════════════════════════════════════════
-- Nome do usuário corrigido por quem gerencia usuários (issue 32)
-- Migration: 20261217160000_usuario_definir_nome.sql
--
-- Levantamento de 17/12/2026 em produção (.scratch/refactor/issues/32): o cargo Supervisor
-- de RH tem canManageUsers sem canManageRoles. Na gestão de Usuários, o UPDATE direto em
-- user_profiles (nome e cargo) exige canManageRoles; sem ela a RLS esconde a linha, o
-- UPDATE altera 0 linhas sem erro e a tela dizia "Usuário atualizado com sucesso!".
--
-- Decisão do usuário (17/12): quem gerencia usuários pode corrigir o nome dos colegas;
-- cargo continua só com canManageRoles (a tela deixa o seletor só leitura).
--
-- Esta RPC grava só o nome. Não abre o UPDATE da tabela: cargo, departamento, e-mail, CPF e
-- situação continuam protegidos pela RLS e por perm_protege_perfil.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE OR REPLACE FUNCTION public.usuario_definir_nome(p_user uuid, p_nome text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nome text := btrim(regexp_replace(COALESCE(p_nome, ''), '\s+', ' ', 'g'));
BEGIN
  IF NOT (public.current_user_has_permission('canManageUsers')
          OR public.current_user_has_permission('canManageRoles')) THEN
    RAISE EXCEPTION 'Sem permissão para alterar o nome de um usuário.' USING ERRCODE = '42501';
  END IF;
  IF v_nome = '' THEN
    RAISE EXCEPTION 'Informe o nome.' USING ERRCODE = '22023';
  END IF;
  IF length(v_nome) > 200 THEN
    RAISE EXCEPTION 'Nome muito longo (até 200 caracteres).' USING ERRCODE = '22023';
  END IF;

  UPDATE public.user_profiles
     SET name = v_nome, updated_at = now()
   WHERE id = p_user
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

COMMENT ON FUNCTION public.usuario_definir_nome(uuid, text) IS
  'Corrige o nome de um usuário (canManageUsers ou canManageRoles). Só o nome: o resto do perfil segue a RLS e perm_protege_perfil (20261217160000).';

REVOKE ALL ON FUNCTION public.usuario_definir_nome(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usuario_definir_nome(uuid, text) TO authenticated;

COMMIT;
