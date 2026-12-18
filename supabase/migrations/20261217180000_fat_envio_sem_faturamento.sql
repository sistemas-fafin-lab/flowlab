-- ═══════════════════════════════════════════════════════════════════════════════
-- Calendário de envios: "Não houve faturamento"
-- (.scratch/faturamento-calendario-envios/issues/09-sem-faturamento.md).
--
-- Alguns convênios ficam no calendário caso haja conta a enviar, mas em certos
-- períodos não há. A faturista encerra o agendamento como "sem faturamento", com um
-- motivo obrigatório: ele continua no calendário, sai dos Atrasados e do contador do
-- menu, e a sugestão do mês não o refaz.
--
-- 1. Colunas: sem_faturamento_motivo (o estado: preenchido = sem faturamento) e quem e
--    quando marcou (gravados por trigger, nunca pelo corpo). Enviado e sem faturamento
--    não convivem (CHECK).
-- 2. Trigger BEFORE: marcar enviado (à mão ou pela confirmação automática do apLIS)
--    limpa o "sem faturamento". Se o backup mostrar um lote do convênio na janela, o
--    agendamento passa a enviado sozinho; o histórico registra o "desfez".
-- 3. Histórico: ações "sem_faturamento" e "desfez_sem_faturamento".
-- 4. fat_envio_aplicar_sugestao: não remove o agendamento sem faturamento.
-- ═══════════════════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF to_regprocedure('public.fat_envio_aplicar_sugestao(text, uuid[], jsonb, uuid[])') IS NULL THEN
    RAISE EXCEPTION 'Função public.fat_envio_aplicar_sugestao não existe. Aplique 20261028180000_fat_envio_sugestao.sql antes desta migration.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'fat_envio_agendamentos' AND column_name = 'lotes_aplis'
  ) THEN
    RAISE EXCEPTION 'Coluna lotes_aplis não existe. Aplique 20261117150000_fat_envio_varios_lotes.sql antes desta migration.';
  END IF;
END $$;

-- ─── Colunas ──────────────────────────────────────────────────────────────────

ALTER TABLE public.fat_envio_agendamentos
  ADD COLUMN IF NOT EXISTS sem_faturamento_motivo   TEXT,
  ADD COLUMN IF NOT EXISTS sem_faturamento_por      UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS sem_faturamento_por_nome TEXT,
  ADD COLUMN IF NOT EXISTS sem_faturamento_em       TIMESTAMPTZ;

ALTER TABLE public.fat_envio_agendamentos
  DROP CONSTRAINT IF EXISTS fat_envio_agendamentos_sem_faturamento_motivo_check,
  ADD CONSTRAINT fat_envio_agendamentos_sem_faturamento_motivo_check
    CHECK (sem_faturamento_motivo IS NULL OR btrim(sem_faturamento_motivo) <> ''),
  DROP CONSTRAINT IF EXISTS fat_envio_agendamentos_enviado_ou_sem_faturamento_check,
  ADD CONSTRAINT fat_envio_agendamentos_enviado_ou_sem_faturamento_check
    CHECK (data_envio IS NULL OR sem_faturamento_motivo IS NULL);

COMMENT ON COLUMN public.fat_envio_agendamentos.sem_faturamento_motivo IS
  'Preenchido: não houve faturamento a enviar (status "sem faturamento"), com o motivo informado. Marcar enviado limpa.';

-- ─── Autoria e "enviado limpa sem faturamento" ───────────────────────────────
-- Roda depois de trigger_fat_envio_agendamentos_autoria (ordem alfabética), antes do CHECK.

