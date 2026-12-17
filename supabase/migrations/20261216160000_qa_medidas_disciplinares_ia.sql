-- ═══════════════════════════════════════════════════════════════════════════════
-- Qualidade — Medidas disciplinares, classificação por IA, POPs e importação
-- Migration: 20261216160000_qa_medidas_disciplinares_ia.sql
-- (openspec/changes/qualidade-medidas-disciplinares-ia)
--
-- • Escada de medidas por departamento do RH (qa_medidas_disciplinares) e
--   configuração por departamento (janela de reincidência, pastas de POP).
-- • Risco, medida e justificativa passam a ser por envolvido; o registro fica
--   com o maior risco e a junção das justificativas (derivados no salvar).
-- • Sugestão da IA gravada ao lado do valor final; divergir exige justificativa.
-- • Cópia dos POPs do Notion (qa_pops), escrita só pelo servidor.
-- • Importação de ocorrências antigas: lotes e itens, arquivos em
--   importacoes/<lote>/<item> no bucket da Qualidade, e o registro importado
--   (origem = 'importada', já concluído, sem supervisor nem Autentique).
-- Aditiva: nada existente é removido.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1. MEDIDAS DISCIPLINARES E CONFIGURAÇÃO POR DEPARTAMENTO
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.qa_medidas_disciplinares (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  departamento_id         uuid NOT NULL REFERENCES public.departamentos(id),
  nome                    text NOT NULL CHECK (btrim(nome) <> ''),
  ordem                   integer NOT NULL CHECK (ordem > 0),
  descricao               text,
  reincidencias_a_partir  integer NOT NULL DEFAULT 0 CHECK (reincidencias_a_partir >= 0),
  risco_minimo            text NOT NULL DEFAULT 'baixo' CHECK (risco_minimo IN ('baixo', 'medio', 'alto', 'critico')),
  ativo                   boolean NOT NULL DEFAULT true,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  atualizado_em           timestamptz NOT NULL DEFAULT now()
);
-- Degrau desativado libera a ordem; nunca se apaga (pode estar em registros).
CREATE UNIQUE INDEX IF NOT EXISTS qa_medidas_ordem_ativa_uq
  ON public.qa_medidas_disciplinares(departamento_id, ordem) WHERE ativo;

CREATE TABLE IF NOT EXISTS public.qa_departamento_config (
  departamento_id  uuid PRIMARY KEY REFERENCES public.departamentos(id),
  janela_meses     integer NOT NULL DEFAULT 12 CHECK (janela_meses BETWEEN 1 AND 120),
  pastas_pop       text[] NOT NULL DEFAULT '{}',   -- notion_page_id das pastas de POP
  atualizado_em    timestamptz NOT NULL DEFAULT now()
);

-- POP de critérios de risco, comum a todos os departamentos (notion_page_id da pasta ou página).
INSERT INTO public.qa_parametros (chave, modulo, valor, descricao) VALUES
  ('ocorrencias.pop_criterios_notion_id', 'qualidade', 'null'::jsonb,
   'notion_page_id do POP com os critérios de classificação de risco (sempre enviado à IA).')
ON CONFLICT (chave) DO NOTHING;

-- qa_parametros_write só libera cancer.*; esta libera só a chave acima.
-- qa_parametros_select só libera cancer./ihq./riscos.; sem esta policy o front
-- não lê a chave, e o UPDATE abaixo afeta 0 linhas sem erro.
DROP POLICY IF EXISTS qa_parametros_select_pop_criterios ON public.qa_parametros;
CREATE POLICY qa_parametros_select_pop_criterios ON public.qa_parametros
  FOR SELECT TO authenticated
  USING ((public.current_user_has_permission('canViewQualidade') OR public.current_user_has_permission('canManageQualidade'))
         AND chave = 'ocorrencias.pop_criterios_notion_id');

DROP POLICY IF EXISTS qa_parametros_write_pop_criterios ON public.qa_parametros;
CREATE POLICY qa_parametros_write_pop_criterios ON public.qa_parametros
  FOR UPDATE TO authenticated
  USING (public.current_user_has_permission('canManageQualidade') AND chave = 'ocorrencias.pop_criterios_notion_id')
  WITH CHECK (public.current_user_has_permission('canManageQualidade') AND chave = 'ocorrencias.pop_criterios_notion_id');

