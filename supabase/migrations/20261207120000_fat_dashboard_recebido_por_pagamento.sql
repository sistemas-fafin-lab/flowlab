-- Contas a Receber — Dashboard: "Valor recebido" pela data do pagamento
-- Migration: 20261207120000_fat_dashboard_recebido_por_pagamento.sql
--
-- O card "Valor recebido" somava notas.valor_recebido dos títulos EMITIDOS no
-- período. Como as operadoras pagam 30 a 60 dias depois, com o mês corrente no
-- filtro o card ficava zerado mesmo com dinheiro entrando (ex.: dez/2026, R$ 0
-- no card e R$ 232 mil em baixas de títulos de out e nov).
--
-- kpis.recebido passa a ser a soma das baixas (`recebimentos`, status recebido
-- ou parcial) com data_receb dentro do período, de qualquer título da carteira
-- do recorte (operadora, lote, nota e "considerada na meta"). Nova chave
-- kpis.qtdTitulosRecebidos: títulos distintos com baixa paga no período.
-- faturado, glosado, acatado, prazos e o resto da função não mudam (cópia de
-- 20261123130000_fat_saldo_operadora_sem_parcial.sql). serieMensal.recebido
-- continua por título emitido.

CREATE OR REPLACE FUNCTION public.fat_dashboard_receber(
  p_desde      DATE,
  p_ate        DATE,
  p_operadoras UUID[] DEFAULT NULL,
  p_lotes      TEXT[] DEFAULT NULL,
  p_notas      TEXT[] DEFAULT NULL,
  p_somente_periodo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids               UUID[];
  v_ids_periodo        UUID[];
  v_operadoras_f       UUID[];
  v_lotes              TEXT[];
  v_notas              TEXT[];
  v_kpis               JSONB;
  v_prazos             JSONB;
  v_aging              JSONB;
  v_aging_operadora    JSONB;
  v_operadoras         JSONB;
  v_previsao           JSONB;
  v_serie              JSONB;
  v_motivos            JSONB;
  v_ultima_baixa       DATE;
BEGIN
  IF NOT public.fat_pode_ver_tela('canViewContasReceber') THEN
    RAISE EXCEPTION 'Sem permissão para visualizar faturamento.' USING ERRCODE = '42501';
  END IF;

  IF p_desde IS NULL OR p_ate IS NULL THEN
    RAISE EXCEPTION 'Informe o período (desde/até).';
  END IF;

  v_operadoras_f := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_operadoras, '{}'::UUID[])) AS x
                           WHERE x IS NOT NULL);
  v_lotes        := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(COALESCE(p_lotes, '{}'::TEXT[])) AS x
                           WHERE btrim(COALESCE(x, '')) <> '');
  v_notas        := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(COALESCE(p_notas, '{}'::TEXT[])) AS x
                           WHERE btrim(COALESCE(x, '')) <> '');

  SELECT COALESCE(array_agg(n.id_nota), '{}')
    INTO v_ids
    FROM notas n
    JOIN operadoras o ON o.id_operadora = n.operadora_id
   WHERE n.status <> 'cancelada'
     AND o.is_considerada_meta = true
     AND (cardinality(v_operadoras_f) = 0 OR n.operadora_id = ANY(v_operadoras_f))
     AND (cardinality(v_notas) = 0 OR EXISTS (
           SELECT 1 FROM unnest(v_notas) AS termo
            WHERE POSITION(termo IN lower(n.numero_nota)) > 0
         ))
     AND (cardinality(v_lotes) = 0 OR EXISTS (
           SELECT 1
             FROM nota_lote nl
             JOIN lotes l ON l.id_lote = nl.id_lote
             CROSS JOIN unnest(v_lotes) AS termo
            WHERE nl.id_nota = n.id_nota
              AND (POSITION(termo IN lower(l.codigo_lote)) > 0
                   OR POSITION(termo IN lower(COALESCE(l.aplis_id, ''))) > 0)
         ));

  SELECT COALESCE(array_agg(n.id_nota), '{}')
    INTO v_ids_periodo
    FROM notas n
   WHERE n.id_nota = ANY(v_ids)
     AND n.data_emissao BETWEEN p_desde AND p_ate;

  WITH titulos AS (
    SELECT n.id_nota, n.valor_total, n.valor_recebido, n.valor_glosado
      FROM notas n
     WHERE n.id_nota = ANY(v_ids_periodo)
  )
  SELECT jsonb_build_object(
    'faturado',   (SELECT COALESCE(SUM(valor_total), 0)    FROM titulos),
    -- Pago no período: baixas com data de pagamento entre desde e até, de
    -- qualquer título da carteira do recorte (não só os emitidos no período).
    'recebido',   (SELECT COALESCE(SUM(r.valor_recebido), 0)
                     FROM recebimentos r
                    WHERE r.nota_id = ANY(v_ids)
                      AND r.status IN ('recebido', 'parcial')
                      AND r.data_receb BETWEEN p_desde AND p_ate),
    'qtdTitulosRecebidos', (SELECT COUNT(DISTINCT r.nota_id)
                     FROM recebimentos r
                    WHERE r.nota_id = ANY(v_ids)
                      AND r.status IN ('recebido', 'parcial')
                      AND r.data_receb BETWEEN p_desde AND p_ate
                      AND r.valor_recebido > 0),
    'glosado',    (SELECT COALESCE(SUM(valor_glosado), 0)  FROM titulos),
    'acatado',    (SELECT COALESCE(SUM(g.valor), 0)
                     FROM glosas g
                    WHERE g.nota_id IN (SELECT id_nota FROM titulos)
                      AND g.status = 'definitiva'),
    'qtdTitulos', (SELECT COUNT(*) FROM titulos)
  ) INTO v_kpis;

  SELECT jsonb_build_object(
    'prazoPrevistoDias',  ROUND(AVG(dias_previstos)::NUMERIC, 1),
    'prazoMedioDias',     ROUND(AVG(dias_reais)::NUMERIC, 1),
    'prazoPonderadoDias', ROUND((SUM(dias_reais * peso) / NULLIF(SUM(peso), 0))::NUMERIC, 1),
    'prazoBaseTitulos',   COUNT(*) FILTER (WHERE dias_reais IS NOT NULL)
  ) INTO v_prazos
  FROM public.fat_prazos_titulos(v_ids_periodo);

  v_kpis := v_kpis || v_prazos;

  -- O aging usa o saldo cobrável (saldo − glosa em disputa no apLIS): a parte
  -- glosada sem recurso / em 1º ou 2º recurso não é atraso da operadora e vai
  -- para `em_recurso`, fora das faixas. Título parcialmente recebido também sai
  -- das faixas: a operadora já pagou o lote, e o que faltou é glosa (tratada na
  -- tela de Glosas), não atraso. O saldo dele vai para `glosa_parcial`.
  SELECT jsonb_build_object(
    'a_vencer',   COALESCE(SUM(valor_cobravel) FILTER (WHERE atraso IS NULL OR atraso <= 0), 0),
    'd1_30',      COALESCE(SUM(valor_cobravel) FILTER (WHERE atraso BETWEEN 1 AND 30), 0),
    'd31_60',     COALESCE(SUM(valor_cobravel) FILTER (WHERE atraso BETWEEN 31 AND 60), 0),
    'd61_90',     COALESCE(SUM(valor_cobravel) FILTER (WHERE atraso BETWEEN 61 AND 90), 0),
    'd90_mais',   COALESCE(SUM(valor_cobravel) FILTER (WHERE atraso > 90), 0),
    'em_recurso', COALESCE(SUM(valor_em_recurso), 0),
    'glosa_parcial', COALESCE(SUM(valor_glosa_parcial), 0)
  ) INTO v_aging
  FROM (
    -- Brasília, não UTC: CURRENT_DATE no Supabase é UTC, e depois das 21h de
    -- Brasília já discordava por um dia do badge de atraso da lista (que compara
    -- com a data local do navegador) — o mesmo título aparecia "vence em 1d" na
    -- linha e já dentro do bucket d1_30 no aging.
    SELECT n.valor_saldo - n.valor_saldo_cobravel AS valor_em_recurso,
           CASE WHEN n.status = 'parcialmente_recebida' THEN n.valor_saldo_cobravel ELSE 0 END AS valor_glosa_parcial,
           CASE WHEN n.status = 'parcialmente_recebida' THEN 0 ELSE n.valor_saldo_cobravel END AS valor_cobravel,
           ((now() AT TIME ZONE 'America/Sao_Paulo')::DATE - n.data_vencimento) AS atraso
      FROM notas n
     WHERE n.id_nota = ANY(v_ids)
       AND n.status NOT IN ('recebida', 'liquidada')
       AND n.valor_saldo > 0
  ) t;

  -- Mesmo recorte e cálculo de atraso do bloco `aging` acima, só que agrupado por
  -- operadora em vez de somado num total único. `total` é a soma dos 5 buckets (sem em_recurso) —
  -- serve pro frontend ordenar e decidir quais operadoras entram no gráfico.
  SELECT COALESCE(jsonb_agg(linha ORDER BY (linha->>'total')::NUMERIC DESC), '[]'::jsonb)
    INTO v_aging_operadora
    FROM (
      SELECT jsonb_build_object(
               'operadoraId', o.id_operadora,
               'nome',        o.nome,
               'a_vencer',    COALESCE(SUM(t.valor_cobravel) FILTER (WHERE t.atraso IS NULL OR t.atraso <= 0), 0),
               'd1_30',       COALESCE(SUM(t.valor_cobravel) FILTER (WHERE t.atraso BETWEEN 1 AND 30), 0),
               'd31_60',      COALESCE(SUM(t.valor_cobravel) FILTER (WHERE t.atraso BETWEEN 31 AND 60), 0),
               'd61_90',      COALESCE(SUM(t.valor_cobravel) FILTER (WHERE t.atraso BETWEEN 61 AND 90), 0),
               'd90_mais',    COALESCE(SUM(t.valor_cobravel) FILTER (WHERE t.atraso > 90), 0),
               'em_recurso',  COALESCE(SUM(t.valor_em_recurso), 0),
               'glosa_parcial', COALESCE(SUM(t.valor_glosa_parcial), 0),
               'total',       COALESCE(SUM(t.valor_cobravel), 0)
             ) AS linha
        FROM operadoras o
        JOIN (
              SELECT n.operadora_id,
                     n.valor_saldo - n.valor_saldo_cobravel AS valor_em_recurso,
                     CASE WHEN n.status = 'parcialmente_recebida' THEN n.valor_saldo_cobravel ELSE 0 END AS valor_glosa_parcial,
                     CASE WHEN n.status = 'parcialmente_recebida' THEN 0 ELSE n.valor_saldo_cobravel END AS valor_cobravel,
                     ((now() AT TIME ZONE 'America/Sao_Paulo')::DATE - n.data_vencimento) AS atraso
                FROM notas n
               WHERE n.id_nota = ANY(v_ids)
                 AND n.status NOT IN ('recebida', 'liquidada')
                 AND n.valor_saldo > 0
             ) t ON t.operadora_id = o.id_operadora
       GROUP BY o.id_operadora, o.nome
    ) s;

  -- qtdTitulos aqui é a carteira inteira (todo título não cancelado da
  -- operadora), não recortada pelo período — mesmo escopo de saldo/faturado/
  -- glosado nesta seção. Ver o comentário do tipo DashboardReceber no frontend.
  SELECT COALESCE(jsonb_agg(linha ORDER BY (linha->>'saldo')::NUMERIC DESC), '[]'::jsonb)
    INTO v_operadoras
    FROM (
      SELECT jsonb_build_object(
               'operadoraId',    o.id_operadora,
               'nome',           o.nome,
               -- Título parcialmente recebido fica fora do saldo: o que faltou é glosa,
               -- não falta de pagamento (20261123130000_fat_saldo_operadora_sem_parcial.sql).
               'saldo',          COALESCE(SUM(n.valor_saldo) FILTER (WHERE n.status <> 'parcialmente_recebida'), 0),
               'glosaParcial',   COALESCE(SUM(n.valor_saldo) FILTER (WHERE n.status = 'parcialmente_recebida'), 0),
               'qtdTitulos',     COUNT(n.id_nota),
               'faturado',       COALESCE(SUM(n.valor_total), 0),
               'glosado',        COALESCE(SUM(n.valor_glosado), 0),
               'percentualGlosa', CASE WHEN COALESCE(SUM(n.valor_total), 0) > 0
                                       THEN ROUND(100 * SUM(n.valor_glosado) / SUM(n.valor_total), 1)
                                       ELSE 0 END
             ) AS linha
        FROM operadoras o
        JOIN notas n ON n.operadora_id = o.id_operadora
       WHERE n.id_nota = ANY(CASE WHEN p_somente_periodo THEN v_ids_periodo ELSE v_ids END)
       GROUP BY o.id_operadora, o.nome
    ) s;

  -- Recebimento mais recente lançado (baixa), na carteira do recorte.
  SELECT MAX(r.data_receb)
    INTO v_ultima_baixa
    FROM recebimentos r
   WHERE r.nota_id = ANY(v_ids)
     AND r.status IN ('recebido', 'parcial')
     AND r.data_receb IS NOT NULL;

  SELECT COALESCE(jsonb_agg(linha ORDER BY linha->>'nome'), '[]'::jsonb)
    INTO v_previsao
    FROM (
      SELECT jsonb_build_object(
               'operadoraId',    o.id_operadora,
               'nome',           o.nome,
               'regra',          o.regra_prazo_descricao,
               'qtdTitulos',     COUNT(*),
               'prazoPrevisto',  ROUND(AVG(pz.dias_previstos)::NUMERIC, 1),
               'prazoMedio',     ROUND(AVG(pz.dias_reais)::NUMERIC, 1),
               'prazoPonderado', ROUND((SUM(pz.dias_reais * pz.peso)
                                        / NULLIF(SUM(pz.peso), 0))::NUMERIC, 1),
               'base',           COUNT(pz.dias_reais)
             ) AS linha
        FROM public.fat_prazos_titulos(v_ids_periodo) pz
        JOIN operadoras o ON o.id_operadora = pz.operadora_id
       GROUP BY o.id_operadora, o.nome, o.regra_prazo_descricao
    ) s;

  SELECT COALESCE(jsonb_agg(linha ORDER BY linha->>'competencia'), '[]'::jsonb)
    INTO v_serie
    FROM (
      SELECT jsonb_build_object(
               'competencia', COALESCE(n.competencia, to_char(n.data_emissao, 'YYYY-MM')),
               'faturado',    COALESCE(SUM(n.valor_total), 0),
               'recebido',    COALESCE(SUM(n.valor_recebido), 0),
               'glosado',     COALESCE(SUM(n.valor_glosado), 0)
             ) AS linha
        FROM notas n
       WHERE n.id_nota = ANY(v_ids_periodo)
       GROUP BY COALESCE(n.competencia, to_char(n.data_emissao, 'YYYY-MM'))
    ) s;

  -- Top 8 motivos por valor glosado, no mesmo escopo de status que
  -- notas.valor_glosado (trigger em 20260807120000_contas_receber.sql):
  -- 'revertida' fica de fora porque o recurso foi ganho e o valor voltou a ser
  -- cobrável — sem esse filtro uma glosa revertida ainda inflaria o motivo no
  -- gráfico mesmo não contando mais em kpis.glosado.
  --
  -- Normalizado por lower(btrim(...)) com espaços internos colapsados, para não
  -- separar o mesmo motivo lançado com espaçamento diferente. O rótulo exibido é
  -- o primeiro texto lançado no grupo (created_at), buscado só para os 8
  -- vencedores — não existe catálogo de motivos na tabela nativa (só no legado
  -- apLIS).
  SELECT COALESCE(jsonb_agg(linha ORDER BY (linha->>'valor')::NUMERIC DESC), '[]'::jsonb)
    INTO v_motivos
    FROM (
      SELECT jsonb_build_object(
               'motivo',     (SELECT btrim(g2.motivo)
                                 FROM glosas g2
                                WHERE g2.nota_id = ANY(v_ids_periodo)
                                  AND g2.status IN ('aberta', 'em_recurso', 'definitiva')
                                  AND regexp_replace(lower(btrim(g2.motivo)), '\s+', ' ', 'g') = agr.chave
                                ORDER BY g2.created_at
                                LIMIT 1),
               'valor',      agr.valor,
               'quantidade', agr.quantidade
             ) AS linha
        FROM (
          SELECT regexp_replace(lower(btrim(g.motivo)), '\s+', ' ', 'g') AS chave,
                 SUM(g.valor) AS valor,
                 COUNT(*) AS quantidade
            FROM glosas g
           WHERE g.nota_id = ANY(v_ids_periodo)
             AND g.status IN ('aberta', 'em_recurso', 'definitiva')
           GROUP BY chave
           ORDER BY SUM(g.valor) DESC
           LIMIT 8
        ) agr
    ) s;

  RETURN jsonb_build_object(
    'kpis',               v_kpis,
    'aging',              v_aging,
    'agingPorOperadora',  v_aging_operadora,
    'porOperadora',       v_operadoras,
    'previsaoOperadoras', v_previsao,
    'serieMensal',        v_serie,
    'porMotivo',          v_motivos,
    'ultimaBaixa',        v_ultima_baixa
  );
