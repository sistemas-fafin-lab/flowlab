-- ═══════════════════════════════════════════════════════════════════════════════
-- Qualidade — Registro de ocorrência: tratativa e assinaturas
-- Migration: 20261211120000_qa_ocorrencia_registros.sql
-- (.scratch/qualidade-ocorrencias-tratativa/spec.md)
--
-- Cinco etapas: a Qualidade registra (rascunho) e envia ao supervisor do
-- departamento (com_supervisor, prazo de N dias úteis que vale até a resolução
-- concluída); o supervisor trata e envia ao
-- colaborador (com_colaborador); cada envolvido assina o termo de ciência no
-- Autentique ou tem a recusa registrada (aguardando_resolucao); o supervisor
-- registra e conclui a resolução (validacao_final); a Qualidade gera o Registro
-- final, que supervisor, Qualidade e Diretoria assinam no Autentique (concluida). Fora da linha: devolução à
-- Qualidade, devolução ao supervisor e cancelamento.
--
-- • qa_ocorrencias (sincronizada do apLIS) não muda; o registro aponta para ela
--   só quando nasce de uma linha sincronizada.
-- • Setor = departamentos do RH; supervisor = departamento_responsaveis;
--   envolvido = colaboradores (com conta em user_profile_id para assinar).
-- • Nenhuma escrita direta: as tabelas só têm policy de SELECT; toda mudança é
--   uma função SECURITY DEFINER que confere status e quem chama.
-- • O colaborador não lê as tabelas: qa_oc_minhas_ciencias() projeta só o que
--   ele pode ver (sem análise, classificação nem outros envolvidos).
-- • Nomes (motivo, supervisor, envolvidos, quem assinou) são gravados no
--   registro: colaboradores e qa_motivos_ocorrencia não são legíveis por
--   supervisor, colaborador nem Diretoria.
-- • Assinaturas pelo Autentique: um Termo de ciência por envolvido
--   (colaborador, depois supervisor) e o Registro final (supervisor, Qualidade
--   e Diretoria). O servidor (/api/qualidade, service_role) cria os documentos
--   e aplica o estado lido da API do Autentique; aqui ficam só as regras.
-- • Permissão nova canAssinarOcorrenciasDiretoria, só ao cargo Administrador
--   (src/utils/permissions.test.ts); a TI atribui a quem assina pela Diretoria.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── Permissão ───────────────────────────────────────────────────────────────
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canAssinarOcorrenciasDiretoria"]'::jsonb, updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001' OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canAssinarOcorrenciasDiretoria';

-- ─── Parâmetros do prazo do supervisor ──────────────────────────────────────
INSERT INTO public.qa_parametros (chave, modulo, valor, descricao) VALUES
  ('ocorrencias.prazo_supervisor_dias', 'qualidade', '3'::jsonb, 'Dias, a partir do envio, para tratativa, assinaturas do termo e resolução.'),
  ('ocorrencias.prazo_supervisor_contagem', 'qualidade', '"uteis"'::jsonb, '"uteis" (segunda a sexta, sem feriados) ou "corridos".')
ON CONFLICT (chave) DO NOTHING;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1. TABELAS
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_registros (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero                      text NOT NULL UNIQUE,
  ocorrencia_id               uuid REFERENCES public.qa_ocorrencias(id),
  status                      text NOT NULL DEFAULT 'rascunho' CHECK (status IN (
                                'rascunho', 'com_supervisor', 'com_colaborador', 'aguardando_resolucao',
                                'validacao_final', 'concluida', 'cancelada')),
  versao                      integer NOT NULL DEFAULT 1,
  -- Etapa 1 · Qualidade
  data_fato                   date,
  unidade                     text,
  motivo_id                   uuid REFERENCES public.qa_motivos_ocorrencia(id),
  motivo_nome                 text,
  cod_requisicao              text,
  descricao                   text,
  providencias_imediatas      text,
  impactos                    text,
  departamento_id             uuid REFERENCES public.departamentos(id),
  setores_relacionados        uuid[] NOT NULL DEFAULT '{}',
  classificacao               text CHECK (classificacao IN ('baixo', 'medio', 'alto', 'critico')),
  justificativa_classificacao text,
  criado_por                  uuid NOT NULL REFERENCES public.user_profiles(id),
  criado_por_nome             text,
  criado_em                   timestamptz NOT NULL DEFAULT now(),
  atualizado_em               timestamptz NOT NULL DEFAULT now(),
  -- Envio e prazo
  supervisor_id               uuid REFERENCES public.colaboradores(id),
  supervisor_nome             text,
  enviado_supervisor_em       timestamptz,
  prazo_supervisor_em         date,
  -- Etapa 2 · tratativa
  analise_supervisor          text,
  conversa_realizada          boolean NOT NULL DEFAULT false,
  orientacao                  text,
  precisa_treinamento         boolean NOT NULL DEFAULT false,
  tratado_em                  timestamptz,
  -- Etapa 4 · resolução
  resolucao_supervisor        text,
  acoes_tomadas               text[] NOT NULL DEFAULT '{}',
  resolucao_concluida_em      timestamptz,
  -- Devolução em aberto (limpa no reenvio) e fim
  devolucao_motivo            text,
  concluido_em                timestamptz,
  cancelado_em                timestamptz,
  cancelamento_motivo         text
);

COMMENT ON TABLE public.qa_ocorrencia_registros IS 'Registro de ocorrência com tratativa e assinaturas (5 etapas). Escrita só pelas funções qa_oc_*. Ver 20261211120000.';
COMMENT ON COLUMN public.qa_ocorrencia_registros.devolucao_motivo IS 'Justificativa da última devolução ainda não atendida (à Qualidade ou ao supervisor). Limpa no reenvio.';

CREATE INDEX IF NOT EXISTS qa_oc_registros_status_idx ON public.qa_ocorrencia_registros(status);
CREATE INDEX IF NOT EXISTS qa_oc_registros_supervisor_idx ON public.qa_ocorrencia_registros(supervisor_id);
CREATE INDEX IF NOT EXISTS qa_oc_registros_ocorrencia_idx ON public.qa_ocorrencia_registros(ocorrencia_id);

CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_envolvidos (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registro_id            uuid NOT NULL REFERENCES public.qa_ocorrencia_registros(id) ON DELETE CASCADE,
  colaborador_id         uuid NOT NULL REFERENCES public.colaboradores(id),
  colaborador_nome       text NOT NULL,
  manifestacao           text,
  recusa_motivo          text,
  recusa_registrada_por  uuid REFERENCES public.user_profiles(id),
  recusa_registrada_em   timestamptz,
  recusa_origem          text CHECK (recusa_origem IN ('supervisor', 'autentique')),
  UNIQUE (registro_id, colaborador_id)
);

CREATE INDEX IF NOT EXISTS qa_oc_envolvidos_colaborador_idx ON public.qa_ocorrencia_envolvidos(colaborador_id);

