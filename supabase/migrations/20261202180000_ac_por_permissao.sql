-- ═══════════════════════════════════════════════════════════════════════════════
-- Análises Clínicas: dados de pacientes só para quem tem permissão do módulo
-- Migration: 20261202180000_ac_por_permissao.sql
--
-- Auditoria de segurança de 02/12/2026, S-06 e S-07. As tabelas ac_* tinham leitura
-- USING (TRUE) e, quase todas, escrita WITH CHECK (TRUE) para qualquer usuário logado
-- ("gate real = frontend"). Qualquer pessoa com login, de qualquer cargo, lia nome e
-- telefone de pacientes, agendamentos e resultados pela API REST, e alterava laudos,
-- culturas, recoletas e registros de temperatura. O bucket privado ac-apoio-requisicoes
-- (pedidos médicos digitalizados) também era listável, baixável e apagável por qualquer
-- usuário logado. E três RPCs SECURITY DEFINER sem checagem de permissão
-- (registrar_checkin, registrar_coleta, cancelar_agendamento) podiam ser chamadas por
-- qualquer usuário logado, e até pela chave pública.
--
-- Regras novas (iguais às das telas em src/App.tsx e aos botões de cada página):
--   • Leitura das tabelas de paciente e de catálogo: canViewAnalisesClinicas ou
--     canManageColetas.
--   • Leitura das tabelas de temperatura: as duas acima ou canViewTemperatura.
--   • Escrita (os mesmos comandos que já existiam em cada tabela): canManageColetas,
--     que é o que as páginas usam para mostrar os botões de gravar.
--   • Bucket ac-apoio-requisicoes: enviar, ler e apagar exigem canManageColetas (tela
--     Envio ao apoio). A API lê com service_role e não muda.
--   • registrar_checkin e registrar_coleta exigem canManageColetas (Painel de coletas);
--     cancelar_agendamento exige canDeleteAgendamentos (botão de cancelar em
--     AgendamentosPage), no padrão que editar_agendamento já usa. EXECUTE sai do anon.
--
-- Em 02/12/2026, todo cargo de produção com alguma permissão do módulo tinha
-- canViewAnalisesClinicas; quem perde acesso são cargos sem nenhuma delas.
-- ac_postos e ac_dias_excecao (agenda dos postos) não mudam.
--
-- Fora do escopo: prazo de retenção dos pedidos médicos no bucket; os corpos das RPCs
-- abaixo são cópia exata da versão em produção (iguais às de 20260722120000,
-- 20260708140000 e 20260806120000), só com a checagem acrescentada no início.
--
-- Verificação: supabase/scripts/verificar_ac_por_permissao.sql
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── Tabelas ac_* ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  -- tabela → comandos de escrita que já existiam (I, U, D)
  v_escrita jsonb := '{
    "ac_agendamentos": "",       "ac_resultados": "",          "ac_apoio_requisicoes": "",
    "ac_checkins": "I",          "ac_coletas": "I",            "ac_coleta_insumos": "I",
    "ac_agendamento_exames": "IUD", "ac_apoio_exames": "IUD",  "ac_apoio_fila": "IUD",
    "ac_cultura_etapas": "IUD",  "ac_culturas": "IUD",         "ac_exames": "IUD",
    "ac_laudos": "IUD",          "ac_recoletas": "IUD",
    "ac_equipamentos": "IUD",    "ac_temperaturas": "IU",      "ac_tipos_frasco": "IU",
    "ac_temperatura_frascos": "ID"
  }';
  v_temperatura text[] := ARRAY['ac_equipamentos', 'ac_temperaturas', 'ac_tipos_frasco', 'ac_temperatura_frascos'];
  v_ler   text := '(SELECT public.current_user_has_permission(''canViewAnalisesClinicas'')) OR (SELECT public.current_user_has_permission(''canManageColetas''))';
  v_gravar text := '(SELECT public.current_user_has_permission(''canManageColetas''))';
  v_tabela text;
  v_cmds text;
  v_pol record;
  v_regra_ler text;