-- ═══════════════════════════════════════════════════════════════════════════════
-- 2. POPs COPIADOS DO NOTION (escrita só pelo servidor, service_role)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.qa_pops (
  notion_page_id     text PRIMARY KEY,
  pasta_id           text NOT NULL,       -- notion_page_id da pasta (ou da própria página, se for o POP de critérios)
  pasta              text NOT NULL,
  titulo             text NOT NULL,
  url                text,
  conteudo           text,                -- NULL até o primeiro download dos blocos
  notion_editado_em  timestamptz,
  baixado_editado_em timestamptz,         -- last_edited_time do conteúdo baixado; < notion_editado_em = pendente
  ativo              boolean NOT NULL DEFAULT true,
  sincronizado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS qa_pops_pasta_idx ON public.qa_pops(pasta_id) WHERE ativo;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 3. ENVOLVIDOS E REGISTROS: COLUNAS NOVAS
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.qa_ocorrencia_envolvidos
  ADD COLUMN IF NOT EXISTS classificacao text CHECK (classificacao IN ('baixo', 'medio', 'alto', 'critico')),
  ADD COLUMN IF NOT EXISTS medida_id uuid REFERENCES public.qa_medidas_disciplinares(id),
  -- Nome gravado: supervisor e colaborador não leem qa_medidas_disciplinares; vale também para "Outra".
  ADD COLUMN IF NOT EXISTS medida_nome text,
  ADD COLUMN IF NOT EXISTS justificativa text,
  ADD COLUMN IF NOT EXISTS ia_sugestao jsonb,
  ADD COLUMN IF NOT EXISTS ia_divergencia_justificativa text;

ALTER TABLE public.qa_ocorrencia_registros
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'flowlab' CHECK (origem IN ('flowlab', 'importada')),
  ADD COLUMN IF NOT EXISTS registrado_originalmente_por text;

-- Registros existentes: o envolvido herda a classificação e a justificativa do registro.
UPDATE public.qa_ocorrencia_envolvidos e
   SET classificacao = r.classificacao, justificativa = r.justificativa_classificacao
  FROM public.qa_ocorrencia_registros r
 WHERE r.id = e.registro_id AND e.classificacao IS NULL AND r.classificacao IS NOT NULL;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 4. IMPORTAÇÃO DE OCORRÊNCIAS ANTIGAS
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.qa_importacao_lotes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modo               text NOT NULL CHECK (modo IN ('imediato', 'batch')),
  status             text NOT NULL DEFAULT 'enviado' CHECK (status IN ('enviado', 'processando', 'pronto', 'concluido', 'erro')),
  total              integer NOT NULL DEFAULT 0,
  gemini_batch_name  text,
  erro               text,
  criado_por         uuid NOT NULL DEFAULT auth.uid() REFERENCES public.user_profiles(id),
  criado_em          timestamptz NOT NULL DEFAULT now(),
  atualizado_em      timestamptz NOT NULL DEFAULT now(),
  notificado_em      timestamptz
);

CREATE TABLE IF NOT EXISTS public.qa_importacao_itens (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id            uuid NOT NULL REFERENCES public.qa_importacao_lotes(id) ON DELETE CASCADE,
  caminho            text NOT NULL UNIQUE,     -- importacoes/<lote>/<item>.<ext>
  nome               text NOT NULL,
  mime               text NOT NULL,
  tamanho            integer,
  status             text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'lido', 'erro', 'confirmado', 'descartado')),
  gemini_file_uri    text,
  texto_docx         text,
  extraido           jsonb,
  assinado           boolean,
  erro               text,
  item_principal_id  uuid REFERENCES public.qa_importacao_itens(id),
  registro_id        uuid REFERENCES public.qa_ocorrencia_registros(id),
  criado_em          timestamptz NOT NULL DEFAULT now(),
  atualizado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS qa_imp_itens_lote_idx ON public.qa_importacao_itens(lote_id);

-- SHA-256 do arquivo, calculado no navegador: o mesmo arquivo não entra de novo
-- enquanto não for descartado (descartar libera para reenviar).
ALTER TABLE public.qa_importacao_itens ADD COLUMN IF NOT EXISTS hash text;
CREATE UNIQUE INDEX IF NOT EXISTS qa_imp_itens_hash_uq
  ON public.qa_importacao_itens(hash) WHERE status <> 'descartado';