END;
$$;

COMMENT ON FUNCTION public.fat_dashboard_receber(DATE, DATE, UUID[], TEXT[], TEXT[], BOOLEAN) IS
  'Dashboard de contas a receber: faturado/glosado/acatado dos títulos emitidos no período, recebido pelas baixas pagas no período (data do pagamento) e prazos previsto/médio/ponderado do período, aging da carteira pelo saldo cobrável (total e por operadora; a glosa em disputa no apLIS sai em em_recurso e o saldo dos títulos parcialmente recebidos, que é glosa, sai em glosa_parcial), recorte por operadora (saldo sem os títulos parcialmente recebidos, que vai em glosaParcial), série mensal e top 8 motivos de glosa por valor. Filtros de operadora, lote e nota aceitam vários valores (OR dentro do campo, AND entre campos). Recusa p_desde/p_ate nulos. p_somente_periodo limita o recorte por operadora aos títulos emitidos no período; ultimaBaixa é a data do recebimento mais recente lançado.';

REVOKE ALL ON FUNCTION public.fat_dashboard_receber(DATE, DATE, UUID[], TEXT[], TEXT[], BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fat_dashboard_receber(DATE, DATE, UUID[], TEXT[], TEXT[], BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.fat_dashboard_receber(DATE, DATE, UUID[], TEXT[], TEXT[], BOOLEAN) TO authenticated;