BEGIN
  FOR v_tabela, v_cmds IN SELECT key, value #>> '{}' FROM jsonb_each(v_escrita) LOOP
    FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tabela LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', v_pol.policyname, v_tabela);
    END LOOP;

    v_regra_ler := v_ler;
    IF v_tabela = ANY (v_temperatura) THEN
      v_regra_ler := v_ler || ' OR (SELECT public.current_user_has_permission(''canViewTemperatura''))';
    END IF;

    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)',
                   v_tabela || '_select_permissao', v_tabela, v_regra_ler);
    IF position('I' in v_cmds) > 0 THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)',
                     v_tabela || '_insert_coletas', v_tabela, v_gravar);
    END IF;
    IF position('U' in v_cmds) > 0 THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
                     v_tabela || '_update_coletas', v_tabela, v_gravar, v_gravar);
    END IF;
    IF position('D' in v_cmds) > 0 THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (%s)',
                     v_tabela || '_delete_coletas', v_tabela, v_gravar);
    END IF;
  END LOOP;
END $$;

-- ─── Bucket ac-apoio-requisicoes (pedidos médicos digitalizados) ─────────────────
DROP POLICY IF EXISTS "ac_apoio_requisicoes_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "ac_apoio_requisicoes_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "ac_apoio_requisicoes_storage_delete" ON storage.objects;

CREATE POLICY "ac_apoio_requisicoes_storage_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'ac-apoio-requisicoes' AND (SELECT public.current_user_has_permission('canManageColetas')));

CREATE POLICY "ac_apoio_requisicoes_storage_select"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'ac-apoio-requisicoes' AND (SELECT public.current_user_has_permission('canManageColetas')));

CREATE POLICY "ac_apoio_requisicoes_storage_delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'ac-apoio-requisicoes' AND (SELECT public.current_user_has_permission('canManageColetas')));