-- ═══════════════════════════════════════════════════════════════════════════════
-- 5. RLS: leitura por View/Manage; escrita direta por Manage onde é cadastro
-- (medidas, config, lotes e itens). qa_pops só o servidor escreve.
-- ═══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['qa_medidas_disciplinares', 'qa_departamento_config', 'qa_pops',
                           'qa_importacao_lotes', 'qa_importacao_itens'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
      USING (public.current_user_has_permission('canViewQualidade')
             OR public.current_user_has_permission('canManageQualidade'))$p$, t || '_select', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['qa_medidas_disciplinares', 'qa_departamento_config',
                           'qa_importacao_lotes', 'qa_importacao_itens'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
      WITH CHECK (public.current_user_has_permission('canManageQualidade'))$p$, t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
      USING (public.current_user_has_permission('canManageQualidade'))
      WITH CHECK (public.current_user_has_permission('canManageQualidade'))$p$, t || '_update', t);
  END LOOP;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 6. NUMERAÇÃO OC-AAAA-NNNN (extraída para servir também à importação)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_proximo_numero(p_ano text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_seq integer;
BEGIN
  -- Sem buraco por concorrência: a trava vale até o fim da transação do INSERT.
  PERFORM pg_advisory_xact_lock(hashtext('qa_ocorrencia_registros.numero'));
  SELECT COALESCE(max(split_part(numero, '-', 3)::integer), 0) + 1 INTO v_seq
    FROM public.qa_ocorrencia_registros WHERE numero LIKE 'OC-' || p_ano || '-%';
  RETURN 'OC-' || p_ano || '-' || lpad(v_seq::text, 4, '0');
END;
$$;

-- Maior risco entre os envolvidos e junção das justificativas, no registro.
CREATE OR REPLACE FUNCTION public.qa_oc_derivar_classificacao(p_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE public.qa_ocorrencia_registros r SET
    classificacao = (SELECT c FROM unnest(ARRAY['critico', 'alto', 'medio', 'baixo']) WITH ORDINALITY AS n(c, ord)
                      WHERE EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos e
                                     WHERE e.registro_id = p_id AND e.classificacao = n.c)
                      ORDER BY ord LIMIT 1),
    justificativa_classificacao = (SELECT string_agg(e.colaborador_nome || ': ' || e.justificativa, E'\n' ORDER BY e.colaborador_nome)
                                     FROM public.qa_ocorrencia_envolvidos e
                                    WHERE e.registro_id = p_id AND NULLIF(btrim(e.justificativa), '') IS NOT NULL)
  WHERE r.id = p_id;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 7. SALVAR RASCUNHO — envolvidos com risco, medida, justificativa e sugestão
-- p_dados.envolvidos: [{colaborador_id, classificacao, medida_id, justificativa,
-- ia_sugestao, ia_divergencia_justificativa}]. Ainda aceita [uuid] (front antigo,
-- durante o deploy): nesse caso a classificação do registro vem de p_dados.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_salvar_rascunho(p_id uuid, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id uuid := p_id;
  v_envolvidos jsonb;
  v_ids uuid[];
  v_por_envolvido boolean;
  v_motivo uuid := NULLIF(p_dados->>'motivo_id', '')::uuid;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();

  IF v_id IS NULL THEN
    INSERT INTO public.qa_ocorrencia_registros (numero, criado_por, criado_por_nome)
    VALUES (public.qa_oc_proximo_numero(to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY')), auth.uid(), public.qa_oc_meu_nome())
    RETURNING id INTO v_id;
    PERFORM public.qa_oc_evento(v_id, 'criado', NULL, 'rascunho');
  ELSE
    PERFORM public.qa_oc_travar(v_id, ARRAY['rascunho']);
  END IF;

  UPDATE public.qa_ocorrencia_registros SET
    ocorrencia_id               = NULLIF(p_dados->>'ocorrencia_id', '')::uuid,
    data_fato                   = NULLIF(p_dados->>'data_fato', '')::date,
    unidade                     = NULLIF(btrim(p_dados->>'unidade'), ''),
    motivo_id                   = v_motivo,
    motivo_nome                 = (SELECT nome FROM public.qa_motivos_ocorrencia WHERE id = v_motivo),
    cod_requisicao              = NULLIF(btrim(p_dados->>'cod_requisicao'), ''),
    descricao                   = NULLIF(btrim(p_dados->>'descricao'), ''),
    providencias_imediatas      = NULLIF(btrim(p_dados->>'providencias_imediatas'), ''),
    impactos                    = NULLIF(btrim(p_dados->>'impactos'), ''),
    departamento_id             = NULLIF(p_dados->>'departamento_id', '')::uuid,
    setores_relacionados        = COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_dados->'setores_relacionados')::uuid), '{}'),
    classificacao               = NULLIF(p_dados->>'classificacao', ''),
    justificativa_classificacao = NULLIF(btrim(p_dados->>'justificativa_classificacao'), ''),
    atualizado_em               = now()
  WHERE id = v_id;

  -- Normaliza para objetos {colaborador_id, ...}.
  SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(x) = 'string' THEN jsonb_build_object('colaborador_id', x #>> '{}') ELSE x END), '[]'::jsonb),
         COALESCE(bool_or(jsonb_typeof(x) = 'object'), false)
    INTO v_envolvidos, v_por_envolvido
    FROM jsonb_array_elements(COALESCE(p_dados->'envolvidos', '[]'::jsonb)) x;
  v_ids := ARRAY(SELECT DISTINCT (x->>'colaborador_id')::uuid FROM jsonb_array_elements(v_envolvidos) x);

  DELETE FROM public.qa_ocorrencia_envolvidos WHERE registro_id = v_id AND NOT (colaborador_id = ANY (v_ids));
  INSERT INTO public.qa_ocorrencia_envolvidos (registro_id, colaborador_id, colaborador_nome)
  SELECT v_id, c.id, c.nome FROM public.colaboradores c WHERE c.id = ANY (v_ids)
  ON CONFLICT (registro_id, colaborador_id) DO NOTHING;

  IF v_por_envolvido THEN
    UPDATE public.qa_ocorrencia_envolvidos e SET
      classificacao                = NULLIF(x->>'classificacao', ''),
      medida_id                    = NULLIF(x->>'medida_id', '')::uuid,
      medida_nome                  = (SELECT m.nome FROM public.qa_medidas_disciplinares m WHERE m.id = NULLIF(x->>'medida_id', '')::uuid),
      justificativa                = NULLIF(btrim(x->>'justificativa'), ''),
      ia_sugestao                  = CASE WHEN jsonb_typeof(x->'ia_sugestao') = 'object' THEN x->'ia_sugestao' END,
      ia_divergencia_justificativa = NULLIF(btrim(x->>'ia_divergencia_justificativa'), '')
      FROM jsonb_array_elements(v_envolvidos) x
     WHERE e.registro_id = v_id AND e.colaborador_id = (x->>'colaborador_id')::uuid;
    PERFORM public.qa_oc_derivar_classificacao(v_id);
  END IF;

  RETURN v_id;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 8. ENVIO AO SUPERVISOR — exige classificação por envolvido e a justificativa
-- de quem diverge da IA. Resto igual a 20261211120000.
-- ═══════════════════════════════════════════════════════════════════════════════

-- Diverge quando risco ou medida final diferem do sugerido (sem sugestão, não diverge).
CREATE OR REPLACE FUNCTION public.qa_oc_diverge_da_ia(p_e public.qa_ocorrencia_envolvidos)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT p_e.ia_sugestao IS NOT NULL
     AND (p_e.classificacao IS DISTINCT FROM NULLIF(p_e.ia_sugestao->>'risco', '')
          OR p_e.medida_id::text IS DISTINCT FROM NULLIF(p_e.ia_sugestao->>'medida_id', ''));
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_enviar_supervisor(p_id uuid, p_supervisor_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
  v_resp uuid[];
  v_sup uuid := p_supervisor_id;
  v_sup_nome text;
  v_sup_user uuid;
  v_sem_conta text;
  v_pendentes text;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  v_r := public.qa_oc_travar(p_id, ARRAY['rascunho']);

  IF v_r.data_fato IS NULL OR v_r.motivo_id IS NULL OR v_r.descricao IS NULL OR v_r.departamento_id IS NULL
     OR v_r.classificacao IS NULL OR v_r.justificativa_classificacao IS NULL THEN
    RAISE EXCEPTION 'Preencha data do fato, motivo, descrição, setor, classificação e justificativa antes de enviar.'
      USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos WHERE registro_id = p_id) THEN
    RAISE EXCEPTION 'Informe ao menos um colaborador envolvido.' USING ERRCODE = '22023';
  END IF;

  SELECT string_agg(e.colaborador_nome, ', ') INTO v_pendentes
    FROM public.qa_ocorrencia_envolvidos e
   WHERE e.registro_id = p_id AND (e.classificacao IS NULL OR NULLIF(btrim(e.justificativa), '') IS NULL);
  IF v_pendentes IS NOT NULL THEN
    RAISE EXCEPTION 'Classifique e justifique cada envolvido. Falta: %.', v_pendentes USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(e.colaborador_nome, ', ') INTO v_pendentes
    FROM public.qa_ocorrencia_envolvidos e
   WHERE e.registro_id = p_id AND public.qa_oc_diverge_da_ia(e)
     AND NULLIF(btrim(e.ia_divergencia_justificativa), '') IS NULL;
  IF v_pendentes IS NOT NULL THEN
    RAISE EXCEPTION 'Explique por que a classificação diverge da sugestão da IA: %.', v_pendentes USING ERRCODE = '22023';
  END IF;

  -- Assinar no Autentique pede conta com e-mail.
  SELECT string_agg(e.colaborador_nome, ', ') INTO v_sem_conta
    FROM public.qa_ocorrencia_envolvidos e JOIN public.colaboradores c ON c.id = e.colaborador_id
    LEFT JOIN public.user_profiles u ON u.id = c.user_profile_id
   WHERE e.registro_id = p_id AND NULLIF(btrim(u.email), '') IS NULL;
  IF v_sem_conta IS NOT NULL THEN
    RAISE EXCEPTION 'Sem conta com e-mail no FlowLab para assinar: %. Peça à TI para criar a conta antes do envio.', v_sem_conta
      USING ERRCODE = '22023';
  END IF;

  -- Responsáveis do departamento que não são envolvidos.
  v_resp := ARRAY(
    SELECT dr.colaborador_id FROM public.departamento_responsaveis dr
     WHERE dr.departamento_id = v_r.departamento_id
       AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos e
                        WHERE e.registro_id = p_id AND e.colaborador_id = dr.colaborador_id));
  IF v_sup IS NULL THEN
    IF cardinality(v_resp) = 0 THEN
      RAISE EXCEPTION 'O setor não tem responsável cadastrado no RH (além dos envolvidos).' USING ERRCODE = '22023';
    ELSIF cardinality(v_resp) > 1 THEN
      RAISE EXCEPTION 'O setor tem mais de um responsável: escolha quem recebe.' USING ERRCODE = '22023';
    END IF;
    v_sup := v_resp[1];
  ELSIF NOT (v_sup = ANY (v_resp)) THEN
    RAISE EXCEPTION 'O supervisor escolhido não é responsável pelo setor no RH, ou é um dos envolvidos.' USING ERRCODE = '22023';
  END IF;

  SELECT c.nome, u.id INTO v_sup_nome, v_sup_user
    FROM public.colaboradores c LEFT JOIN public.user_profiles u ON u.id = c.user_profile_id
   WHERE c.id = v_sup AND NULLIF(btrim(u.email), '') IS NOT NULL;
  IF v_sup_user IS NULL THEN
    SELECT nome INTO v_sup_nome FROM public.colaboradores WHERE id = v_sup;
    RAISE EXCEPTION 'O supervisor % não tem conta com e-mail no FlowLab.', v_sup_nome USING ERRCODE = '22023';
  END IF;

  UPDATE public.qa_ocorrencia_registros SET
    status = 'com_supervisor', supervisor_id = v_sup, supervisor_nome = v_sup_nome,
    enviado_supervisor_em = now(), prazo_supervisor_em = public.qa_oc_prazo_previsto(),
    devolucao_motivo = NULL, atualizado_em = now()
  WHERE id = p_id;

  PERFORM public.qa_oc_evento(p_id, 'enviado_supervisor', 'rascunho', 'com_supervisor');
  PERFORM public.qa_oc_notificar(v_sup_user, 'Ocorrência para tratar',
    v_r.numero || ' chegou para você tratar até ' || to_char(public.qa_oc_prazo_previsto(), 'DD/MM/YYYY') || '.',
    '/minhas-ocorrencias');
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 9. CANCELAR — o importado (já concluído) também pode ser cancelado, para
-- corrigir reimportando. Resto igual.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_cancelar(p_id uuid, p_motivo text)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  IF NULLIF(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT origem FROM public.qa_ocorrencia_registros WHERE id = p_id) = 'importada' THEN
    v_r := public.qa_oc_travar(p_id, ARRAY['concluida']);
  ELSE
    v_r := public.qa_oc_travar(p_id, ARRAY['rascunho', 'com_supervisor', 'com_colaborador', 'aguardando_resolucao', 'validacao_final']);
  END IF;
  UPDATE public.qa_ocorrencia_registros
     SET status = 'cancelada', cancelado_em = now(), cancelamento_motivo = btrim(p_motivo), atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'cancelado', v_r.status, 'cancelada', btrim(p_motivo));
  RETURN public.qa_oc_cancelar_documentos(p_id);
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 10. O QUE O COLABORADOR VÊ — a própria classificação e medida; nunca a
-- sugestão da IA nem os outros envolvidos. Importados ficam de fora.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_minhas_ciencias()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id, 'numero', r.numero, 'status', r.status, 'motivo_nome', r.motivo_nome,
    'data_fato', r.data_fato, 'descricao', r.descricao, 'orientacao', r.orientacao,
    'supervisor_nome', r.supervisor_nome, 'tratado_em', r.tratado_em, 'concluido_em', r.concluido_em,
    'manifestacao', e.manifestacao, 'recusa_motivo', e.recusa_motivo, 'recusa_origem', e.recusa_origem,
    'classificacao', e.classificacao, 'medida_nome', e.medida_nome,
    'termo', (SELECT jsonb_build_object(
                'id', d.id, 'status', d.status, 'caminho_pdf_assinado', d.caminho_pdf_assinado,
                'assinado_em', public.qa_oc_sig(d.signatarios, 'colaborador')->>'assinado_em',
                'supervisor_assinado_em', public.qa_oc_sig(d.signatarios, 'supervisor')->>'assinado_em',
                'link', CASE WHEN d.status = 'em_andamento' THEN
                          (SELECT l.link FROM public.qa_ocorrencia_documento_links l
                            WHERE l.documento_id = d.id AND l.user_profile_id = auth.uid()) END)
                FROM public.qa_ocorrencia_documentos d
               WHERE d.envolvido_id = e.id AND d.status IN ('em_andamento', 'assinado')
               ORDER BY d.criado_em DESC LIMIT 1),
    'anexos', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'caminho', x.caminho)), '[]'::jsonb)
                 FROM public.qa_ocorrencia_anexos x WHERE x.registro_id = r.id AND x.visivel_colaborador)
  ) ORDER BY r.tratado_em DESC), '[]'::jsonb)
    FROM public.qa_ocorrencia_envolvidos e
    JOIN public.qa_ocorrencia_registros r ON r.id = e.registro_id
   WHERE e.colaborador_id = public.qa_oc_meu_colaborador_id()
     AND r.origem = 'flowlab'
     AND r.status IN ('com_colaborador', 'aguardando_resolucao', 'validacao_final', 'concluida');
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 11. DADOS DOS PDFs — termo com a medida do próprio colaborador; Registro final
-- com classificação e medida de cada envolvido.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_preparar_termo(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
  v_e public.qa_ocorrencia_envolvidos;
  v_doc uuid;
  v_sig jsonb;
BEGIN
  v_r := public.qa_oc_travar(p_id, ARRAY['com_colaborador']);
  v_e := public.qa_oc_meu_envolvido(v_r);

  SELECT id INTO v_doc FROM public.qa_ocorrencia_documentos WHERE envolvido_id = v_e.id AND status = 'em_andamento';
  IF v_doc IS NOT NULL THEN
    RETURN jsonb_build_object('documento_id', v_doc,
      'link', (SELECT link FROM public.qa_ocorrencia_documento_links WHERE documento_id = v_doc AND user_profile_id = auth.uid()));
  END IF;

  v_sig := jsonb_build_array(
    public.qa_oc_signatario('colaborador', auth.uid()),
    public.qa_oc_signatario('supervisor', (SELECT user_profile_id FROM public.colaboradores WHERE id = v_r.supervisor_id)));
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_sig) s WHERE s = 'null'::jsonb OR NULLIF(s->>'email', '') IS NULL) THEN
    RAISE EXCEPTION 'Você ou o supervisor estão sem e-mail no FlowLab. Fale com a TI.' USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'registro_id', v_r.id, 'envolvido_id', v_e.id, 'numero', v_r.numero, 'versao', v_r.versao,
    'data_fato', v_r.data_fato, 'motivo_nome', v_r.motivo_nome, 'descricao', v_r.descricao,
    'orientacao', v_r.orientacao, 'supervisor_nome', v_r.supervisor_nome,
    'colaborador_nome', v_e.colaborador_nome, 'manifestacao', v_e.manifestacao,
    'classificacao', v_e.classificacao, 'medida_nome', v_e.medida_nome,
    'signatarios', v_sig);
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_preparar_registro_final(p_id uuid, p_diretoria uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
  v_doc uuid;
  v_sig jsonb;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  v_r := public.qa_oc_travar(p_id, ARRAY['validacao_final']);

  SELECT id INTO v_doc FROM public.qa_ocorrencia_documentos
   WHERE registro_id = p_id AND tipo = 'registro_final' AND status = 'em_andamento';
  IF v_doc IS NOT NULL THEN
    RETURN jsonb_build_object('documento_id', v_doc,
      'link', (SELECT link FROM public.qa_ocorrencia_documento_links WHERE documento_id = v_doc AND user_profile_id = auth.uid()));
  END IF;

  IF p_diretoria IS NULL OR NOT EXISTS (SELECT 1 FROM public.qa_oc_usuarios_com_permissao('canAssinarOcorrenciasDiretoria') u WHERE u = p_diretoria) THEN
    RAISE EXCEPTION 'Escolha quem assina pela Diretoria administrativa.' USING ERRCODE = '22023';
  END IF;
  v_sig := jsonb_build_array(
    public.qa_oc_signatario('supervisor', (SELECT user_profile_id FROM public.colaboradores WHERE id = v_r.supervisor_id)),
    public.qa_oc_signatario('qualidade', auth.uid()),
    public.qa_oc_signatario('diretoria', p_diretoria));
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_sig) s WHERE s = 'null'::jsonb OR NULLIF(s->>'email', '') IS NULL) THEN
    RAISE EXCEPTION 'Supervisor, Qualidade ou Diretoria sem e-mail no FlowLab. Fale com a TI.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT s->>'email') FROM jsonb_array_elements(v_sig) s) < 3 THEN
    RAISE EXCEPTION 'Supervisor, Qualidade e Diretoria precisam ser três pessoas diferentes.' USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'registro', to_jsonb(v_r) || jsonb_build_object(
      'departamento_nome', (SELECT nome FROM public.departamentos WHERE id = v_r.departamento_id)),
    'envolvidos', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'nome', e.colaborador_nome, 'manifestacao', e.manifestacao,
        'recusa_motivo', e.recusa_motivo, 'recusa_origem', e.recusa_origem,
        'classificacao', e.classificacao, 'medida_nome', e.medida_nome,
        'ciencia_em', (SELECT public.qa_oc_sig(d.signatarios, 'colaborador')->>'assinado_em'
                         FROM public.qa_ocorrencia_documentos d WHERE d.envolvido_id = e.id AND d.status = 'assinado' LIMIT 1)
      ) ORDER BY e.colaborador_nome), '[]'::jsonb)
      FROM public.qa_ocorrencia_envolvidos e WHERE e.registro_id = p_id),
    'eventos', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'acao', ev.acao, 'autor_nome', ev.autor_nome, 'ocorrido_em', ev.ocorrido_em, 'justificativa', ev.justificativa
      ) ORDER BY ev.ocorrido_em, ev.id), '[]'::jsonb)
      FROM public.qa_ocorrencia_eventos ev WHERE ev.registro_id = p_id),
    'signatarios', v_sig);
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 12. IMPORTAÇÃO: duplicatas e confirmação
-- ═══════════════════════════════════════════════════════════════════════════════

