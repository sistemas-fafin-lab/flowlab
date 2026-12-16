/*
  # Situação de Guias — clínica, setor de envio, envio bipado pelo Atendimento e trava do Recebido

  1. `guias`: novas colunas
     - `clinica_id`/`clinica_nome`: Local de Origem da requisição no apLIS
       (`requisicao.IdLocalOrigem` → `fatinstituicao.NomFantasia`), o mesmo "Clínica" do Faturamento.
       Vem do backup do apLIS e da ficha ao vivo; o sistema de Admissão não tem esse dado, então a
       guia do dia fica sem clínica até a reconciliação pelo backup (~1 dia).
     - `setor` ('admissao' | 'atendimento' | NULL = sem setor): setor de quem enviou. Na entrada
       automática é o setor do usuário que admitiu no apLIS (autusuariosetor 2/24), com o cargo do
       FlowLab como desempate (api/_lib/guias/setores.ts). No envio bipado é sempre 'atendimento'.
     - `envio_id`, `enviada_em`, `enviada_por`, `enviada_por_nome`: o envio bipado pelo Atendimento
       (um `envio_id` por clique em "Enviar"). Reenvio de guia Devolvida/Não recebida troca o envio
       e mantém o status (a tarefa no apLIS só fecha quando o Faturamento recebe).
     - `data_referencia` passa a ser a data de envio: COALESCE(enviada_em, admitida_em, created_at).
  2. `guia_registrar_admissoes`: grava clínica e setor; completa clínica/setor vazios de guias que já
     existem; guia nova de quem é do Atendimento NÃO entra sozinha (só pelo envio bipado).
  3. `guia_marcar_status`: Recebido só sai de Recebido com canSupervisionarGuias.
  4. `guia_registrar_envio`: o envio bipado (canEnviarGuias). Regras espelhadas em
     src/modules/guias/utils/dominio.ts (avaliarEnvio), usadas pela prévia de cada bipe.
  5. Permissões canEnviarGuias e canSupervisionarGuias ao Administrador; cargo
     "Supervisor do Faturamento" (cópia do cargo "Faturamento", se existir, + chaves de guias).
*/

-- ─── Permissões ──────────────────────────────────────────────────────────────
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canEnviarGuias"]'::jsonb, updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001' OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canEnviarGuias';
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canSupervisionarGuias"]'::jsonb, updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001' OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canSupervisionarGuias';

-- Cópia feita uma vez: mudanças posteriores no cargo "Faturamento" não se propagam.
INSERT INTO public.custom_roles (name, description, permissions, is_system)
SELECT
  'Supervisor do Faturamento',
  'Permissões do Faturamento e, nas guias, desfazer um Recebido.',
  (SELECT jsonb_agg(DISTINCT k ORDER BY k)
     FROM (SELECT p.key AS k
             FROM public.custom_roles f, LATERAL jsonb_array_elements_text(f.permissions) AS p(key)
            WHERE lower(f.name) = 'faturamento'
           UNION
           SELECT unnest(ARRAY['canConferirGuias', 'canViewSituacaoGuias', 'canSupervisionarGuias'])) t),
  false
ON CONFLICT (name) DO NOTHING;

-- ─── Colunas ─────────────────────────────────────────────────────────────────
ALTER TABLE public.guias
  ADD COLUMN IF NOT EXISTS clinica_id integer,
  ADD COLUMN IF NOT EXISTS clinica_nome text,
  ADD COLUMN IF NOT EXISTS setor text CHECK (setor IN ('admissao', 'atendimento')),
  ADD COLUMN IF NOT EXISTS envio_id uuid,
  ADD COLUMN IF NOT EXISTS enviada_em timestamptz,
  ADD COLUMN IF NOT EXISTS enviada_por uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS enviada_por_nome text;

ALTER TABLE public.guias DROP COLUMN IF EXISTS data_referencia;
ALTER TABLE public.guias
  ADD COLUMN data_referencia timestamptz GENERATED ALWAYS AS (COALESCE(enviada_em, admitida_em, created_at)) STORED;
CREATE INDEX IF NOT EXISTS guias_data_referencia_idx ON public.guias (data_referencia DESC);
CREATE INDEX IF NOT EXISTS guias_envio_idx ON public.guias (envio_id) WHERE envio_id IS NOT NULL;

