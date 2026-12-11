-- ═══════════════════════════════════════════════════════════════════════════════
-- Situação de Guias: o envio bipado leva o setor de quem envia
-- Migration: 20261210120000_guia_envio_setor_de_quem_envia.sql
--
-- Quem usa o sistema de Admissão é do setor de Admissão: quando quem bipa o envio na Situação das
-- guias aparece como autor de entradas no sistema de Admissão, o envio é da Admissão; senão, do
-- Atendimento. A API decide (api/_lib/guias/setores.ts, setorDoEnvio) e passa p_setor; antes a
-- RPC gravava 'atendimento' fixo. O resto da regra não muda.
-- ═══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.guia_registrar_envio(uuid, uuid, jsonb);

CREATE OR REPLACE FUNCTION public.guia_registrar_envio(p_usuario_id uuid, p_envio_id uuid, p_linhas jsonb, p_setor text DEFAULT 'atendimento')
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
  IF p_setor IS NULL OR p_setor NOT IN ('admissao', 'atendimento') THEN
    RAISE EXCEPTION 'Setor do envio inválido.' USING ERRCODE = '22023';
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
              p_setor, p_envio_id, now(), p_usuario_id, v_nome)
      RETURNING * INTO g;
      INSERT INTO public.guia_eventos (guia_id, tipo, status_novo, usuario_id, usuario_nome, dados)
      VALUES (g.id, 'envio', 'aguardando', p_usuario_id, v_nome,
              jsonb_build_object('envio_id', p_envio_id, 'setor', p_setor));
      v_saida := v_saida || jsonb_build_object('cod_requisicao', r.cod_requisicao, 'resultado', 'enviada');
      CONTINUE;
    END IF;

    IF g.envio_id IS NOT NULL THEN
      v_resultado := CASE WHEN g.status IN ('devolvido', 'nao_recebido') THEN 'reenviada' ELSE 'recusada' END;
      IF v_resultado = 'recusada' THEN
        v_motivo := format('Já foi enviada por %s em %s.', COALESCE(g.enviada_por_nome, 'outro usuário'),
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
         SET setor = p_setor, envio_id = p_envio_id, enviada_em = now(),
             enviada_por = p_usuario_id, enviada_por_nome = v_nome,
             clinica_id = COALESCE(clinica_id, r.clinica_id), clinica_nome = COALESCE(clinica_nome, r.clinica_nome)
       WHERE id = g.id;
      INSERT INTO public.guia_eventos (guia_id, tipo, usuario_id, usuario_nome, dados)
      VALUES (g.id, CASE WHEN v_resultado = 'reenviada' THEN 'reenvio' ELSE 'envio' END, p_usuario_id, v_nome,
              jsonb_build_object('envio_id', p_envio_id, 'setor', p_setor, 'envio_anterior', g.envio_id));
    END IF;
    v_saida := v_saida || jsonb_build_object('cod_requisicao', r.cod_requisicao, 'resultado', v_resultado, 'motivo', v_motivo);
  END LOOP;

  RETURN v_saida;
END;
$$;

REVOKE ALL ON FUNCTION public.guia_registrar_envio(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guia_registrar_envio(uuid, uuid, jsonb, text) TO service_role;