CREATE OR REPLACE FUNCTION public.fat_envio_agendamentos_sem_faturamento()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.data_envio IS NOT NULL THEN
    NEW.sem_faturamento_motivo = NULL;
  END IF;

  IF NEW.sem_faturamento_motivo IS NULL THEN
    NEW.sem_faturamento_por = NULL;
    NEW.sem_faturamento_por_nome = NULL;
    NEW.sem_faturamento_em = NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.sem_faturamento_motivo IS DISTINCT FROM OLD.sem_faturamento_motivo THEN
    NEW.sem_faturamento_por = auth.uid();
    NEW.sem_faturamento_por_nome = public.fat_envio_nome_usuario();
    NEW.sem_faturamento_em = NOW();
  ELSE
    NEW.sem_faturamento_por = OLD.sem_faturamento_por;
    NEW.sem_faturamento_por_nome = OLD.sem_faturamento_por_nome;
    NEW.sem_faturamento_em = OLD.sem_faturamento_em;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_fat_envio_agendamentos_sem_faturamento ON public.fat_envio_agendamentos;
CREATE TRIGGER trigger_fat_envio_agendamentos_sem_faturamento
  BEFORE INSERT OR UPDATE ON public.fat_envio_agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.fat_envio_agendamentos_sem_faturamento();

-- ─── Histórico ────────────────────────────────────────────────────────────────

ALTER TABLE public.fat_envio_agendamento_historico
  DROP CONSTRAINT IF EXISTS fat_envio_agendamento_historico_acao_check,
  ADD CONSTRAINT fat_envio_agendamento_historico_acao_check
    CHECK (acao IN ('criou', 'moveu', 'marcou', 'desmarcou', 'confirmou_aplis', 'removeu',
                    'sem_faturamento', 'desfez_sem_faturamento'));

-- Igual a 20261117150000, com o "sem faturamento" antes do "marcou" (o desfez vem
-- primeiro quando a marcação de envio o limpa).
CREATE OR REPLACE FUNCTION public.fat_envio_agendamentos_historico()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_por      UUID := auth.uid();
  v_por_nome TEXT := public.fat_envio_nome_usuario();
  v_novos    INTEGER[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, depois, por, por_nome)
    VALUES (NEW.id, NEW.regra_id, NEW.data_prevista, 'criou',
            jsonb_build_object('data_prevista', NEW.data_prevista, 'origem', NEW.origem), v_por, v_por_nome);
    IF NEW.data_envio IS NOT NULL THEN
      INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, depois, por, por_nome)
      VALUES (NEW.id, NEW.regra_id, NEW.data_prevista, 'marcou', jsonb_build_object('data_envio', NEW.data_envio), v_por, v_por_nome);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, antes, depois, por, por_nome)
    VALUES (OLD.id, OLD.regra_id, OLD.data_prevista, 'removeu',
            jsonb_build_object('data_prevista', OLD.data_prevista, 'data_envio', OLD.data_envio, 'origem', OLD.origem),
            CASE WHEN current_setting('fat_envio.pela_sugestao', true) = 'on'
                 THEN jsonb_build_object('pela_sugestao', true) END,
            v_por, v_por_nome);
    RETURN OLD;
  END IF;

  IF NEW.data_prevista IS DISTINCT FROM OLD.data_prevista THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, antes, depois, por, por_nome)
    VALUES (NEW.id, NEW.regra_id, NEW.data_prevista, 'moveu',
            jsonb_build_object('data_prevista', OLD.data_prevista), jsonb_build_object('data_prevista', NEW.data_prevista), v_por, v_por_nome);
  END IF;

  IF NEW.sem_faturamento_motivo IS DISTINCT FROM OLD.sem_faturamento_motivo THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, antes, depois, por, por_nome)
    VALUES (NEW.id, NEW.regra_id, NEW.data_prevista,
            CASE WHEN NEW.sem_faturamento_motivo IS NULL THEN 'desfez_sem_faturamento' ELSE 'sem_faturamento' END,
            jsonb_build_object('motivo', OLD.sem_faturamento_motivo),
            jsonb_build_object('motivo', NEW.sem_faturamento_motivo, 'pelo_envio', NEW.data_envio IS NOT NULL),
            v_por, v_por_nome);
  END IF;

  IF NEW.data_envio IS DISTINCT FROM OLD.data_envio THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, antes, depois, por, por_nome)
    VALUES (NEW.id, NEW.regra_id, NEW.data_prevista,
            CASE WHEN NEW.data_envio IS NULL THEN 'desmarcou' ELSE 'marcou' END,
            jsonb_build_object('data_envio', OLD.data_envio), jsonb_build_object('data_envio', NEW.data_envio), v_por, v_por_nome);
  END IF;

  SELECT COALESCE(array_agg(l ORDER BY l), '{}') INTO v_novos
    FROM unnest(NEW.lotes_aplis) AS l
   WHERE NOT l = ANY(OLD.lotes_aplis);
  IF cardinality(v_novos) > 0 THEN
    INSERT INTO public.fat_envio_agendamento_historico (agendamento_id, regra_id, data_prevista, acao, antes, depois, por, por_nome)
    VALUES (NEW.id, NEW.regra_id, NEW.data_prevista, 'confirmou_aplis',
            jsonb_build_object('lotes_aplis', OLD.lotes_aplis), jsonb_build_object('lotes_aplis', v_novos), v_por, v_por_nome);
  END IF;
  RETURN NEW;