COMMENT ON COLUMN public.guias.data_referencia IS 'Data de envio: a do envio bipado pelo Atendimento; senão a da admissão; senão a da criação.';
COMMENT ON COLUMN public.guias.setor IS 'Setor de quem enviou: admissao, atendimento ou NULL (sem setor).';

CREATE OR REPLACE FUNCTION public.guia_pode_ver()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_has_permission('canConferirGuias')
      OR public.current_user_has_permission('canViewSituacaoGuias')
      OR public.current_user_has_permission('canGerenciarGuias')
      OR public.current_user_has_permission('canEnviarGuias')
      OR public.current_user_has_permission('canSupervisionarGuias');
$$;

-- ─── Entrada automática ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guia_registrar_admissoes(p_linhas jsonb, p_origem text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  g public.guias;
  v_inseridas integer := 0;
  v_atualizadas integer := 0;
  v_readmissoes integer := 0;
  v_ignoradas integer := 0;
BEGIN
  IF p_origem NOT IN ('admissao', 'aplis', 'pedido_externo', 'bipagem') THEN
    RAISE EXCEPTION 'Origem inválida: %', p_origem USING ERRCODE = '22023';
  END IF;
  IF p_linhas IS NULL OR jsonb_typeof(p_linhas) <> 'array' THEN
    RAISE EXCEPTION 'As linhas precisam ser uma lista.' USING ERRCODE = '22023';
  END IF;

  FOR r IN
    SELECT * FROM jsonb_to_recordset(p_linhas) AS x(
      cod_requisicao text, id_requisicao_aplis bigint, paciente_nome text,
      id_fonte_pagadora integer, fonte_pagadora_nome text, id_convenio integer, convenio_nome text,
      admitida_em timestamptz, admitida_por_login text, admitida_por_nome text,
      clinica_id integer, clinica_nome text, setor text)
  LOOP
    IF r.cod_requisicao IS NULL OR r.cod_requisicao !~ '^[0-9]{13}$' THEN
      v_ignoradas := v_ignoradas + 1;
      CONTINUE;
    END IF;
    IF r.setor IS NOT NULL AND r.setor NOT IN ('admissao', 'atendimento') THEN
      r.setor := NULL;
    END IF;

    SELECT * INTO g FROM public.guias WHERE cod_requisicao = r.cod_requisicao FOR UPDATE;

    IF NOT FOUND THEN
      -- Guia do Atendimento só entra quando o Atendimento bipa o envio.
      IF r.setor = 'atendimento' THEN
        v_ignoradas := v_ignoradas + 1;
        CONTINUE;
      END IF;
      INSERT INTO public.guias (cod_requisicao, id_requisicao_aplis, paciente_nome, id_fonte_pagadora,
                                fonte_pagadora_nome, id_convenio, convenio_nome, admitida_em,
                                admitida_por_login, admitida_por_nome, origem, clinica_id, clinica_nome, setor)
      VALUES (r.cod_requisicao, r.id_requisicao_aplis, r.paciente_nome, r.id_fonte_pagadora,
              r.fonte_pagadora_nome, r.id_convenio, r.convenio_nome, r.admitida_em,
              r.admitida_por_login, r.admitida_por_nome, p_origem, r.clinica_id, r.clinica_nome, r.setor)
      ON CONFLICT (cod_requisicao) DO NOTHING
      RETURNING * INTO g;
      IF g.id IS NULL THEN
        v_ignoradas := v_ignoradas + 1; -- outra leitura inseriu ao mesmo tempo
        CONTINUE;
      END IF;
      INSERT INTO public.guia_eventos (guia_id, tipo, status_novo, dados)
      VALUES (g.id, 'entrada', 'aguardando',
              jsonb_build_object('origem', p_origem, 'admitida_em', r.admitida_em, 'admitida_por', r.admitida_por_nome));
      v_inseridas := v_inseridas + 1;
      CONTINUE;
    END IF;

    -- Clínica e setor vazios são completados sem evento (o envio bipado já fixou o setor).
    IF (g.clinica_nome IS NULL AND r.clinica_nome IS NOT NULL)
       OR (g.setor IS NULL AND g.envio_id IS NULL AND r.setor IS NOT NULL) THEN
      UPDATE public.guias
         SET clinica_id = COALESCE(clinica_id, r.clinica_id),
             clinica_nome = COALESCE(clinica_nome, r.clinica_nome),
             setor = CASE WHEN envio_id IS NULL THEN COALESCE(setor, r.setor) ELSE setor END
       WHERE id = g.id
      RETURNING * INTO g;
    END IF;

    IF g.admitida_em IS NULL AND r.admitida_em IS NOT NULL THEN
      UPDATE public.guias
         SET admitida_em = r.admitida_em,
             admitida_por_login = COALESCE(admitida_por_login, r.admitida_por_login),
             admitida_por_nome = COALESCE(admitida_por_nome, r.admitida_por_nome),
             id_requisicao_aplis = COALESCE(id_requisicao_aplis, r.id_requisicao_aplis),
             paciente_nome = COALESCE(paciente_nome, r.paciente_nome),
             id_fonte_pagadora = COALESCE(id_fonte_pagadora, r.id_fonte_pagadora),
             fonte_pagadora_nome = COALESCE(fonte_pagadora_nome, r.fonte_pagadora_nome),
             id_convenio = COALESCE(id_convenio, r.id_convenio),
             convenio_nome = COALESCE(convenio_nome, r.convenio_nome)
       WHERE id = g.id;
      INSERT INTO public.guia_eventos (guia_id, tipo, dados)
      VALUES (g.id, 'complemento',
              jsonb_build_object('origem', p_origem, 'admitida_em', r.admitida_em, 'admitida_por', r.admitida_por_nome));
      v_atualizadas := v_atualizadas + 1;
      CONTINUE;
    END IF;

    IF r.admitida_em IS NOT NULL AND g.admitida_em IS NOT NULL
       AND r.admitida_em > g.admitida_em + interval '1 minute'
       AND NOT EXISTS (SELECT 1 FROM public.guia_eventos e
                        WHERE e.guia_id = g.id AND e.tipo = 'readmissao'
                          AND (e.dados->>'admitida_em')::timestamptz = r.admitida_em) THEN
      INSERT INTO public.guia_eventos (guia_id, tipo, dados)
      VALUES (g.id, 'readmissao',
              jsonb_build_object('origem', p_origem, 'admitida_em', r.admitida_em, 'admitida_por', r.admitida_por_nome));
      v_readmissoes := v_readmissoes + 1;
    END IF;

    IF g.status = 'aguardando' AND (
         g.id_fonte_pagadora IS DISTINCT FROM COALESCE(r.id_fonte_pagadora, g.id_fonte_pagadora)
      OR g.id_convenio IS DISTINCT FROM COALESCE(r.id_convenio, g.id_convenio)
      OR g.paciente_nome IS DISTINCT FROM COALESCE(r.paciente_nome, g.paciente_nome)) THEN
      UPDATE public.guias
         SET id_fonte_pagadora = COALESCE(r.id_fonte_pagadora, id_fonte_pagadora),
             fonte_pagadora_nome = COALESCE(r.fonte_pagadora_nome, fonte_pagadora_nome),
             id_convenio = COALESCE(r.id_convenio, id_convenio),
             convenio_nome = COALESCE(r.convenio_nome, convenio_nome),
             paciente_nome = COALESCE(r.paciente_nome, paciente_nome)
       WHERE id = g.id;
      v_atualizadas := v_atualizadas + 1;
    ELSE
      v_ignoradas := v_ignoradas + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('inseridas', v_inseridas, 'atualizadas', v_atualizadas,
                            'readmissoes', v_readmissoes, 'ignoradas', v_ignoradas);
END;
$$;

-- ─── Conferência: trava do Recebido ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guia_marcar_status(
  p_usuario_id uuid, p_guia_id uuid, p_status_esperado text, p_status_novo text, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.guias;
  v_novo public.guias;
  v_motivo text := NULLIF(btrim(COALESCE(p_motivo, '')), '');
  v_nome text;
  v_evento bigint;
  v_tarefa text;
BEGIN
  IF p_usuario_id IS NULL OR NOT public.user_has_permission(p_usuario_id, 'canConferirGuias') THEN
    RAISE EXCEPTION 'Você não tem permissão para conferir guias.' USING ERRCODE = '42501';
  END IF;
  IF p_status_novo NOT IN ('aguardando', 'recebido', 'nao_recebido', 'devolvido') THEN
    RAISE EXCEPTION 'Status inválido: %', p_status_novo USING ERRCODE = '22023';
  END IF;

  SELECT * INTO g FROM public.guias WHERE id = p_guia_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guia não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF g.status IS DISTINCT FROM p_status_esperado THEN
    RAISE EXCEPTION 'A guia % mudou para "%" enquanto você conferia.', g.cod_requisicao, g.status USING ERRCODE = 'PT409';
  END IF;
  IF g.status = p_status_novo THEN
    RAISE EXCEPTION 'A guia % já está como "%".', g.cod_requisicao, g.status USING ERRCODE = 'PT409';
  END IF;
  IF g.status = 'recebido' AND NOT public.user_has_permission(p_usuario_id, 'canSupervisionarGuias') THEN
    RAISE EXCEPTION 'A guia % já foi recebida: só o supervisor do Faturamento pode desmarcar.', g.cod_requisicao
      USING ERRCODE = '42501';
  END IF;
  IF p_status_novo IN ('nao_recebido', 'devolvido') AND v_motivo IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo.' USING ERRCODE = '22023';
  END IF;
  IF g.tarefa_situacao IN ('criada', 'pendente', 'incerta') AND p_status_novo <> 'recebido' THEN
    RAISE EXCEPTION 'A guia % tem tarefa no apLIS: ela só sai de "%" ao ser recebida.', g.cod_requisicao, g.status
      USING ERRCODE = 'PT409';
  END IF;

  v_nome := public.guia_nome_usuario(p_usuario_id);
  v_tarefa := CASE
    WHEN p_status_novo IN ('nao_recebido', 'devolvido') THEN 'pendente'
    WHEN g.tarefa_situacao = 'falhou' THEN 'nenhuma'
    ELSE g.tarefa_situacao
  END;

  UPDATE public.guias
     SET status = p_status_novo,
         motivo = CASE WHEN p_status_novo = 'aguardando' THEN NULL ELSE v_motivo END,
         conferida_em = CASE WHEN p_status_novo = 'aguardando' THEN NULL ELSE now() END,
         conferida_por = CASE WHEN p_status_novo = 'aguardando' THEN NULL ELSE p_usuario_id END,
         conferida_por_nome = CASE WHEN p_status_novo = 'aguardando' THEN NULL ELSE v_nome END,
         tarefa_situacao = v_tarefa,
         tarefa_cod_aplis = CASE WHEN p_status_novo IN ('nao_recebido', 'devolvido') THEN NULL ELSE tarefa_cod_aplis END
   WHERE id = g.id
  RETURNING * INTO v_novo;

  INSERT INTO public.guia_eventos (guia_id, tipo, status_anterior, status_novo, motivo, usuario_id, usuario_nome)
  VALUES (g.id, 'status', g.status, p_status_novo, v_motivo, p_usuario_id, v_nome)
  RETURNING id INTO v_evento;

  RETURN jsonb_build_object('guia', to_jsonb(v_novo), 'evento_id', v_evento,
                            'status_anterior', g.status, 'tarefa_anterior', g.tarefa_situacao,
                            'tarefa_cod_anterior', g.tarefa_cod_aplis);
END;
$$;

-- ─── Envio bipado pelo Atendimento ───────────────────────────────────────────
/*
  p_linhas: [{cod_requisicao, id_requisicao_aplis, paciente_nome, id_fonte_pagadora,
  fonte_pagadora_nome, id_convenio, convenio_nome, clinica_id, clinica_nome}] (ficha do apLIS; só é
  usada para criar guia nova). Por linha:
    - não existe → cria (origem bipagem, setor atendimento, Aguardando) = 'enviada';
    - já enviada pelo Atendimento e Devolvido/Não recebido → troca o envio = 'reenviada';
    - já enviada pelo Atendimento em outra situação → 'recusada';
    - sem envio: Recebido ou setor Admissão → 'recusada'; Devolvido/Não recebido → 'reenviada';
      senão → 'enviada' (o Atendimento assume a guia).
  Devolve [{cod_requisicao, resultado, motivo}].
*/
CREATE OR REPLACE FUNCTION public.guia_registrar_envio(p_usuario_id uuid, p_envio_id uuid, p_linhas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  g public.guias;
  v_nome text;
  v_resultado text;
  v_motivo text;
  v_saida jsonb := '[]'::jsonb;
BEGIN
  IF p_usuario_id IS NULL OR NOT public.user_has_permission(p_usuario_id, 'canEnviarGuias') THEN
    RAISE EXCEPTION 'Você não tem permissão para enviar guias.' USING ERRCODE = '42501';
  END IF;
  IF p_envio_id IS NULL OR p_linhas IS NULL OR jsonb_typeof(p_linhas) <> 'array' THEN
    RAISE EXCEPTION 'Envio inválido.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_linhas) > 300 THEN
    RAISE EXCEPTION 'No máximo 300 guias por envio.' USING ERRCODE = '22023';
  END IF;
  v_nome := public.guia_nome_usuario(p_usuario_id);

  FOR r IN
    SELECT * FROM jsonb_to_recordset(p_linhas) AS x(
      cod_requisicao text, id_requisicao_aplis bigint, paciente_nome text,
      id_fonte_pagadora integer, fonte_pagadora_nome text, id_convenio integer, convenio_nome text,
      clinica_id integer, clinica_nome text)
  LOOP
    v_motivo := NULL;
    IF r.cod_requisicao IS NULL OR r.cod_requisicao !~ '^[0-9]{13}$' THEN
      v_saida := v_saida || jsonb_build_object('cod_requisicao', r.cod_requisicao, 'resultado', 'recusada', 'motivo', 'Nº inválido.');
      CONTINUE;
    END IF;

    SELECT * INTO g FROM public.guias WHERE cod_requisicao = r.cod_requisicao FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.guias (cod_requisicao, id_requisicao_aplis, paciente_nome, id_fonte_pagadora,
                                fonte_pagadora_nome, id_convenio, convenio_nome, origem, clinica_id, clinica_nome,
                                setor, envio_id, enviada_em, enviada_por, enviada_por_nome)
      VALUES (r.cod_requisicao, r.id_requisicao_aplis, r.paciente_nome, r.id_fonte_pagadora,
              r.fonte_pagadora_nome, r.id_convenio, r.convenio_nome, 'bipagem', r.clinica_id, r.clinica_nome,
              'atendimento', p_envio_id, now(), p_usuario_id, v_nome)
      RETURNING * INTO g;
      INSERT INTO public.guia_eventos (guia_id, tipo, status_novo, usuario_id, usuario_nome, dados)
      VALUES (g.id, 'envio', 'aguardando', p_usuario_id, v_nome,
              jsonb_build_object('envio_id', p_envio_id, 'setor', 'atendimento'));
      v_saida := v_saida || jsonb_build_object('cod_requisicao', r.cod_requisicao, 'resultado', 'enviada');
      CONTINUE;
    END IF;

    IF g.envio_id IS NOT NULL THEN
      v_resultado := CASE WHEN g.status IN ('devolvido', 'nao_recebido') THEN 'reenviada' ELSE 'recusada' END;
      IF v_resultado = 'recusada' THEN
        v_motivo := format('Já foi enviada por %s em %s.', COALESCE(g.enviada_por_nome, 'Atendimento'),
                           to_char(g.enviada_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI'));
      END IF;
    ELSIF g.status = 'recebido' THEN
      v_resultado := 'recusada';
      v_motivo := 'O Faturamento já recebeu esta guia.';
    ELSIF g.setor = 'admissao' THEN
      v_resultado := 'recusada';
      v_motivo := 'Já foi enviada sozinha quando a Admissão aprovou.';
    ELSE
      v_resultado := CASE WHEN g.status IN ('devolvido', 'nao_recebido') THEN 'reenviada' ELSE 'enviada' END;
    END IF;

    IF v_resultado <> 'recusada' THEN
      UPDATE public.guias
         SET setor = 'atendimento', envio_id = p_envio_id, enviada_em = now(),
             enviada_por = p_usuario_id, enviada_por_nome = v_nome,
             clinica_id = COALESCE(clinica_id, r.clinica_id), clinica_nome = COALESCE(clinica_nome, r.clinica_nome)
       WHERE id = g.id;
      INSERT INTO public.guia_eventos (guia_id, tipo, usuario_id, usuario_nome, dados)
      VALUES (g.id, CASE WHEN v_resultado = 'reenviada' THEN 'reenvio' ELSE 'envio' END, p_usuario_id, v_nome,
              jsonb_build_object('envio_id', p_envio_id, 'setor', 'atendimento', 'envio_anterior', g.envio_id));
    END IF;
    v_saida := v_saida || jsonb_build_object('cod_requisicao', r.cod_requisicao, 'resultado', v_resultado, 'motivo', v_motivo);
  END LOOP;

  RETURN v_saida;
END;
$$;

REVOKE ALL ON FUNCTION public.guia_registrar_envio(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guia_registrar_envio(uuid, uuid, jsonb) TO service_role;