-- Registros não cancelados com a mesma data e alguma das requisições, ou com o
-- mesmo envolvido, o mesmo motivo e a mesma data.
CREATE OR REPLACE FUNCTION public.qa_oc_possiveis_duplicatas(
  p_data date, p_requisicoes text, p_colaboradores uuid[], p_motivo uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'numero', r.numero, 'origem', r.origem) ORDER BY r.numero), '[]'::jsonb)
    FROM public.qa_ocorrencia_registros r
   WHERE (public.current_user_has_permission('canViewQualidade') OR public.current_user_has_permission('canManageQualidade'))
     AND r.status <> 'cancelada' AND r.data_fato = p_data
     AND (
       EXISTS (SELECT 1 FROM unnest(string_to_array(COALESCE(p_requisicoes, ''), ',')) q
                WHERE btrim(q) <> '' AND r.cod_requisicao ILIKE '%' || btrim(q) || '%')
       OR (r.motivo_id = p_motivo AND EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos e
                                               WHERE e.registro_id = r.id AND e.colaborador_id = ANY (p_colaboradores)))
     );
$$;

-- p_dados: data_fato, unidade, motivo_id, cod_requisicao, descricao,
-- providencias_imediatas, impactos, analise, departamento_id,
-- registrado_originalmente_por, assinado (bool), envolvidos[{colaborador_id,
-- classificacao, medida_id, medida_outra, justificativa}].
-- Os itens juntados a este (item_principal_id) viram anexos complementares.
CREATE OR REPLACE FUNCTION public.qa_oc_confirmar_importacao(p_item_id uuid, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_item public.qa_importacao_itens;
  v_id uuid;
  v_data date := NULLIF(p_dados->>'data_fato', '')::date;
  v_motivo uuid := NULLIF(p_dados->>'motivo_id', '')::uuid;
  v_envolvidos jsonb := COALESCE(p_dados->'envolvidos', '[]'::jsonb);
  v_ext text;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  SELECT * INTO v_item FROM public.qa_importacao_itens WHERE id = p_item_id FOR UPDATE;
  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Item de importação não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.status <> 'lido' OR v_item.item_principal_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este item não está pronto para confirmar (status: %). Atualize a página.', v_item.status USING ERRCODE = '55000';
  END IF;
  IF v_data IS NULL OR v_motivo IS NULL OR NULLIF(btrim(p_dados->>'descricao'), '') IS NULL
     OR NULLIF(p_dados->>'departamento_id', '') IS NULL THEN
    RAISE EXCEPTION 'Preencha data do fato, motivo, descrição e setor antes de confirmar.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_envolvidos) = 0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_envolvidos) x
                 WHERE NULLIF(x->>'colaborador_id', '') IS NULL
                    OR NOT EXISTS (SELECT 1 FROM public.colaboradores c WHERE c.id = (x->>'colaborador_id')::uuid)) THEN
    RAISE EXCEPTION 'Todo envolvido precisa estar ligado a um colaborador do RH.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_envolvidos) x WHERE NULLIF(x->>'classificacao', '') IS NULL) THEN
    RAISE EXCEPTION 'Informe a classificação de cada envolvido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.qa_ocorrencia_registros (
    numero, status, origem, criado_por, criado_por_nome, registrado_originalmente_por,
    data_fato, unidade, motivo_id, motivo_nome, cod_requisicao, descricao, providencias_imediatas,
    impactos, analise_supervisor, departamento_id, concluido_em)
  VALUES (
    public.qa_oc_proximo_numero(to_char(v_data, 'YYYY')), 'concluida', 'importada', auth.uid(), public.qa_oc_meu_nome(),
    NULLIF(btrim(p_dados->>'registrado_originalmente_por'), ''),
    v_data, NULLIF(btrim(p_dados->>'unidade'), ''), v_motivo,
    (SELECT nome FROM public.qa_motivos_ocorrencia WHERE id = v_motivo),
    NULLIF(btrim(p_dados->>'cod_requisicao'), ''), btrim(p_dados->>'descricao'),
    NULLIF(btrim(p_dados->>'providencias_imediatas'), ''), NULLIF(btrim(p_dados->>'impactos'), ''),
    NULLIF(btrim(p_dados->>'analise'), ''), (p_dados->>'departamento_id')::uuid, now())
  RETURNING id INTO v_id;

  INSERT INTO public.qa_ocorrencia_envolvidos (
    registro_id, colaborador_id, colaborador_nome, classificacao, medida_id, medida_nome, justificativa)
  SELECT DISTINCT ON (c.id) v_id, c.id, c.nome, x->>'classificacao', NULLIF(x->>'medida_id', '')::uuid,
         COALESCE((SELECT m.nome FROM public.qa_medidas_disciplinares m WHERE m.id = NULLIF(x->>'medida_id', '')::uuid),
                  NULLIF(btrim(x->>'medida_outra'), '')),
         NULLIF(btrim(x->>'justificativa'), '')
    FROM jsonb_array_elements(v_envolvidos) x
    JOIN public.colaboradores c ON c.id = (x->>'colaborador_id')::uuid;
  PERFORM public.qa_oc_derivar_classificacao(v_id);

  -- Arquivos ficam onde estão (importacoes/...); o anexo só aponta para eles.
  v_ext := COALESCE(NULLIF(substring(v_item.nome FROM '\.([A-Za-z0-9]+)$'), ''), 'pdf');
  INSERT INTO public.qa_ocorrencia_anexos (registro_id, caminho, nome, tamanho, visivel_colaborador, enviado_por)
  VALUES (v_id, v_item.caminho,
          CASE WHEN COALESCE((p_dados->>'assinado')::boolean, false) THEN 'Ocorrência assinada antiga'
               ELSE 'Ocorrência antiga (sem assinatura)' END || '.' || lower(v_ext),
          v_item.tamanho, false, auth.uid());
  INSERT INTO public.qa_ocorrencia_anexos (registro_id, caminho, nome, tamanho, visivel_colaborador, enviado_por)
  SELECT v_id, i.caminho, 'Ocorrência antiga — versão complementar (' || i.nome || ')', i.tamanho, false, auth.uid()
    FROM public.qa_importacao_itens i WHERE i.item_principal_id = p_item_id AND i.status <> 'descartado';

  UPDATE public.qa_importacao_itens
     SET status = 'confirmado', registro_id = v_id, assinado = COALESCE((p_dados->>'assinado')::boolean, assinado), atualizado_em = now()
   WHERE id = p_item_id OR (item_principal_id = p_item_id AND status <> 'descartado');

  PERFORM public.qa_oc_evento(v_id, 'importado', NULL, 'concluida');
  RETURN v_id;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 13. STORAGE — DOCX no bucket; importacoes/ legível e gravável pela Qualidade
