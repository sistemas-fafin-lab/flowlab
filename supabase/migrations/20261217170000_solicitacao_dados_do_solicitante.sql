-- ═══════════════════════════════════════════════════════════════════════════════
-- Solicitação com os dados de quem grava (issue 28, revisão)
-- Migration: 20261217170000_solicitacao_dados_do_solicitante.sql
-- Complementa 20261217150000_periodo_de_solicitacoes_no_banco.sql: vão juntas para produção,
-- nesta ordem.
--
-- A revisão de 17/12 achou um furo que 20261217150000 deixou: "em nome próprio" só conferia
-- requested_by_user_id. requested_by (o nome na tela), department (que dá acesso de edição
-- ao setor, requests_update_quem_ve) e request_date aceitavam qualquer valor no INSERT.
--
-- O app sempre grava o nome e o departamento do perfil de quem está logado e a data de hoje.
-- Aqui o banco passa a fazer o mesmo: no INSERT pelo app logado, requested_by, department e
-- request_date vêm do perfil e do dia de hoje em São Paulo (o app mandava a data UTC, que
-- depois das 21h já era o dia seguinte). O servidor (service role, sem auth.uid()) não passa
-- por esta regra.
--
-- Trocar SC por SM depois de gravar (para fugir do período) já é recusado pelo
-- requests_proteger_decisao_sc (20261020230000).
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Dados de quem grava ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.requests_dados_do_solicitante()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nome text;
  v_departamento text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT up.name, up.department INTO v_nome, v_departamento
    FROM public.user_profiles up
   WHERE up.id = auth.uid();

  -- Os mesmos valores que o app manda (userProfile.name || '' e department || '').
  NEW.requested_by := COALESCE(v_nome, '');
  NEW.department   := COALESCE(v_departamento, '');
  NEW.request_date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.requests_dados_do_solicitante() FROM PUBLIC, anon, authenticated;

-- O nome começa com "a_" para rodar antes dos outros gatilhos BEFORE INSERT (ordem alfabética).
DROP TRIGGER IF EXISTS trigger_requests_a_dados_do_solicitante ON public.requests;
CREATE TRIGGER trigger_requests_a_dados_do_solicitante
  BEFORE INSERT ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.requests_dados_do_solicitante();

COMMIT;
