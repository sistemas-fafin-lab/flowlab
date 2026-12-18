-- ═══════════════════════════════════════════════════════════════════════════════
-- Bloqueio de login sem 'infinity'
-- Migration: 20261217120000_banimento_sem_infinity.sql
--
-- Problema: desativar e remover usuário gravavam auth.users.banned_until = 'infinity'.
-- O Auth do Supabase (GoTrue, em Go) não converte 'infinity' para data e quebra ao
-- ler a linha. Quem estava bloqueado via "Database error querying schema" na tela de
-- login, em vez de "usuário bloqueado", e a listagem de usuários da API de admin
-- (auth.admin.listUsers) falhava inteira com "Database error finding users".
-- Em 17/12/2026 eram 16 contas assim em produção (6 desativadas, 10 removidas).
--
-- Correção: o bloqueio passa a ser uma data finita bem distante, 2999-12-31 UTC.
--   1. deactivate_user e soft_delete_user: iguais às de 20261015180000 (conferidas com
--      as de produção), só com a data no lugar de 'infinity'.
--   2. As linhas que já estão com 'infinity' passam para a mesma data.
-- reactivate_user e restore_user zeram banned_until (NULL) e não mudam.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Funções ─────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.deactivate_user(p_user_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile user_profiles%ROWTYPE;
BEGIN
  PERFORM public.assert_can_manage_users();

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode desativar o próprio usuário.';
  END IF;

  SELECT * INTO v_profile FROM user_profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil não encontrado: %', p_user_id;
  END IF;

  IF v_profile.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Usuário % foi removido — use restore_user() antes de desativá-lo.', p_user_id;
  END IF;

  IF v_profile.disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Usuário % já está desativado desde %.', p_user_id, v_profile.disabled_at;
  END IF;

  IF public.perm_ultimo_que_gerencia_cargos(p_user_id) THEN
    RAISE EXCEPTION 'Esta é a última pessoa ativa com a permissão Gerenciar cargos. Dê essa permissão a outra pessoa antes de desativá-la.';
  END IF;

  UPDATE auth.users
     SET banned_until = '2999-12-31 00:00:00+00'::timestamptz,
         updated_at   = NOW()
   WHERE id = p_user_id;

  -- Revoga acessos já emitidos (o JWT atual continuaria válido até expirar)
  DELETE FROM auth.sessions       WHERE user_id = p_user_id;
  DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::text;

  UPDATE user_profiles
     SET disabled_at = NOW(),
         updated_at  = NOW()
   WHERE id = p_user_id;

  RETURN format('Usuário desativado: %s <%s>. O login foi bloqueado; reative quando quiser.', v_profile.name, v_profile.email);
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_user(p_user_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile     user_profiles%ROWTYPE;
  v_auth        auth.users%ROWTYPE;
  v_dummy_email TEXT;
  v_snapshot    JSONB;
BEGIN
  PERFORM public.assert_can_delete_users();

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode remover o próprio usuário.';
  END IF;

  SELECT * INTO v_profile FROM user_profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil não encontrado: %', p_user_id;
  END IF;

  IF v_profile.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Usuário % já foi removido em %.', p_user_id, v_profile.deleted_at;
  END IF;

  -- Não deixar o sistema sem quem dá permissões
  IF public.perm_ultimo_que_gerencia_cargos(p_user_id) THEN
    RAISE EXCEPTION 'Esta é a última pessoa ativa com a permissão Gerenciar cargos. Dê essa permissão a outra pessoa antes de removê-la.';
  END IF;

  SELECT * INTO v_auth FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não existe em auth.users: %', p_user_id;
  END IF;

  v_dummy_email := 'deleted_' || p_user_id || '@deleted.flowlab.local';

  v_snapshot := (to_jsonb(v_profile) - 'deleted_snapshot' - 'is_active' - 'deleted_at')
    || jsonb_build_object(
         'profile_email',      v_profile.email,
         'auth_email',         v_auth.email,
         'email_confirmed_at', v_auth.email_confirmed_at,
         'raw_user_meta_data', v_auth.raw_user_meta_data,
         'raw_app_meta_data',  v_auth.raw_app_meta_data,
         'deleted_by',         auth.uid(),
         'deleted_at',         NOW()
       );

  UPDATE auth.users
     SET email                      = v_dummy_email,
         encrypted_password         = '',
         email_confirmed_at         = NULL,
         banned_until               = '2999-12-31 00:00:00+00'::timestamptz,
         phone                      = NULL,
         phone_confirmed_at         = NULL,
         confirmation_token         = '',
         recovery_token             = '',
         reauthentication_token     = '',
         email_change               = '',
         email_change_token_new     = '',
         email_change_token_current = '',
         is_super_admin             = FALSE,
         raw_user_meta_data         = jsonb_build_object('deleted', true, 'deleted_at', NOW()),
         raw_app_meta_data          = COALESCE(raw_app_meta_data, '{}'::jsonb)
                                      || jsonb_build_object('deleted', true),
         updated_at                 = NOW()
   WHERE id = p_user_id;

  UPDATE auth.identities
     SET identity_data = identity_data || jsonb_build_object('email', v_dummy_email),
         updated_at    = NOW()
   WHERE user_id = p_user_id;

  DELETE FROM auth.sessions       WHERE user_id = p_user_id;
  DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::text;

  UPDATE user_profiles
     SET email            = v_dummy_email,
         name             = 'Usuário Removido',
         department       = NULL,
         cpf              = NULL,
         custom_role_id   = NULL,
         deleted_at       = NOW(),
         deleted_snapshot = v_snapshot,
         updated_at       = NOW()
   WHERE id = p_user_id;

  IF v_profile.cpf IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM user_profiles
        WHERE cpf = v_profile.cpf AND id <> p_user_id AND deleted_at IS NULL
     )
  THEN
    UPDATE user_whitelist
       SET activity = FALSE, updated_at = NOW()
     WHERE cpf = v_profile.cpf;
  END IF;

  DELETE FROM user_notifications   WHERE user_id = p_user_id;
  DELETE FROM user_approval_limits WHERE user_id = p_user_id;

  RETURN format(
    'Usuário removido: %s <%s>. UUID %s preservado; chamados, projetos, aprovações e comentários mantidos. Restaure com: SELECT restore_user(''%s'');',
    v_snapshot ->> 'name', v_snapshot ->> 'auth_email', p_user_id, p_user_id
  );
END;
$$;

-- ─── 2. Contas já bloqueadas com 'infinity' ─────────────────────────────────────
-- Só a data muda; quem está bloqueado continua bloqueado. updated_at não é tocado
-- para não parecer que a conta foi mexida hoje.

UPDATE auth.users
   SET banned_until = '2999-12-31 00:00:00+00'::timestamptz
 WHERE banned_until = 'infinity'::timestamptz;

COMMIT;