-- ═══════════════════════════════════════════════════════════════════════════════

UPDATE storage.buckets
   SET allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
                                  'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
 WHERE id = 'qa-ocorrencias-anexos';

CREATE OR REPLACE FUNCTION public.qa_oc_pode_ver_anexo(p_caminho text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.qa_ocorrencia_anexos a
      JOIN public.qa_ocorrencia_registros r ON r.id = a.registro_id
     WHERE a.caminho = p_caminho
       AND (
         public.qa_oc_pode_ver_registro(r.id)
         OR (a.visivel_colaborador
             AND r.status IN ('com_colaborador', 'aguardando_resolucao', 'validacao_final', 'concluida')
             AND EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos e
                          WHERE e.registro_id = r.id AND e.colaborador_id = public.qa_oc_meu_colaborador_id()))
       )
  ) OR EXISTS (
    SELECT 1 FROM public.qa_ocorrencia_documentos d
      LEFT JOIN public.qa_ocorrencia_envolvidos e ON e.id = d.envolvido_id
     WHERE d.caminho_pdf_assinado = p_caminho
       AND (public.qa_oc_pode_ver_registro(d.registro_id)
            OR (e.colaborador_id IS NOT NULL AND e.colaborador_id = public.qa_oc_meu_colaborador_id()))
  ) OR (
    p_caminho LIKE 'importacoes/%'
    AND (public.current_user_has_permission('canViewQualidade') OR public.current_user_has_permission('canManageQualidade'))
  );