END;
$$;

-- ─── Sugestão ─────────────────────────────────────────────────────────────────
-- Igual a 20261028180000, sem remover o agendamento sem faturamento.

CREATE OR REPLACE FUNCTION public.fat_envio_aplicar_sugestao(p_mes TEXT, p_existentes UUID[], p_criar JSONB, p_remover UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_inicio    DATE := to_date(p_mes || '-01', 'YYYY-MM-DD');
  v_removidos INTEGER;
BEGIN
  -- Uma geração por mês de cada vez; a segunda vê o mês mudado e aborta.
  PERFORM pg_advisory_xact_lock(hashtext('fat_envio_aplicar_sugestao:' || p_mes));
  IF EXISTS (
    SELECT 1 FROM public.fat_envio_agendamentos
    WHERE data_prevista >= v_inicio AND data_prevista < (v_inicio + INTERVAL '1 month')
      AND NOT (id = ANY(COALESCE(p_existentes, '{}')))
  ) OR (
    SELECT count(*) FROM public.fat_envio_agendamentos
    WHERE id = ANY(COALESCE(p_existentes, '{}'))
      AND data_prevista >= v_inicio AND data_prevista < (v_inicio + INTERVAL '1 month')
  ) <> COALESCE(cardinality(p_existentes), 0) THEN
    RAISE EXCEPTION 'O calendário mudou enquanto a sugestão era gerada.' USING ERRCODE = '40001';
  END IF;

  PERFORM set_config('fat_envio.pela_sugestao', 'on', true);

  DELETE FROM public.fat_envio_agendamentos
  WHERE id = ANY(p_remover) AND origem = 'sugestao' AND NOT editado AND data_envio IS NULL
    AND sem_faturamento_motivo IS NULL;
  GET DIAGNOSTICS v_removidos = ROW_COUNT;
  IF v_removidos <> COALESCE(cardinality(p_remover), 0) THEN
    RAISE EXCEPTION 'O calendário mudou enquanto a sugestão era gerada.' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.fat_envio_agendamentos (regra_id, data_prevista, janela_indice, origem)
  SELECT (c->>'regra_id')::uuid, (c->>'data_prevista')::date, (c->>'janela_indice')::smallint, 'sugestao'
  FROM jsonb_array_elements(COALESCE(p_criar, '[]'::jsonb)) AS c;

  PERFORM set_config('fat_envio.pela_sugestao', '', true);
END;
$$;

REVOKE ALL ON FUNCTION public.fat_envio_aplicar_sugestao(TEXT, UUID[], JSONB, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fat_envio_aplicar_sugestao(TEXT, UUID[], JSONB, UUID[]) TO authenticated;
