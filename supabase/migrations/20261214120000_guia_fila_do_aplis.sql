/*
  # Situação de Guias — a fila volta a vir do apLIS

  Decisão do Faturamento em 14/12/2026: a fila de guias volta a ser toda requisição admitida no
  apLIS (convênios e particulares), lida pelo backup do apLIS; o banco do sistema de Admissão fica
  desligado no código (api/_lib/guias/bancoAdmissao.ts, ADMISSAO_ATIVA).

  1. guia_registrar_admissoes deixa de ignorar guia nova do setor Atendimento: o setor de quem
     admitiu continua gravado, mas toda admissão entra.
  2. Fontes excluídas passam a ser só: ABAC (1155), NEXUS (1290), MATER CLINICA (1014),
     ECOMED (1222), ANGELO BOZA - ECCARD (1387), DR GUSTAVO DIAS ECCARD (1385) e Cortesia (100).
     Medigest (1123) volta a entrar. Ids conferidos em fatinstituicao no backup em 14/12/2026.

  Guias que já estão na fila não mudam. Para trazer o que ficou de fora, rode o "Importar
  período" da configuração (até 31 dias por vez).
*/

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

DELETE FROM public.guia_fontes_excluidas
 WHERE id_fonte_pagadora NOT IN (1155, 1290, 1014, 1222, 1387, 1385, 100);

INSERT INTO public.guia_fontes_excluidas (id_fonte_pagadora, nome) VALUES
  (1155, 'ABAC'),
  (1290, 'NEXUS'),
  (1014, 'MATER CLINICA'),
  (1222, 'ECOMED'),
  (1387, 'ANGELO BOZA QUINTANA VIEIRA MARTINS - ECCARD'),
  (1385, 'DR GUSTAVO DIAS ECCARD'),
  (100, 'Cortesia')
ON CONFLICT (id_fonte_pagadora) DO NOTHING;