$$;

DROP POLICY IF EXISTS qa_oc_anexos_storage_insert_importacao ON storage.objects;
CREATE POLICY qa_oc_anexos_storage_insert_importacao ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'qa-ocorrencias-anexos'
    AND (storage.foldername(name))[1] = 'importacoes'
    AND public.current_user_has_permission('canManageQualidade')
  );

-- Descartar um envio apaga os arquivos; o que virou registro (confirmado) fica.
DROP POLICY IF EXISTS qa_oc_anexos_storage_delete_importacao ON storage.objects;
CREATE POLICY qa_oc_anexos_storage_delete_importacao ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'qa-ocorrencias-anexos'
    AND (storage.foldername(name))[1] = 'importacoes'
    AND public.current_user_has_permission('canManageQualidade')
    AND NOT EXISTS (SELECT 1 FROM public.qa_importacao_itens i
                     WHERE i.caminho = storage.objects.name AND i.status = 'confirmado')
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- 14. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════════

REVOKE ALL ON FUNCTION public.qa_oc_proximo_numero(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_derivar_classificacao(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_diverge_da_ia(public.qa_ocorrencia_envolvidos) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.qa_oc_possiveis_duplicatas(date, text, uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qa_oc_possiveis_duplicatas(date, text, uuid[], uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_confirmar_importacao(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qa_oc_confirmar_importacao(uuid, jsonb) TO authenticated;

COMMIT;