-- Um por PDF enviado ao Autentique. signatarios: [{papel, user_profile_id,
-- nome, email, assinado_em, recusado_em, motivo}]. cancelado = o FlowLab
-- desistiu dele (eventos posteriores são ignorados); cancelamento_pendente =
-- ainda falta apagar no Autentique.
CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_documentos (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registro_id            uuid NOT NULL REFERENCES public.qa_ocorrencia_registros(id) ON DELETE CASCADE,
  tipo                   text NOT NULL CHECK (tipo IN ('termo_ciencia', 'registro_final')),
  envolvido_id           uuid REFERENCES public.qa_ocorrencia_envolvidos(id) ON DELETE CASCADE,
  versao                 integer NOT NULL,
  autentique_id          text NOT NULL UNIQUE,
  status                 text NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'assinado', 'recusado', 'cancelado')),
  signatarios            jsonb NOT NULL DEFAULT '[]',
  caminho_pdf_assinado   text,
  cancelamento_pendente  boolean NOT NULL DEFAULT false,
  criado_por             uuid REFERENCES public.user_profiles(id),
  criado_em              timestamptz NOT NULL DEFAULT now(),
  finalizado_em          timestamptz,
  CHECK ((tipo = 'termo_ciencia') = (envolvido_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS qa_oc_documentos_registro_idx ON public.qa_ocorrencia_documentos(registro_id);
CREATE INDEX IF NOT EXISTS qa_oc_documentos_pendentes_idx ON public.qa_ocorrencia_documentos(cancelamento_pendente) WHERE cancelamento_pendente;

-- Link e public_id da assinatura de cada signatário no Autentique. Sem policy:
-- quem tem o link assina no lugar do signatário, então cada um lê só o próprio
-- (qa_oc_meus_links). public_id casa o estado lido da API com o signatário.
CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_documento_links (
  documento_id     uuid NOT NULL REFERENCES public.qa_ocorrencia_documentos(id) ON DELETE CASCADE,
  user_profile_id  uuid NOT NULL REFERENCES public.user_profiles(id),
  link             text,
  public_id        text,
  PRIMARY KEY (documento_id, user_profile_id)
);

CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_eventos (
  id            bigserial PRIMARY KEY,
  registro_id   uuid NOT NULL REFERENCES public.qa_ocorrencia_registros(id) ON DELETE CASCADE,
  acao          text NOT NULL,
  de_status     text,
  para_status   text,
  autor         uuid REFERENCES public.user_profiles(id),
  autor_nome    text,
  ocorrido_em   timestamptz NOT NULL DEFAULT now(),
  justificativa text
);

CREATE INDEX IF NOT EXISTS qa_oc_eventos_registro_idx ON public.qa_ocorrencia_eventos(registro_id, ocorrido_em);

CREATE TABLE IF NOT EXISTS public.qa_ocorrencia_anexos (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registro_id          uuid NOT NULL REFERENCES public.qa_ocorrencia_registros(id) ON DELETE CASCADE,
  caminho              text NOT NULL UNIQUE,
  nome                 text NOT NULL,
  tamanho              integer,
  visivel_colaborador  boolean NOT NULL DEFAULT false,
  enviado_por          uuid REFERENCES public.user_profiles(id),
  enviado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS qa_oc_anexos_registro_idx ON public.qa_ocorrencia_anexos(registro_id);

-- ═══════════════════════════════════════════════════════════════════════════════
-- 2. FUNÇÕES DE APOIO (internas: sem GRANT a authenticated, salvo as de leitura)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Colaborador (RH) da conta logada.
CREATE OR REPLACE FUNCTION public.qa_oc_meu_colaborador_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT id FROM public.colaboradores WHERE user_profile_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_meu_nome()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT name FROM public.user_profiles WHERE id = auth.uid();
$$;

-- Quem lê o registro inteiro pelas tabelas: Qualidade; o supervisor fixado no
-- envio, enquanto o registro está fora do rascunho; a Diretoria a partir da
-- etapa 5. O colaborador lê só por qa_oc_minhas_ciencias().
CREATE OR REPLACE FUNCTION public.qa_oc_pode_ver_registro(p_registro_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.qa_ocorrencia_registros r
     WHERE r.id = p_registro_id
       AND (
         public.current_user_has_permission('canViewQualidade')
         OR public.current_user_has_permission('canManageQualidade')
         OR (r.status NOT IN ('rascunho') AND r.supervisor_id IS NOT NULL
             AND r.supervisor_id = public.qa_oc_meu_colaborador_id())
         OR (r.status IN ('validacao_final', 'concluida')
             AND public.current_user_has_permission('canAssinarOcorrenciasDiretoria'))
       )
  );
$$;

-- Arquivo do bucket: anexo ou PDF assinado. Quem vê o registro vê tudo; o
-- envolvido vê o anexo liberado a ele (a partir do envio para ciência) e o
-- próprio termo assinado.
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
  );
$$;

-- Soma N dias a uma data: úteis (segunda a sexta, sem feriados) ou corridos.
CREATE OR REPLACE FUNCTION public.qa_oc_somar_dias(p_inicio date, p_dias integer, p_uteis boolean)
RETURNS date
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE
  v_data date := p_inicio;
  v_restantes integer := p_dias;
BEGIN
  IF NOT p_uteis THEN
    RETURN p_inicio + p_dias;
  END IF;
  WHILE v_restantes > 0 LOOP
    v_data := v_data + 1;
    IF extract(isodow FROM v_data) < 6 THEN
      v_restantes := v_restantes - 1;
    END IF;
  END LOOP;
  RETURN v_data;
END;
$$;

-- Prazo de um envio feito hoje, pelos parâmetros. Também serve à prévia da tela.
CREATE OR REPLACE FUNCTION public.qa_oc_prazo_previsto()
RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.qa_oc_somar_dias(
    (now() AT TIME ZONE 'America/Sao_Paulo')::date,
    COALESCE((SELECT (valor #>> '{}')::integer FROM public.qa_parametros WHERE chave = 'ocorrencias.prazo_supervisor_dias'), 3),
    COALESCE((SELECT valor #>> '{}' FROM public.qa_parametros WHERE chave = 'ocorrencias.prazo_supervisor_contagem'), 'uteis') = 'uteis'
  );
$$;

-- p_autor: quem agiu quando não é a conta logada (assinatura vinda do Autentique).
CREATE OR REPLACE FUNCTION public.qa_oc_evento(
  p_registro_id uuid, p_acao text, p_de text, p_para text, p_justificativa text DEFAULT NULL, p_autor uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.qa_ocorrencia_eventos (registro_id, acao, de_status, para_status, autor, autor_nome, justificativa)
  SELECT p_registro_id, p_acao, p_de, p_para, u.id, u.name, p_justificativa
    FROM (SELECT COALESCE(p_autor, auth.uid()) AS id) x
    LEFT JOIN public.user_profiles u ON u.id = x.id;
$$;

-- Aviso na central de notificações. O conteúdo traz só número e etapa, sem
-- dados da ocorrência.
CREATE OR REPLACE FUNCTION public.qa_oc_notificar(p_user_id uuid, p_titulo text, p_conteudo text, p_link text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.user_notifications (user_id, title, content, module, type, link)
  SELECT p_user_id, p_titulo, p_conteudo, 'QUALIDADE', 'info', p_link
   WHERE p_user_id IS NOT NULL;
$$;

-- Usuários ativos cujo cargo tem a chave (para avisar a Diretoria).
CREATE OR REPLACE FUNCTION public.qa_oc_usuarios_com_permissao(p_chave text)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id FROM public.user_profiles p
    JOIN public.custom_roles cr ON cr.id = p.custom_role_id
   WHERE p.deleted_at IS NULL AND p.disabled_at IS NULL
     AND cr.permissions @> to_jsonb(ARRAY[p_chave]);
$$;

-- Signatário de um documento a partir da conta: nome e e-mail do FlowLab.
CREATE OR REPLACE FUNCTION public.qa_oc_signatario(p_papel text, p_user_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object('papel', p_papel, 'user_profile_id', u.id, 'nome', u.name, 'email', lower(btrim(u.email)))
    FROM public.user_profiles u WHERE u.id = p_user_id;
$$;

-- Lê o registro com trava e confere o status esperado.
CREATE OR REPLACE FUNCTION public.qa_oc_travar(p_id uuid, p_status text[])
RETURNS public.qa_ocorrencia_registros
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.qa_ocorrencia_registros WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de ocorrência não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (v_r.status = ANY (p_status)) THEN
    RAISE EXCEPTION 'O registro % não está nesta etapa (status atual: %). Atualize a página.', v_r.numero, v_r.status
      USING ERRCODE = '55000';
  END IF;
  RETURN v_r;
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_exigir_qualidade()
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.current_user_has_permission('canManageQualidade') THEN
    RAISE EXCEPTION 'Só a Qualidade (Gerenciar Qualidade) pode fazer isso.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_exigir_supervisor(p_r public.qa_ocorrencia_registros)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF p_r.supervisor_id IS NULL OR p_r.supervisor_id IS DISTINCT FROM public.qa_oc_meu_colaborador_id() THEN
    RAISE EXCEPTION 'Só o supervisor que recebeu o registro % pode fazer isso.', p_r.numero USING ERRCODE = '42501';
  END IF;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 3. ETAPA 1 · QUALIDADE
-- ═══════════════════════════════════════════════════════════════════════════════

-- Cria (p_id NULL) ou altera o rascunho. p_dados: data_fato, unidade, motivo_id,
-- cod_requisicao, descricao, providencias_imediatas, impactos, departamento_id,
-- setores_relacionados[], classificacao, justificativa_classificacao,
-- ocorrencia_id, envolvidos[] (colaborador_id). Campos ausentes ficam NULL.
CREATE OR REPLACE FUNCTION public.qa_oc_salvar_rascunho(p_id uuid, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id uuid := p_id;
  v_ano text := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY');
  v_seq integer;
  v_envolvidos uuid[];
  v_motivo uuid := NULLIF(p_dados->>'motivo_id', '')::uuid;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();

  IF v_id IS NULL THEN
    -- Numeração OC-AAAA-NNNN, sem buraco por concorrência.
    PERFORM pg_advisory_xact_lock(hashtext('qa_ocorrencia_registros.numero'));
    SELECT COALESCE(max(split_part(numero, '-', 3)::integer), 0) + 1 INTO v_seq
      FROM public.qa_ocorrencia_registros WHERE numero LIKE 'OC-' || v_ano || '-%';
    INSERT INTO public.qa_ocorrencia_registros (numero, criado_por, criado_por_nome)
    VALUES ('OC-' || v_ano || '-' || lpad(v_seq::text, 4, '0'), auth.uid(), public.qa_oc_meu_nome())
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

  v_envolvidos := COALESCE(ARRAY(SELECT DISTINCT jsonb_array_elements_text(p_dados->'envolvidos')::uuid), '{}');
  DELETE FROM public.qa_ocorrencia_envolvidos WHERE registro_id = v_id AND NOT (colaborador_id = ANY (v_envolvidos));
  INSERT INTO public.qa_ocorrencia_envolvidos (registro_id, colaborador_id, colaborador_nome)
  SELECT v_id, c.id, c.nome FROM public.colaboradores c WHERE c.id = ANY (v_envolvidos)
  ON CONFLICT (registro_id, colaborador_id) DO NOTHING;

  RETURN v_id;
END;
$$;

-- Envia ao supervisor. p_supervisor_id é obrigatório só quando o departamento
-- tem mais de um responsável.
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

-- Marca como cancelados os documentos em andamento (de um tipo ou todos) e
-- devolve os ids do Autentique para o servidor apagar lá.
CREATE OR REPLACE FUNCTION public.qa_oc_cancelar_documentos(p_registro_id uuid, p_tipo text DEFAULT NULL, p_envolvido_id uuid DEFAULT NULL)
RETURNS text[]
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  WITH c AS (
    UPDATE public.qa_ocorrencia_documentos
       SET status = 'cancelado', cancelamento_pendente = true, finalizado_em = now()
     WHERE registro_id = p_registro_id AND status = 'em_andamento'
       AND (p_tipo IS NULL OR tipo = p_tipo)
       AND (p_envolvido_id IS NULL OR envolvido_id = p_envolvido_id)
    RETURNING autentique_id
  )
  SELECT COALESCE(array_agg(autentique_id), '{}') FROM c;
$$;

-- Devolve os ids do Autentique a cancelar (chamada por /api/qualidade/ocorrencia-cancelar).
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
  v_r := public.qa_oc_travar(p_id, ARRAY['rascunho', 'com_supervisor', 'com_colaborador', 'aguardando_resolucao', 'validacao_final']);
  UPDATE public.qa_ocorrencia_registros
     SET status = 'cancelada', cancelado_em = now(), cancelamento_motivo = btrim(p_motivo), atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'cancelado', v_r.status, 'cancelada', btrim(p_motivo));
  RETURN public.qa_oc_cancelar_documentos(p_id);
END;
$$;

-- Anexos: o arquivo já está no bucket (enviado pela Qualidade); aqui só a ficha.
CREATE OR REPLACE FUNCTION public.qa_oc_registrar_anexo(
  p_registro_id uuid, p_caminho text, p_nome text, p_tamanho integer, p_visivel boolean
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  PERFORM public.qa_oc_travar(p_registro_id, ARRAY['rascunho']);
  IF split_part(p_caminho, '/', 1) <> p_registro_id::text THEN
    RAISE EXCEPTION 'Caminho do anexo fora da pasta do registro.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.qa_ocorrencia_anexos (registro_id, caminho, nome, tamanho, visivel_colaborador, enviado_por)
  VALUES (p_registro_id, p_caminho, p_nome, p_tamanho, COALESCE(p_visivel, false), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_alterar_anexo(p_anexo_id uuid, p_visivel boolean, p_remover boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_a public.qa_ocorrencia_anexos;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  SELECT * INTO v_a FROM public.qa_ocorrencia_anexos WHERE id = p_anexo_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anexo não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.qa_oc_travar(v_a.registro_id, ARRAY['rascunho']);
  IF p_remover THEN
    DELETE FROM public.qa_ocorrencia_anexos WHERE id = p_anexo_id;
  ELSE
    UPDATE public.qa_ocorrencia_anexos SET visivel_colaborador = p_visivel WHERE id = p_anexo_id;
  END IF;
  RETURN v_a.caminho;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 4. ETAPA 2 · SUPERVISOR TRATA
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_devolver_qualidade(p_id uuid, p_motivo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  IF NULLIF(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Diga o que falta para tratar.' USING ERRCODE = '22023';
  END IF;
  v_r := public.qa_oc_travar(p_id, ARRAY['com_supervisor']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  UPDATE public.qa_ocorrencia_registros
     SET status = 'rascunho', devolucao_motivo = btrim(p_motivo), prazo_supervisor_em = NULL, atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'devolvido_qualidade', 'com_supervisor', 'rascunho', btrim(p_motivo));
  PERFORM public.qa_oc_notificar(v_r.criado_por, 'Ocorrência devolvida',
    v_r.numero || ' foi devolvido pelo supervisor. Ajuste e reenvie.', '/qualidade/ocorrencias');
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_salvar_tratativa(
  p_id uuid, p_analise text, p_conversa boolean, p_orientacao text, p_treinamento boolean
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  v_r := public.qa_oc_travar(p_id, ARRAY['com_supervisor']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  UPDATE public.qa_ocorrencia_registros SET
    analise_supervisor = NULLIF(btrim(p_analise), ''), conversa_realizada = COALESCE(p_conversa, false),
    orientacao = NULLIF(btrim(p_orientacao), ''), precisa_treinamento = COALESCE(p_treinamento, false),
    atualizado_em = now()
  WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_enviar_ciencia(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  v_r := public.qa_oc_travar(p_id, ARRAY['com_supervisor']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  IF v_r.analise_supervisor IS NULL OR v_r.orientacao IS NULL THEN
    RAISE EXCEPTION 'Preencha a análise e a orientação dada antes de enviar para ciência.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.qa_ocorrencia_registros SET status = 'com_colaborador', tratado_em = now(), atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'enviado_ciencia', 'com_supervisor', 'com_colaborador');
  PERFORM public.qa_oc_notificar(c.user_profile_id, 'Ocorrência para sua ciência',
            v_r.numero || ' foi liberado para você ler e assinar.', '/minhas-ocorrencias')
     FROM public.qa_ocorrencia_envolvidos e JOIN public.colaboradores c ON c.id = e.colaborador_id
    WHERE e.registro_id = p_id;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 5. ETAPA 3 · COLABORADOR (termo de ciência no Autentique ou recusa)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Signatário de um papel dentro do jsonb de um documento.
CREATE OR REPLACE FUNCTION public.qa_oc_sig(p_signatarios jsonb, p_papel text)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$
  SELECT s FROM jsonb_array_elements(p_signatarios) s WHERE s->>'papel' = p_papel LIMIT 1;
$$;

-- Avança para a resolução quando todo envolvido tem o termo assinado (pelos dois)
-- ou a recusa registrada.
CREATE OR REPLACE FUNCTION public.qa_oc_avancar_se_todos_cientes(p_registro_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  SELECT * INTO v_r FROM public.qa_ocorrencia_registros WHERE id = p_registro_id;
  IF v_r.status <> 'com_colaborador' OR EXISTS (
    SELECT 1 FROM public.qa_ocorrencia_envolvidos e
     WHERE e.registro_id = v_r.id AND e.recusa_motivo IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos d
                        WHERE d.envolvido_id = e.id AND d.status = 'assinado')
  ) THEN
    RETURN;
  END IF;
  UPDATE public.qa_ocorrencia_registros SET status = 'aguardando_resolucao', atualizado_em = now() WHERE id = v_r.id;
  PERFORM public.qa_oc_evento(v_r.id, 'ciencia_completa', 'com_colaborador', 'aguardando_resolucao');
  PERFORM public.qa_oc_notificar(c.user_profile_id, 'Ocorrência pronta para a resolução',
            v_r.numero || ': a ciência está completa. Registre o que foi feito para resolver.', '/minhas-ocorrencias')
     FROM public.colaboradores c WHERE c.id = v_r.supervisor_id;
END;
$$;

-- Envolvido da conta logada no registro, pronto para a ciência.
CREATE OR REPLACE FUNCTION public.qa_oc_meu_envolvido(p_r public.qa_ocorrencia_registros)
RETURNS public.qa_ocorrencia_envolvidos
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_e public.qa_ocorrencia_envolvidos;
BEGIN
  SELECT * INTO v_e FROM public.qa_ocorrencia_envolvidos
   WHERE registro_id = p_r.id AND colaborador_id = public.qa_oc_meu_colaborador_id();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Você não está entre os envolvidos do registro %.', p_r.numero USING ERRCODE = '42501';
  END IF;
  IF v_e.recusa_motivo IS NOT NULL OR EXISTS (
       SELECT 1 FROM public.qa_ocorrencia_documentos WHERE envolvido_id = v_e.id AND status = 'assinado') THEN
    RAISE EXCEPTION 'A sua ciência neste registro já foi registrada.' USING ERRCODE = '55000';
  END IF;
  RETURN v_e;
END;
$$;

-- A manifestação fica travada depois que o termo é gerado.
CREATE OR REPLACE FUNCTION public.qa_oc_salvar_manifestacao(p_id uuid, p_manifestacao text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_e public.qa_ocorrencia_envolvidos;
BEGIN
  v_e := public.qa_oc_meu_envolvido(public.qa_oc_travar(p_id, ARRAY['com_colaborador']));
  IF EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos WHERE envolvido_id = v_e.id AND status = 'em_andamento') THEN
    RAISE EXCEPTION 'O termo já foi gerado: a manifestação não muda mais.' USING ERRCODE = '55000';
  END IF;
  IF length(COALESCE(p_manifestacao, '')) > 2000 THEN
    RAISE EXCEPTION 'A manifestação tem até 2000 caracteres.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.qa_ocorrencia_envolvidos SET manifestacao = NULLIF(btrim(p_manifestacao), '') WHERE id = v_e.id;
END;
$$;

-- Roda como o colaborador (handler ocorrencia-gerar-termo). Termo em andamento:
-- devolve o id e o link dele. Senão: os dados do PDF e os signatários
-- (colaborador, depois supervisor).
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
    'signatarios', v_sig);
END;
$$;

-- Recusa ou impedimento registrado pelo supervisor. Um termo em andamento do
-- colaborador é cancelado; devolve os ids do Autentique a apagar.
CREATE OR REPLACE FUNCTION public.qa_oc_registrar_recusa(p_id uuid, p_colaborador_id uuid, p_motivo text)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
  v_e public.qa_ocorrencia_envolvidos;
  v_ids text[];
BEGIN
  IF NULLIF(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo da recusa ou do impedimento.' USING ERRCODE = '22023';
  END IF;
  v_r := public.qa_oc_travar(p_id, ARRAY['com_colaborador']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  SELECT * INTO v_e FROM public.qa_ocorrencia_envolvidos e
   WHERE e.registro_id = p_id AND e.colaborador_id = p_colaborador_id AND e.recusa_motivo IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos d WHERE d.envolvido_id = e.id AND d.status = 'assinado');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este colaborador não está pendente de ciência neste registro.' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos d
              WHERE d.envolvido_id = v_e.id AND d.status = 'em_andamento'
                AND public.qa_oc_sig(d.signatarios, 'colaborador')->>'assinado_em' IS NOT NULL) THEN
    RAISE EXCEPTION 'O colaborador já assinou o termo: falta só a sua assinatura.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.qa_ocorrencia_envolvidos
     SET recusa_motivo = btrim(p_motivo), recusa_registrada_por = auth.uid(), recusa_registrada_em = now(), recusa_origem = 'supervisor'
   WHERE id = v_e.id;
  v_ids := public.qa_oc_cancelar_documentos(p_id, 'termo_ciencia', v_e.id);
  PERFORM public.qa_oc_evento(p_id, 'recusa_registrada', NULL, NULL, v_e.colaborador_nome || ': ' || btrim(p_motivo));
  PERFORM public.qa_oc_avancar_se_todos_cientes(p_id);
  RETURN v_ids;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 6. ETAPA 4 · RESOLUÇÃO DO SUPERVISOR
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_salvar_resolucao(p_id uuid, p_resolucao text, p_acoes text[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  v_r := public.qa_oc_travar(p_id, ARRAY['aguardando_resolucao']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  UPDATE public.qa_ocorrencia_registros
     SET resolucao_supervisor = NULLIF(btrim(p_resolucao), ''), acoes_tomadas = COALESCE(p_acoes, '{}'), atualizado_em = now()
   WHERE id = p_id;
END;
$$;

-- Fecha a resolução e passa à Qualidade, que gera o Registro final. A
-- assinatura do supervisor acontece nesse documento.
CREATE OR REPLACE FUNCTION public.qa_oc_concluir_resolucao(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  v_r := public.qa_oc_travar(p_id, ARRAY['aguardando_resolucao']);
  PERFORM public.qa_oc_exigir_supervisor(v_r);
  IF v_r.resolucao_supervisor IS NULL THEN
    RAISE EXCEPTION 'Registre o que foi feito para resolver antes de concluir.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.qa_ocorrencia_registros
     SET status = 'validacao_final', resolucao_concluida_em = now(), devolucao_motivo = NULL, atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'resolucao_concluida', 'aguardando_resolucao', 'validacao_final');
  PERFORM public.qa_oc_notificar(v_r.criado_por, 'Ocorrência para o Registro final',
    v_r.numero || ': o supervisor concluiu a resolução. Gere o Registro final para as assinaturas.', '/qualidade/ocorrencias');
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 7. ETAPA 5 · REGISTRO FINAL (supervisor, Qualidade e Diretoria)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Quem pode assinar pela Diretoria (escolha da Qualidade ao gerar).
CREATE OR REPLACE FUNCTION public.qa_oc_diretoria_opcoes()
RETURNS TABLE (id uuid, nome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  RETURN QUERY
    SELECT u.id, u.name FROM public.user_profiles u
     WHERE u.id IN (SELECT public.qa_oc_usuarios_com_permissao('canAssinarOcorrenciasDiretoria'))
       AND NULLIF(btrim(u.email), '') IS NOT NULL
     ORDER BY u.name;
END;
$$;

-- Roda como a Qualidade (handler ocorrencia-gerar-registro-final). Documento em
-- andamento: devolve o id e o link. Senão: o registro inteiro para o PDF e os
-- signatários (supervisor, quem gera pela Qualidade, Diretoria escolhida).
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

-- A resolução não basta: cancela o Registro final em andamento (os termos
-- continuam valendo) e sobe a versão. Devolve os ids do Autentique a apagar.
CREATE OR REPLACE FUNCTION public.qa_oc_devolver_supervisor(p_id uuid, p_motivo text)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  IF NULLIF(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Diga o que falta na resolução.' USING ERRCODE = '22023';
  END IF;
  v_r := public.qa_oc_travar(p_id, ARRAY['validacao_final']);
  UPDATE public.qa_ocorrencia_registros
     SET status = 'aguardando_resolucao', versao = versao + 1, devolucao_motivo = btrim(p_motivo),
         resolucao_concluida_em = NULL, atualizado_em = now()
   WHERE id = p_id;
  PERFORM public.qa_oc_evento(p_id, 'devolvido_supervisor', 'validacao_final', 'aguardando_resolucao', btrim(p_motivo));
  PERFORM public.qa_oc_notificar(c.user_profile_id, 'Resolução devolvida',
            'A Qualidade devolveu a resolução de ' || v_r.numero || '.', '/minhas-ocorrencias')
     FROM public.colaboradores c WHERE c.id = v_r.supervisor_id;
  RETURN public.qa_oc_cancelar_documentos(p_id, 'registro_final');
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 8. AUTENTIQUE — só service_role (/api/qualidade)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Grava o documento criado no Autentique. p_signatarios traz o link e o
-- public_id de cada um, guardados à parte. Se falhar, o servidor apaga o
-- documento no Autentique na hora (ele já mandou e-mail aos signatários). p_manifestacao: a que foi no PDF do termo; se mudou
-- no meio, recusa (o servidor apaga o documento e pede para gerar de novo).
CREATE OR REPLACE FUNCTION public.qa_oc_registrar_documento(
  p_registro_id uuid, p_tipo text, p_envolvido_id uuid, p_autentique_id text,
  p_signatarios jsonb, p_autor uuid, p_manifestacao text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_r public.qa_ocorrencia_registros;
  v_id uuid;
BEGIN
  SELECT * INTO v_r FROM public.qa_ocorrencia_registros WHERE id = p_registro_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de ocorrência não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF p_tipo = 'termo_ciencia' THEN
    IF v_r.status <> 'com_colaborador' THEN
      RAISE EXCEPTION 'O registro % não está mais aguardando ciência.', v_r.numero USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos
                WHERE envolvido_id = p_envolvido_id AND status IN ('em_andamento', 'assinado')) THEN
      RAISE EXCEPTION 'Já existe um termo em andamento para este colaborador.' USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_envolvidos
                    WHERE id = p_envolvido_id AND registro_id = p_registro_id AND recusa_motivo IS NULL
                      AND manifestacao IS NOT DISTINCT FROM NULLIF(btrim(p_manifestacao), '')) THEN
      RAISE EXCEPTION 'A manifestação mudou enquanto o termo era gerado. Gere de novo.' USING ERRCODE = '55000';
    END IF;
  ELSIF p_tipo = 'registro_final' THEN
    IF v_r.status <> 'validacao_final' THEN
      RAISE EXCEPTION 'O registro % não está mais na etapa final.', v_r.numero USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos
                WHERE registro_id = p_registro_id AND tipo = 'registro_final' AND status = 'em_andamento') THEN
      RAISE EXCEPTION 'Já existe um Registro final em andamento.' USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Tipo de documento inválido: %.', p_tipo USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.qa_ocorrencia_documentos (registro_id, tipo, envolvido_id, versao, autentique_id, signatarios, criado_por)
  VALUES (p_registro_id, p_tipo, CASE WHEN p_tipo = 'termo_ciencia' THEN p_envolvido_id END, v_r.versao, p_autentique_id,
          (SELECT jsonb_agg(s - 'link' - 'public_id') FROM jsonb_array_elements(p_signatarios) s), p_autor)
  RETURNING id INTO v_id;
  INSERT INTO public.qa_ocorrencia_documento_links (documento_id, user_profile_id, link, public_id)
  SELECT v_id, (s->>'user_profile_id')::uuid, NULLIF(s->>'link', ''), NULLIF(s->>'public_id', '')
    FROM jsonb_array_elements(p_signatarios) s
   WHERE NULLIF(s->>'link', '') IS NOT NULL OR NULLIF(s->>'public_id', '') IS NOT NULL;

  IF p_tipo = 'termo_ciencia' THEN
    PERFORM public.qa_oc_evento(p_registro_id, 'termo_gerado', NULL, NULL,
      (SELECT colaborador_nome FROM public.qa_ocorrencia_envolvidos WHERE id = p_envolvido_id), p_autor);
  ELSE
    PERFORM public.qa_oc_evento(p_registro_id, 'registro_final_gerado', NULL, NULL, NULL, p_autor);
    PERFORM public.qa_oc_notificar((s->>'user_profile_id')::uuid, 'Registro final para assinar',
              v_r.numero || ' aguarda a sua assinatura no Autentique.', '/minhas-ocorrencias')
       FROM jsonb_array_elements(p_signatarios) s
      WHERE s->>'papel' IN ('supervisor', 'diretoria');
  END IF;
  RETURN v_id;
END;
$$;

-- Aplica o estado de um documento lido da API do Autentique. p_signatarios:
-- [{public_id, email, assinado_em, recusado_em, motivo}], casados pelo
-- public_id gravado no registro do documento (e-mail só se não houver). Idempotente: só grava o que é
-- novo; documento desconhecido ou cancelado é ignorado.
CREATE OR REPLACE FUNCTION public.qa_oc_aplicar_documento(p_autentique_id text, p_signatarios jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_registro_id uuid;
  v_r public.qa_ocorrencia_registros;
  v_d public.qa_ocorrencia_documentos;
  v_s jsonb;
  v_in jsonb;
  v_novos jsonb := '[]'::jsonb;
  v_status text;
  v_autor uuid;
  v_termo boolean;
  v_recusa jsonb;
  v_pid text;
BEGIN
  -- Mesma ordem de trava das outras funções: registro, depois documento.
  SELECT registro_id INTO v_registro_id FROM public.qa_ocorrencia_documentos WHERE autentique_id = p_autentique_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ignorado', true, 'motivo', 'desconhecido');
  END IF;
  SELECT * INTO v_r FROM public.qa_ocorrencia_registros WHERE id = v_registro_id FOR UPDATE;
  SELECT * INTO v_d FROM public.qa_ocorrencia_documentos WHERE autentique_id = p_autentique_id FOR UPDATE;
  IF v_d.status = 'cancelado' THEN
    RETURN jsonb_build_object('ignorado', true, 'motivo', 'cancelado', 'documento_id', v_d.id);
  END IF;
  IF v_d.status <> 'em_andamento' THEN
    RETURN jsonb_build_object('ignorado', false, 'registro_id', v_r.id, 'documento_id', v_d.id, 'status', v_d.status,
      'precisa_pdf', v_d.status = 'assinado' AND v_d.caminho_pdf_assinado IS NULL);
  END IF;
  v_termo := v_d.tipo = 'termo_ciencia';

  FOR v_s IN SELECT s FROM jsonb_array_elements(v_d.signatarios) s LOOP
    v_autor := (v_s->>'user_profile_id')::uuid;
    SELECT public_id INTO v_pid FROM public.qa_ocorrencia_documento_links WHERE documento_id = v_d.id AND user_profile_id = v_autor;
    SELECT x INTO v_in FROM jsonb_array_elements(p_signatarios) x
     WHERE CASE WHEN v_pid IS NOT NULL THEN x->>'public_id' = v_pid
                ELSE lower(btrim(x->>'email')) = v_s->>'email' END
     LIMIT 1;
    IF v_in IS NOT NULL AND v_s->>'assinado_em' IS NULL AND v_s->>'recusado_em' IS NULL THEN
      IF NULLIF(v_in->>'assinado_em', '') IS NOT NULL THEN
        v_s := v_s || jsonb_build_object('assinado_em', v_in->'assinado_em');
        PERFORM public.qa_oc_evento(v_r.id, CASE WHEN v_termo THEN 'assinou_termo' ELSE 'assinou_registro_final' END,
                                    NULL, NULL, NULL, v_autor);
        IF v_termo AND v_s->>'papel' = 'colaborador' THEN
          PERFORM public.qa_oc_notificar(c.user_profile_id, 'Termo de ciência para assinar',
                    (v_s->>'nome') || ' assinou o termo de ' || v_r.numero || '. Falta a sua assinatura.', '/minhas-ocorrencias')
             FROM public.colaboradores c WHERE c.id = v_r.supervisor_id;
        END IF;
      ELSIF NULLIF(v_in->>'recusado_em', '') IS NOT NULL THEN
        v_s := v_s || jsonb_build_object('recusado_em', v_in->'recusado_em', 'motivo', NULLIF(btrim(v_in->>'motivo'), ''));
        v_recusa := v_s;
        PERFORM public.qa_oc_evento(v_r.id, CASE WHEN v_s->>'papel' = 'supervisor' THEN 'contestou_' ELSE 'recusou_' END
                                    || CASE WHEN v_termo THEN 'termo' ELSE 'registro_final' END,
                                    NULL, NULL, NULLIF(btrim(v_in->>'motivo'), ''), v_autor);
      END IF;
    END IF;
    v_novos := v_novos || jsonb_build_array(v_s);
  END LOOP;

  v_status := CASE
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_novos) s WHERE s->>'recusado_em' IS NOT NULL) THEN 'recusado'
    WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_novos) s WHERE s->>'assinado_em' IS NULL) THEN 'assinado'
    ELSE 'em_andamento' END;
  UPDATE public.qa_ocorrencia_documentos
     SET signatarios = v_novos, status = v_status,
         finalizado_em = CASE WHEN v_status <> 'em_andamento' THEN now() END
   WHERE id = v_d.id;

  IF v_termo THEN
    -- Recusa do colaborador no Autentique vale como recusa registrada.
    IF v_status = 'recusado' AND v_recusa->>'papel' = 'colaborador' THEN
      UPDATE public.qa_ocorrencia_envolvidos
         SET recusa_motivo = COALESCE(v_recusa->>'motivo', 'Recusou assinar no Autentique.'),
             recusa_registrada_em = now(), recusa_origem = 'autentique'
       WHERE id = v_d.envolvido_id AND recusa_motivo IS NULL;
    END IF;
    IF v_status = 'recusado' THEN
      PERFORM public.qa_oc_notificar(c.user_profile_id,
                CASE WHEN v_recusa->>'papel' = 'supervisor' THEN 'Termo de ciência contestado' ELSE 'Termo de ciência recusado' END,
                (v_recusa->>'nome') || CASE WHEN v_recusa->>'papel' = 'supervisor' THEN ' contestou' ELSE ' recusou' END || ' o termo de ' || v_r.numero || '.', '/minhas-ocorrencias')
         FROM public.colaboradores c WHERE c.id = v_r.supervisor_id;
    END IF;
    IF v_status <> 'em_andamento' THEN
      PERFORM public.qa_oc_avancar_se_todos_cientes(v_r.id);
    END IF;
  ELSIF v_status = 'assinado' AND v_r.status = 'validacao_final' AND v_d.versao = v_r.versao THEN
    UPDATE public.qa_ocorrencia_registros SET status = 'concluida', concluido_em = now(), atualizado_em = now()
     WHERE id = v_r.id;
    PERFORM public.qa_oc_evento(v_r.id, 'concluido', 'validacao_final', 'concluida');
    PERFORM public.qa_oc_notificar(v_r.criado_por, 'Ocorrência concluída', v_r.numero || ' foi concluído.', '/qualidade/ocorrencias');
    PERFORM public.qa_oc_notificar(c.user_profile_id, 'Ocorrência concluída', v_r.numero || ' foi concluído.', '/minhas-ocorrencias')
       FROM public.colaboradores c WHERE c.id = v_r.supervisor_id;
  ELSIF v_status = 'recusado' THEN
    PERFORM public.qa_oc_notificar(v_r.criado_por, CASE WHEN v_recusa->>'papel' = 'supervisor' THEN 'Registro final contestado' ELSE 'Registro final recusado' END,
      (v_recusa->>'nome') || CASE WHEN v_recusa->>'papel' = 'supervisor' THEN ' contestou' ELSE ' recusou' END || ' o Registro final de ' || v_r.numero || '. Devolva ao supervisor ou gere de novo.',
      '/qualidade/ocorrencias');
  END IF;

  RETURN jsonb_build_object('ignorado', false, 'registro_id', v_r.id, 'documento_id', v_d.id, 'status', v_status,
    'precisa_pdf', v_status = 'assinado');
END;
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_gravar_pdf_assinado(p_documento_id uuid, p_caminho text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE public.qa_ocorrencia_documentos SET caminho_pdf_assinado = p_caminho
   WHERE id = p_documento_id AND status = 'assinado';
$$;

CREATE OR REPLACE FUNCTION public.qa_oc_confirmar_cancelamento(p_autentique_id text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE public.qa_ocorrencia_documentos SET cancelamento_pendente = false WHERE autentique_id = p_autentique_id;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 9. LEITURA PARA QUEM NÃO É DA QUALIDADE
-- ═══════════════════════════════════════════════════════════════════════════════

-- Links de assinatura da conta logada nos documentos em andamento.
CREATE OR REPLACE FUNCTION public.qa_oc_meus_links()
RETURNS TABLE (documento_id uuid, link text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT l.documento_id, l.link
    FROM public.qa_ocorrencia_documento_links l
    JOIN public.qa_ocorrencia_documentos d ON d.id = l.documento_id
   WHERE l.user_profile_id = auth.uid() AND d.status = 'em_andamento';
$$;

-- O que o colaborador logado pode ver dos registros em que é envolvido, a partir
-- do envio para ciência: sem análise, classificação, outros envolvidos nem
-- anexos não liberados. termo: o em andamento ou assinado, com o link do
-- próprio (um termo recusado pelo supervisor deixa o colaborador gerar outro).
CREATE OR REPLACE FUNCTION public.qa_oc_minhas_ciencias()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id, 'numero', r.numero, 'status', r.status, 'motivo_nome', r.motivo_nome,
    'data_fato', r.data_fato, 'descricao', r.descricao, 'orientacao', r.orientacao,
    'supervisor_nome', r.supervisor_nome, 'tratado_em', r.tratado_em, 'concluido_em', r.concluido_em,
    'manifestacao', e.manifestacao, 'recusa_motivo', e.recusa_motivo, 'recusa_origem', e.recusa_origem,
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
     AND r.status IN ('com_colaborador', 'aguardando_resolucao', 'validacao_final', 'concluida');
$$;

-- Pendências da conta logada fora da Qualidade (contador do menu): tratar e
-- resolver (supervisor), assinar termo (colaborador e supervisor), assinar o
-- Registro final (supervisor e Diretoria).
CREATE OR REPLACE FUNCTION public.qa_oc_minhas_pendencias()
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH eu AS (SELECT public.qa_oc_meu_colaborador_id() AS id)
  SELECT (
    (SELECT count(*) FROM public.qa_ocorrencia_registros r, eu
      WHERE r.supervisor_id = eu.id AND r.status IN ('com_supervisor', 'aguardando_resolucao'))
  + (SELECT count(*) FROM public.qa_ocorrencia_envolvidos e
       JOIN public.qa_ocorrencia_registros r ON r.id = e.registro_id, eu
      WHERE e.colaborador_id = eu.id AND r.status = 'com_colaborador' AND e.recusa_motivo IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos d
                         WHERE d.envolvido_id = e.id
                           AND (d.status = 'assinado'
                                OR (d.status = 'em_andamento'
                                    AND public.qa_oc_sig(d.signatarios, 'colaborador')->>'assinado_em' IS NOT NULL))))
  + (SELECT count(*) FROM public.qa_ocorrencia_documentos d
      WHERE d.status = 'em_andamento'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(d.signatarios) s
                     WHERE s->>'user_profile_id' = auth.uid()::text AND s->>'papel' <> 'qualidade'
                       AND s->>'assinado_em' IS NULL)
        -- No termo, o supervisor assina depois do colaborador.
        AND (d.tipo = 'registro_final' OR public.qa_oc_sig(d.signatarios, 'colaborador')->>'assinado_em' IS NOT NULL))
  )::integer;
$$;

-- Colaboradores ativos para o formulário da Qualidade (colaboradores só é
-- legível com canViewColaboradores). tem_conta: tem conta com e-mail para assinar.
CREATE OR REPLACE FUNCTION public.qa_oc_colaboradores_opcoes()
RETURNS TABLE (id uuid, nome text, departamento_id uuid, tem_conta boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.qa_oc_exigir_qualidade();
  RETURN QUERY
    SELECT c.id, c.nome, c.departamento_id, NULLIF(btrim(u.email), '') IS NOT NULL
      FROM public.colaboradores c
      LEFT JOIN public.user_profiles u ON u.id = c.user_profile_id
     WHERE c.status = 'ativo'
     ORDER BY c.nome;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 10. RLS — só leitura; escrita pelas funções acima
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.qa_ocorrencia_registros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_ocorrencia_envolvidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_ocorrencia_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_ocorrencia_documento_links ENABLE ROW LEVEL SECURITY; -- sem policy de propósito
ALTER TABLE public.qa_ocorrencia_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_ocorrencia_anexos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS qa_oc_registros_select ON public.qa_ocorrencia_registros;
CREATE POLICY qa_oc_registros_select ON public.qa_ocorrencia_registros
  FOR SELECT TO authenticated USING (public.qa_oc_pode_ver_registro(id));

DROP POLICY IF EXISTS qa_oc_envolvidos_select ON public.qa_ocorrencia_envolvidos;
CREATE POLICY qa_oc_envolvidos_select ON public.qa_ocorrencia_envolvidos
  FOR SELECT TO authenticated USING (public.qa_oc_pode_ver_registro(registro_id));

DROP POLICY IF EXISTS qa_oc_documentos_select ON public.qa_ocorrencia_documentos;
CREATE POLICY qa_oc_documentos_select ON public.qa_ocorrencia_documentos
  FOR SELECT TO authenticated USING (public.qa_oc_pode_ver_registro(registro_id));

DROP POLICY IF EXISTS qa_oc_eventos_select ON public.qa_ocorrencia_eventos;
CREATE POLICY qa_oc_eventos_select ON public.qa_ocorrencia_eventos
  FOR SELECT TO authenticated USING (public.qa_oc_pode_ver_registro(registro_id));

DROP POLICY IF EXISTS qa_oc_anexos_select ON public.qa_ocorrencia_anexos;
CREATE POLICY qa_oc_anexos_select ON public.qa_ocorrencia_anexos
  FOR SELECT TO authenticated USING (public.qa_oc_pode_ver_registro(registro_id));

-- ═══════════════════════════════════════════════════════════════════════════════
-- 11. AUDITORIA — cada mudança feita por um usuário vai para qa_auditoria; as
-- que vêm do Autentique (service_role) ficam na linha do tempo (eventos)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.qa_oc_registros_auditoria_trigger()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO public.qa_auditoria (tabela, registro_id, acao, antes, depois, autor)
    VALUES ('qa_ocorrencia_registros', NEW.id, lower(TG_OP),
            CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW), auth.uid());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qa_oc_registros_auditoria ON public.qa_ocorrencia_registros;
CREATE TRIGGER trg_qa_oc_registros_auditoria
  AFTER INSERT OR UPDATE ON public.qa_ocorrencia_registros
  FOR EACH ROW EXECUTE FUNCTION public.qa_oc_registros_auditoria_trigger();

-- ═══════════════════════════════════════════════════════════════════════════════
-- 12. BUCKET PRIVADO — <registro_id>/<arquivo> e <registro_id>/assinados/<documento>.pdf
-- ═══════════════════════════════════════════════════════════════════════════════

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('qa-ocorrencias-anexos', 'qa-ocorrencias-anexos', false, 10485760,
        ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS qa_oc_anexos_storage_select ON storage.objects;
CREATE POLICY qa_oc_anexos_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'qa-ocorrencias-anexos' AND public.qa_oc_pode_ver_anexo(name));

DROP POLICY IF EXISTS qa_oc_anexos_storage_insert ON storage.objects;
CREATE POLICY qa_oc_anexos_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'qa-ocorrencias-anexos'
    AND public.current_user_has_permission('canManageQualidade')
    AND EXISTS (SELECT 1 FROM public.qa_ocorrencia_registros r
                 WHERE r.id::text = (storage.foldername(name))[1] AND r.status = 'rascunho')
  );

-- Apagar o arquivo só depois de tirar a ficha (qa_oc_alterar_anexo com remover);
-- PDF assinado nunca.
DROP POLICY IF EXISTS qa_oc_anexos_storage_delete ON storage.objects;
CREATE POLICY qa_oc_anexos_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'qa-ocorrencias-anexos'
    AND public.current_user_has_permission('canManageQualidade')
    AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_anexos a WHERE a.caminho = name)
    AND NOT EXISTS (SELECT 1 FROM public.qa_ocorrencia_documentos d WHERE d.caminho_pdf_assinado = name)
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- 13. GRANTS — internas fechadas; ações e leituras abertas a authenticated
-- (cada uma confere quem chama)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Internas.
REVOKE ALL ON FUNCTION public.qa_oc_evento(uuid, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_notificar(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_usuarios_com_permissao(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_signatario(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_travar(uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_cancelar_documentos(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_avancar_se_todos_cientes(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_meu_envolvido(public.qa_ocorrencia_registros) FROM PUBLIC, anon, authenticated;

-- Só o servidor (/api/qualidade, service_role), depois de ler o Autentique.
REVOKE ALL ON FUNCTION public.qa_oc_registrar_documento(uuid, text, uuid, text, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_aplicar_documento(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_gravar_pdf_assinado(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qa_oc_confirmar_cancelamento(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qa_oc_registrar_documento(uuid, text, uuid, text, jsonb, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qa_oc_aplicar_documento(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.qa_oc_gravar_pdf_assinado(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qa_oc_confirmar_cancelamento(text) TO service_role;

-- Ações e leituras: cada uma confere quem chama.
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'qa_oc_salvar_rascunho(uuid, jsonb)',
    'qa_oc_enviar_supervisor(uuid, uuid)',
    'qa_oc_cancelar(uuid, text)',
    'qa_oc_registrar_anexo(uuid, text, text, integer, boolean)',
    'qa_oc_alterar_anexo(uuid, boolean, boolean)',
    'qa_oc_devolver_qualidade(uuid, text)',
    'qa_oc_salvar_tratativa(uuid, text, boolean, text, boolean)',
    'qa_oc_enviar_ciencia(uuid)',
    'qa_oc_salvar_manifestacao(uuid, text)',
    'qa_oc_preparar_termo(uuid)',
    'qa_oc_registrar_recusa(uuid, uuid, text)',
    'qa_oc_salvar_resolucao(uuid, text, text[])',
    'qa_oc_concluir_resolucao(uuid)',
    'qa_oc_diretoria_opcoes()',
    'qa_oc_preparar_registro_final(uuid, uuid)',
    'qa_oc_devolver_supervisor(uuid, text)',
    'qa_oc_meus_links()',
    'qa_oc_minhas_ciencias()',
    'qa_oc_minhas_pendencias()',
    'qa_oc_colaboradores_opcoes()',
    'qa_oc_prazo_previsto()',
    -- Só o próprio id: a tela Minhas ocorrências separa o que é do supervisor.
    'qa_oc_meu_colaborador_id()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

COMMIT;