-- ─── RPCs: checagem de permissão no início ───────────────────────────────────────
-- registrar_checkin: exige canManageColetas
CREATE OR REPLACE FUNCTION public.registrar_checkin(p_agendamento_id uuid, p_conferido_por text, p_resultado text, p_problema_em text, p_problema_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status         text;
  v_checkin_id     uuid;
  v_agendamento_id uuid;
BEGIN
  IF NOT public.current_user_has_permission('canManageColetas') THEN
    RAISE EXCEPTION 'Permissão negada: requer canManageColetas.' USING ERRCODE = '42501';
  END IF;

  -- Resolve por id local; se não achar, tenta por labhub_id.
  SELECT id, status INTO v_agendamento_id, v_status
    FROM ac_agendamentos WHERE id = p_agendamento_id FOR UPDATE;
  IF NOT FOUND THEN
    SELECT id, status INTO v_agendamento_id, v_status
      FROM ac_agendamentos WHERE labhub_id = p_agendamento_id FOR UPDATE;
  END IF;
  IF v_agendamento_id IS NULL THEN
    RAISE EXCEPTION 'Agendamento % não encontrado', p_agendamento_id;
  END IF;
  IF v_status <> 'recebido' THEN
    RAISE EXCEPTION 'Conferência só é possível em agendamento "recebido" (atual: %)', v_status;
  END IF;
  IF p_resultado NOT IN ('liberado', 'problema') THEN RAISE EXCEPTION 'Resultado inválido'; END IF;
  IF p_resultado = 'problema' AND (p_problema_em IS NULL OR btrim(COALESCE(p_problema_motivo, '')) = '') THEN
    RAISE EXCEPTION 'Problema exige o item (problema_em) e o motivo';
  END IF;

  INSERT INTO ac_checkins (agendamento_id, conferido_por, resultado, problema_em, problema_motivo)
  VALUES (v_agendamento_id, p_conferido_por, p_resultado,
          CASE WHEN p_resultado = 'problema' THEN p_problema_em END,
          CASE WHEN p_resultado = 'problema' THEN NULLIF(p_problema_motivo, '') END)
  RETURNING id INTO v_checkin_id;

  UPDATE ac_agendamentos
     SET status = CASE WHEN p_resultado = 'liberado' THEN 'em_coleta' ELSE 'bloqueado' END,
         updated_at = now()
   WHERE id = v_agendamento_id;

  RETURN v_checkin_id;
END; $function$;

REVOKE EXECUTE ON FUNCTION public.registrar_checkin FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_checkin TO authenticated, service_role;

-- registrar_coleta: exige canManageColetas
CREATE OR REPLACE FUNCTION public.registrar_coleta(p_agendamento_id uuid, p_coletado_por text, p_observacoes text, p_exame_ids uuid[] DEFAULT '{}'::uuid[], p_validade_ok boolean DEFAULT NULL::boolean, p_etiquetado boolean DEFAULT NULL::boolean, p_insumos jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_agendamento_id uuid; v_posto_id uuid; v_status text;
  v_paciente_nome text; v_local_posto text;
  v_location_id uuid; v_coleta_id uuid;
  v_mov_id uuid; v_prod uuid; v_qty int; ins jsonb;
  v_exame_id uuid; v_ex_nome text; v_ex_cult boolean;
  v_exames_total integer;
  v_has_insumos boolean := jsonb_array_length(COALESCE(p_insumos, '[]'::jsonb)) > 0;
BEGIN
  IF NOT public.current_user_has_permission('canManageColetas') THEN
    RAISE EXCEPTION 'Permissão negada: requer canManageColetas.' USING ERRCODE = '42501';
  END IF;

  -- Resolve por id local; se não achar, tenta por labhub_id.
  SELECT id, posto_id, status, paciente_nome, local_posto
    INTO v_agendamento_id, v_posto_id, v_status, v_paciente_nome, v_local_posto
    FROM ac_agendamentos WHERE id = p_agendamento_id FOR UPDATE;
  IF NOT FOUND THEN
    SELECT id, posto_id, status, paciente_nome, local_posto
      INTO v_agendamento_id, v_posto_id, v_status, v_paciente_nome, v_local_posto
      FROM ac_agendamentos WHERE labhub_id = p_agendamento_id FOR UPDATE;
  END IF;
  IF v_agendamento_id IS NULL THEN
    RAISE EXCEPTION 'Agendamento % não encontrado', p_agendamento_id;
  END IF;
  IF v_status <> 'em_coleta' THEN
    RAISE EXCEPTION 'Registro exige agendamento liberado na recepção (status em_coleta; atual: %)', v_status;
  END IF;

  -- Estoque só é necessário quando há insumos a baixar.
  IF v_has_insumos THEN
    IF v_posto_id IS NULL THEN RAISE EXCEPTION 'Agendamento sem posto: não há estoque de onde baixar'; END IF;
    SELECT id INTO v_location_id FROM stock_locations
      WHERE posto_id = v_posto_id AND rastreavel = true AND ativo = true
      ORDER BY is_principal DESC, created_at
      LIMIT 1;
    IF v_location_id IS NULL THEN RAISE EXCEPTION 'Posto sem estoque rastreável configurado'; END IF;
  END IF;

  INSERT INTO ac_coletas (agendamento_id, posto_id, location_id, coletado_por,
                          observacoes, validade_ok, etiquetado)
  VALUES (v_agendamento_id, v_posto_id, v_location_id, p_coletado_por,
          NULLIF(p_observacoes, ''), p_validade_ok, p_etiquetado)
  RETURNING id INTO v_coleta_id;

  -- Exames marcados: registra e, se for cultura, abre o acompanhamento.
  FOREACH v_exame_id IN ARRAY COALESCE(p_exame_ids, ARRAY[]::uuid[])
  LOOP
    SELECT nome, is_cultura INTO v_ex_nome, v_ex_cult FROM ac_exames WHERE id = v_exame_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Exame % não encontrado', v_exame_id; END IF;

    INSERT INTO ac_agendamento_exames (agendamento_id, exame_id, exame_nome, is_cultura)
    VALUES (v_agendamento_id, v_exame_id, v_ex_nome, v_ex_cult)
    ON CONFLICT (agendamento_id, exame_id) DO NOTHING;

    IF v_ex_cult THEN
      INSERT INTO ac_culturas (agendamento_id, exame_id, exame_nome, paciente_nome, posto_id, local_posto)
      VALUES (v_agendamento_id, v_exame_id, v_ex_nome, v_paciente_nome, v_posto_id, v_local_posto)
      ON CONFLICT (agendamento_id, exame_id) DO NOTHING;
    END IF;
  END LOOP;

  -- Abre o laudo do agendamento, no mesmo molde das culturas acima: deixa de
  -- depender de alguém lembrar de criá-lo na página de Laudos.
  --
  -- O total sai de ac_agendamento_exames — a mesma contagem que a criação manual
  -- faz, e a tabela acabou de ser preenchida pelo laço. Contar dali (e não de
  -- p_exame_ids) também absorve o ON CONFLICT acima e exames já registrados antes.
  --
  -- ON CONFLICT porque agendamento_id é UNIQUE: se o laudo já tiver sido aberto à
  -- mão, o recebimento NÃO pode falhar por causa disso — e o laudo existente fica
  -- como está, com a nota e o criado_por de quem o abriu.
  SELECT count(*) INTO v_exames_total
    FROM ac_agendamento_exames WHERE agendamento_id = v_agendamento_id;

  INSERT INTO ac_laudos (agendamento_id, exames_total, criado_por)
  VALUES (v_agendamento_id, v_exames_total,
          COALESCE(NULLIF(p_coletado_por, ''), 'Sistema'))
  ON CONFLICT (agendamento_id) DO NOTHING;

  -- Baixa de insumos (opcional; capacidade preservada).
  FOR ins IN SELECT * FROM jsonb_array_elements(COALESCE(p_insumos, '[]'::jsonb))
  LOOP
    v_prod := (ins->>'product_id')::uuid;
    v_qty  := (ins->>'quantity')::int;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Quantidade inválida para insumo %', v_prod; END IF;

    INSERT INTO stock_movements (product_id, product_name, type, reason, quantity, from_location_id, authorized_by, notes)
    SELECT v_prod, p.name, 'out', 'internal-consumption', v_qty, v_location_id, p_coletado_por, 'Coleta ' || v_coleta_id
      FROM products p WHERE p.id = v_prod
    RETURNING id INTO v_mov_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Produto % não encontrado', v_prod; END IF;

    INSERT INTO ac_coleta_insumos (coleta_id, product_id, quantity, stock_movement_id)
    VALUES (v_coleta_id, v_prod, v_qty, v_mov_id);
  END LOOP;

  UPDATE ac_agendamentos SET status = 'coletado', updated_at = now() WHERE id = v_agendamento_id;
  RETURN v_coleta_id;
END; $function$;

REVOKE EXECUTE ON FUNCTION public.registrar_coleta FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_coleta TO authenticated, service_role;

-- cancelar_agendamento: exige canDeleteAgendamentos
CREATE OR REPLACE FUNCTION public.cancelar_agendamento(p_agendamento_id uuid, p_cancelado_por text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_agendamento_id uuid;
  v_status         text;
BEGIN
  IF NOT public.current_user_has_permission('canDeleteAgendamentos') THEN
    RAISE EXCEPTION 'Permissão negada: requer canDeleteAgendamentos.' USING ERRCODE = '42501';
  END IF;

  -- Resolve por id local; se não achar, tenta por labhub_id.
  SELECT id, status INTO v_agendamento_id, v_status
    FROM ac_agendamentos WHERE id = p_agendamento_id FOR UPDATE;
  IF NOT FOUND THEN
    SELECT id, status INTO v_agendamento_id, v_status
      FROM ac_agendamentos WHERE labhub_id = p_agendamento_id FOR UPDATE;
  END IF;
  IF v_agendamento_id IS NULL THEN
    RAISE EXCEPTION 'Agendamento % não encontrado', p_agendamento_id;
  END IF;
  IF v_status = 'cancelado' THEN
    RAISE EXCEPTION 'Agendamento já está cancelado';
  END IF;
  IF v_status = 'coletado' THEN
    RAISE EXCEPTION 'Agendamento já coletado não pode ser cancelado';
  END IF;

  UPDATE ac_agendamentos
     SET status              = 'cancelado',
         cancelado_em        = now(),
         cancelado_por       = NULLIF(btrim(COALESCE(p_cancelado_por, '')), ''),
         cancelamento_motivo = NULLIF(btrim(COALESCE(p_motivo, '')), ''),
         updated_at          = now()
   WHERE id = v_agendamento_id;
  -- trg_ac_notificar_labhub_status dispara mas retorna cedo ('cancelado' está
  -- fora do conjunto propagável) — nada é enviado ao LAB-HUB.

  RETURN v_agendamento_id;
END; $function$;

REVOKE EXECUTE ON FUNCTION public.cancelar_agendamento FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancelar_agendamento TO authenticated, service_role;

COMMIT;
