-- ═══════════════════════════════════════════════════════════════════════════════
-- Período de solicitações valendo no banco (issue 28)
-- Migration: 20261217150000_periodo_de_solicitacoes_no_banco.sql
--
-- Levantamento de 17/12/2026 em produção (.scratch/refactor/issues/28):
--   • request_periods tinha uma política única (ALL, true/true): qualquer logado mudava o
--     período pela API. anon e authenticated tinham todos os privilégios, inclusive TRUNCATE.
--   • Duas linhas da Área Técnica: 'Área técnica' (a que o app lê) e 'Área Técnica' (que
--     nenhum usuário tem como departamento). O índice único diferencia maiúsculas.
--   • Só a tela barrava SM fora do período; a SM é gravada direto em requests.
--   • O INSERT de requests era WITH CHECK (true): qualquer logado gravava solicitação em
--     nome de outra pessoa. O app grava sempre requested_by_user_id = quem está logado.
--
-- Decisões do usuário (17/12):
--   1. Período: leitura para logado, gravação só com canConfigureRequestPeriods.
--   2. A linha 'Área Técnica' sai; departamento único sem diferenciar maiúsculas.
--   3. Período que vira o mês (ex.: 25 a 5) passa a valer: do dia 25 ao fim do mês e do 1 ao 5.
--   4. O banco barra SM fora do período, com a mesma regra da tela: o departamento do perfil
--      de quem grava escolhe o período, o dia é o de São Paulo, e quem tem canApproveRequests
--      não é barrado. Sem período configurado, está aberto.
--   5. Solicitação só em nome próprio.
--
-- As regras de período e de departamento estão também em
-- src/modules/solicitacoes/domain/periodo.ts: mude os dois juntos.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Quem lê e quem grava o período ────────────────────────────────────────
DROP POLICY IF EXISTS "ALL" ON public.request_periods;

CREATE POLICY request_periods_select ON public.request_periods
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY request_periods_insert ON public.request_periods
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_has_permission('canConfigureRequestPeriods')));

CREATE POLICY request_periods_update ON public.request_periods
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_has_permission('canConfigureRequestPeriods')))
  WITH CHECK ((SELECT public.current_user_has_permission('canConfigureRequestPeriods')));

CREATE POLICY request_periods_delete ON public.request_periods
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_has_permission('canConfigureRequestPeriods')));

REVOKE ALL ON public.request_periods FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.request_periods FROM authenticated;

-- ─── 2. Uma linha por departamento, sem diferenciar maiúsculas ───────────────
DELETE FROM public.request_periods WHERE department = 'Área Técnica';

-- unique_department (exato) continua: o upsert da tela usa ON CONFLICT (department).
CREATE UNIQUE INDEX IF NOT EXISTS request_periods_department_lower_key
  ON public.request_periods (lower(department));

-- ─── 3. Regra do período (igual a periodo.ts) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.solicitacao_periodo_aberto(p_inicio integer, p_fim integer, p_dia integer)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_inicio <= p_fim THEN p_dia BETWEEN p_inicio AND p_fim
    ELSE p_dia >= p_inicio OR p_dia <= p_fim
  END;
$$;

COMMENT ON FUNCTION public.solicitacao_periodo_aberto(integer, integer, integer) IS
  'Se o dia está no período (inclusive). Início maior que o fim vira o mês: 25 a 5 vale de 25 ao fim do mês e de 1 a 5. Igual a periodoAberto em src/modules/solicitacoes/domain/periodo.ts.';

CREATE OR REPLACE FUNCTION public.solicitacao_periodo_do_departamento(p_departamento text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_departamento IN ('Área técnica', 'Biologia Molecular', 'Qualidade', 'Transporte') THEN 'Área técnica'
    ELSE 'general'
  END;
$$;

COMMENT ON FUNCTION public.solicitacao_periodo_do_departamento(text) IS
  'Qual período vale para o departamento. Igual a departamentoDoPeriodo em src/modules/solicitacoes/domain/periodo.ts.';

-- ─── 4. SM fora do período é recusada ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.requests_sm_no_periodo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_departamento text;
  v_inicio integer;
  v_fim integer;
  v_dia integer := extract(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::integer;
BEGIN
  -- Só o que vem do app logado; o servidor (service role) não passa por aqui.
  IF NEW.type IS DISTINCT FROM 'SM' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.current_user_has_permission('canApproveRequests') THEN
    RETURN NEW;
  END IF;

  SELECT up.department INTO v_departamento FROM public.user_profiles up WHERE up.id = auth.uid();

  SELECT rp.start_day, rp.end_day INTO v_inicio, v_fim
    FROM public.request_periods rp
   WHERE rp.department = public.solicitacao_periodo_do_departamento(v_departamento);

  IF FOUND AND NOT public.solicitacao_periodo_aberto(v_inicio, v_fim, v_dia) THEN
    RAISE EXCEPTION 'Solicitações de Material só são permitidas entre os dias % e % de cada mês.', v_inicio, v_fim
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.requests_sm_no_periodo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_requests_sm_no_periodo ON public.requests;
CREATE TRIGGER trigger_requests_sm_no_periodo
  BEFORE INSERT ON public.requests
  FOR EACH ROW EXECUTE FUNCTION public.requests_sm_no_periodo();

-- ─── 5. Solicitação só em nome próprio ────────────────────────────────────────
DROP POLICY IF EXISTS "Allow authenticated users to insert requests" ON public.requests;
DROP POLICY IF EXISTS requests_insert_proprio ON public.requests;
CREATE POLICY requests_insert_proprio ON public.requests
  FOR INSERT TO authenticated
  WITH CHECK (requested_by_user_id = (SELECT auth.uid()));

COMMENT ON POLICY requests_insert_proprio ON public.requests IS
  'Grava solicitação só em nome próprio (20261217150000).';

COMMIT;
