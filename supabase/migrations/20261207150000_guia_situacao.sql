/*
  # Situação de Guias — fila de guias, conferência do Faturamento e tarefas no apLIS

  Change: openspec/changes/situacao-de-guias (design.md D1, D2, D6, D9).

  1. `guias`: uma linha por requisição do apLIS (cod_requisicao de 13 dígitos), com quem
     admitiu, fonte pagadora, convênio, status no Faturamento e situação da tarefa no apLIS.
     Nunca é apagada.
  2. `guia_eventos`: histórico imutável (entrada, readmissão, complemento, status, tarefa_*).
     Trigger recusa UPDATE e DELETE, inclusive do service role.
  3. `guia_tarefas_aplis`: rastro de cada gravação no apLIS (modelo de aplis_usuario_criacao).
     A trava é por evento de status (`evento_id`), não por guia: devolver, receber e devolver
     de novo gera uma tarefa nova; repetir o mesmo pedido não.
  4. `guia_fontes_elegiveis` e `guia_motivos_sugeridos`: configuração (canGerenciarGuias).
  5. `guia_importacoes` (log de cada leitura) e `guia_importacao_estado` (marca d'água e
     trava de "uma leitura a cada N minutos" por fonte).
  6. Escrita de guias e eventos só pelas RPCs abaixo, chamadas pelo servidor (service role):
     o usuário vai por parâmetro e a permissão é conferida com user_has_permission.
     EXECUTE revogado de PUBLIC/anon/authenticated.
  7. `user_profiles.login_aplis` (filtro "Só as que eu admiti"), gravado pelo createUser e
     pela RPC definir_login_aplis (canManageUsers).
  8. Permissões canConferirGuias, canViewSituacaoGuias e canGerenciarGuias ao Administrador.

  Transição inválida → SQLSTATE PT409 (HTTP 409).
*/

DO $$
BEGIN
  IF to_regprocedure('public.current_user_has_permission(text)') IS NULL
     OR to_regprocedure('public.user_has_permission(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Funções de permissão ausentes: aplique 20261015180000_perm_sem_role_legado.sql antes.';
  END IF;
END $$;

-- ─── Permissões ──────────────────────────────────────────────────────────────
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canConferirGuias"]'::jsonb,
       updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001'
        OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canConferirGuias';
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canViewSituacaoGuias"]'::jsonb,
       updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001'
        OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canViewSituacaoGuias';
UPDATE public.custom_roles cr
   SET permissions = cr.permissions || '["canGerenciarGuias"]'::jsonb,
       updated_at = now()
 WHERE (cr.id = 'a0000000-0000-0000-0000-000000000001'
        OR (cr.is_system AND cr.name = 'Administrador'))
   AND NOT cr.permissions ? 'canGerenciarGuias';

-- ─── Tabelas ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guias (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cod_requisicao        text NOT NULL UNIQUE CHECK (cod_requisicao ~ '^[0-9]{13}$'),
  id_requisicao_aplis   bigint,
  paciente_nome         text,
  id_fonte_pagadora     integer,
  fonte_pagadora_nome   text,
  id_convenio           integer,
  convenio_nome         text,
  admitida_em           timestamptz,
  admitida_por_login    text,
  admitida_por_nome     text,
  origem                text NOT NULL CHECK (origem IN ('admissao', 'aplis', 'pedido_externo', 'bipagem')),
  status                text NOT NULL DEFAULT 'aguardando'
                        CHECK (status IN ('aguardando', 'recebido', 'nao_recebido', 'devolvido')),
  motivo                text,
  conferida_em          timestamptz,
  conferida_por         uuid REFERENCES auth.users(id),
  conferida_por_nome    text,
  tarefa_cod_aplis      text,
  tarefa_situacao       text NOT NULL DEFAULT 'nenhuma'
                        CHECK (tarefa_situacao IN ('nenhuma', 'pendente', 'criada', 'falhou', 'incerta', 'concluida')),
  -- Data usada no filtro de período: a da admissão; para guia criada na bipagem, a da criação.
  data_referencia       timestamptz GENERATED ALWAYS AS (COALESCE(admitida_em, created_at)) STORED,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guias_motivo_obrigatorio
    CHECK (status NOT IN ('nao_recebido', 'devolvido') OR btrim(COALESCE(motivo, '')) <> '')
);

CREATE INDEX IF NOT EXISTS guias_status_idx ON public.guias (status);
CREATE INDEX IF NOT EXISTS guias_data_referencia_idx ON public.guias (data_referencia DESC);
CREATE INDEX IF NOT EXISTS guias_admitida_por_login_idx ON public.guias (lower(admitida_por_login));

COMMENT ON TABLE public.guias IS 'Situação de Guias: uma guia física por requisição do apLIS, do envio pela Admissão à conferência do Faturamento. Escrita só pelas RPCs guia_*.';

CREATE TABLE IF NOT EXISTS public.guia_eventos (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guia_id          uuid NOT NULL REFERENCES public.guias(id) ON DELETE RESTRICT,
  tipo             text NOT NULL CHECK (tipo IN (
                     'entrada', 'readmissao', 'complemento', 'status',
                     'tarefa_criada', 'tarefa_falhou', 'tarefa_incerta', 'tarefa_concluida', 'tarefa_conclusao_falhou')),
  status_anterior  text,
  status_novo      text,
  motivo           text,
  usuario_id       uuid REFERENCES auth.users(id),
  usuario_nome     text,
  dados            jsonb,
  criado_em        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS guia_eventos_guia_idx ON public.guia_eventos (guia_id, criado_em);

COMMENT ON TABLE public.guia_eventos IS 'Histórico imutável de cada guia: entrada na fila, readmissão, mudança de status e tarefas no apLIS.';

CREATE OR REPLACE FUNCTION public.guia_eventos_imutavel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'O histórico da guia não pode ser alterado nem excluído.' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS guia_eventos_imutavel ON public.guia_eventos;
CREATE TRIGGER guia_eventos_imutavel
  BEFORE UPDATE OR DELETE ON public.guia_eventos
  FOR EACH ROW EXECUTE FUNCTION public.guia_eventos_imutavel();

CREATE TABLE IF NOT EXISTS public.guia_tarefas_aplis (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guia_id      uuid NOT NULL REFERENCES public.guias(id) ON DELETE RESTRICT,
  evento_id    bigint REFERENCES public.guia_eventos(id),
  acao         text NOT NULL CHECK (acao IN ('criar', 'finalizar')),
  tipo_tarefa  integer,
  estado       text NOT NULL CHECK (estado IN ('PENDENTE', 'CRIADO', 'RECUSADO_SITE', 'NAO_ENVIADO', 'INCERTO')),
  cod_tarefa   text,
  mensagem     text,
  erro         text,
  usuario_id   uuid REFERENCES auth.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guia_tarefas_aplis_criar_tem_evento CHECK (acao <> 'criar' OR evento_id IS NOT NULL),
  CONSTRAINT guia_tarefas_aplis_finalizar_tem_cod CHECK (acao <> 'finalizar' OR cod_tarefa IS NOT NULL)
);

-- As travas: enquanto houver PENDENTE, CRIADO ou INCERTO, outra tentativa viola o índice (23505).
CREATE UNIQUE INDEX IF NOT EXISTS guia_tarefas_aplis_criar_uidx
  ON public.guia_tarefas_aplis (evento_id)
  WHERE acao = 'criar' AND estado IN ('PENDENTE', 'CRIADO', 'INCERTO');
CREATE UNIQUE INDEX IF NOT EXISTS guia_tarefas_aplis_finalizar_uidx
  ON public.guia_tarefas_aplis (cod_tarefa)
  WHERE acao = 'finalizar' AND estado IN ('PENDENTE', 'CRIADO', 'INCERTO');
CREATE INDEX IF NOT EXISTS guia_tarefas_aplis_guia_idx ON public.guia_tarefas_aplis (guia_id, created_at DESC);

COMMENT ON TABLE public.guia_tarefas_aplis IS 'Rastro de cada criação/conclusão de tarefa no apLIS pela Situação de Guias. PENDENTE é gravado antes do envio; os índices únicos parciais são a trava contra duplicidade.';

CREATE TABLE IF NOT EXISTS public.guia_fontes_elegiveis (
  id_fonte_pagadora  integer PRIMARY KEY,
  nome               text NOT NULL,
  ativa              boolean NOT NULL DEFAULT true,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES auth.users(id)
);

COMMENT ON TABLE public.guia_fontes_elegiveis IS 'Fontes pagadoras cujas requisições entram na fila de guias. Só a fonte conta, nunca o local de origem.';

CREATE TABLE IF NOT EXISTS public.guia_motivos_sugeridos (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  texto      text NOT NULL UNIQUE CHECK (btrim(texto) <> ''),
  ordem      integer NOT NULL DEFAULT 0,
  ativo      boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guia_importacoes (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fonte          text NOT NULL CHECK (fonte IN ('admissao', 'aplis')),
  disparo        text NOT NULL CHECK (disparo IN ('tela', 'rotina', 'manual')),
  iniciada_em    timestamptz NOT NULL DEFAULT now(),
  finalizada_em  timestamptz,
  intervalo_de   timestamptz,
  intervalo_ate  timestamptz,
  lidas          integer NOT NULL DEFAULT 0,
  importadas     integer NOT NULL DEFAULT 0,
  atualizadas    integer NOT NULL DEFAULT 0,
  ignoradas      integer NOT NULL DEFAULT 0,
  erro           text,
  usuario_id     uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS guia_importacoes_iniciada_idx ON public.guia_importacoes (fonte, iniciada_em DESC);

CREATE TABLE IF NOT EXISTS public.guia_importacao_estado (
  fonte                text PRIMARY KEY CHECK (fonte IN ('admissao', 'aplis')),
  marca_dagua          timestamptz,
  ultima_tentativa_em  timestamptz,
  ultimo_sucesso_em    timestamptz
);

INSERT INTO public.guia_importacao_estado (fonte) VALUES ('admissao'), ('aplis')
ON CONFLICT (fonte) DO NOTHING;

-- ─── updated_at ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guia_tocar_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guias_updated_at ON public.guias;
CREATE TRIGGER guias_updated_at BEFORE UPDATE ON public.guias
  FOR EACH ROW EXECUTE FUNCTION public.guia_tocar_updated_at();

DROP TRIGGER IF EXISTS guia_tarefas_aplis_updated_at ON public.guia_tarefas_aplis;
CREATE TRIGGER guia_tarefas_aplis_updated_at BEFORE UPDATE ON public.guia_tarefas_aplis
  FOR EACH ROW EXECUTE FUNCTION public.guia_tocar_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.guias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_tarefas_aplis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_fontes_elegiveis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_motivos_sugeridos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_importacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guia_importacao_estado ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.guia_pode_ver()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_has_permission('canConferirGuias')
      OR public.current_user_has_permission('canViewSituacaoGuias')
      OR public.current_user_has_permission('canGerenciarGuias');
$$;

DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename IN ('guias', 'guia_eventos', 'guia_tarefas_aplis', 'guia_fontes_elegiveis',
                                'guia_motivos_sugeridos', 'guia_importacoes', 'guia_importacao_estado')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

CREATE POLICY guias_select ON public.guias FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_eventos_select ON public.guia_eventos FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_tarefas_aplis_select ON public.guia_tarefas_aplis FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_importacoes_select ON public.guia_importacoes FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_importacao_estado_select ON public.guia_importacao_estado FOR SELECT TO authenticated USING (public.guia_pode_ver());

CREATE POLICY guia_fontes_elegiveis_select ON public.guia_fontes_elegiveis FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_fontes_elegiveis_insert ON public.guia_fontes_elegiveis FOR INSERT TO authenticated
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));
CREATE POLICY guia_fontes_elegiveis_update ON public.guia_fontes_elegiveis FOR UPDATE TO authenticated
  USING (public.current_user_has_permission('canGerenciarGuias'))
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));

CREATE POLICY guia_motivos_sugeridos_select ON public.guia_motivos_sugeridos FOR SELECT TO authenticated USING (public.guia_pode_ver());
CREATE POLICY guia_motivos_sugeridos_insert ON public.guia_motivos_sugeridos FOR INSERT TO authenticated
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));
CREATE POLICY guia_motivos_sugeridos_update ON public.guia_motivos_sugeridos FOR UPDATE TO authenticated
  USING (public.current_user_has_permission('canGerenciarGuias'))
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));
CREATE POLICY guia_motivos_sugeridos_delete ON public.guia_motivos_sugeridos FOR DELETE TO authenticated
  USING (public.current_user_has_permission('canGerenciarGuias'));

-- ─── RPCs (só o servidor chama) ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guia_nome_usuario(p_usuario_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(btrim(up.name), ''), up.email) FROM public.user_profiles up WHERE up.id = p_usuario_id;
$$;

-- Trava "no máximo uma leitura a cada p_intervalo_segundos" por fonte, entre instâncias.
-- Devolve {reservado, marca_dagua}. p_intervalo_segundos = 0 força (rotina, manual).
CREATE OR REPLACE FUNCTION public.guia_reservar_sincronizacao(p_fonte text, p_intervalo_segundos integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_marca timestamptz;
BEGIN
  INSERT INTO public.guia_importacao_estado (fonte) VALUES (p_fonte) ON CONFLICT (fonte) DO NOTHING;

  UPDATE public.guia_importacao_estado
     SET ultima_tentativa_em = now()
   WHERE fonte = p_fonte
     AND (ultima_tentativa_em IS NULL
          OR ultima_tentativa_em <= now() - make_interval(secs => GREATEST(p_intervalo_segundos, 0)))
  RETURNING marca_dagua INTO v_marca;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('reservado', false);
  END IF;
  RETURN jsonb_build_object('reservado', true, 'marca_dagua', v_marca);
END;
$$;

-- Fim de uma leitura bem-sucedida: avança a marca d'água (nunca para trás).
CREATE OR REPLACE FUNCTION public.guia_concluir_sincronizacao(p_fonte text, p_marca_dagua timestamptz)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.guia_importacao_estado
     SET marca_dagua = CASE
                         WHEN p_marca_dagua IS NULL THEN marca_dagua
                         WHEN marca_dagua IS NULL OR p_marca_dagua > marca_dagua THEN p_marca_dagua
                         ELSE marca_dagua
                       END,
         ultimo_sucesso_em = now()
   WHERE fonte = p_fonte;
$$;

/*
  Entrada na fila, idempotente por cod_requisicao. `p_linhas` é uma lista de objetos com as
  colunas de `guias` (cod_requisicao, id_requisicao_aplis, paciente_nome, id_fonte_pagadora,
  fonte_pagadora_nome, id_convenio, convenio_nome, admitida_em, admitida_por_login,
  admitida_por_nome). A elegibilidade já foi conferida pelo chamador.
    - guia nova: entra como aguardando, evento `entrada`;
    - guia sem dados de admissão (criada na bipagem): completa os campos nulos, evento `complemento`;
    - admissão posterior à registrada (e ainda não registrada): evento `readmissao`, sem mudar nada;
    - guia aguardando: fonte, convênio e paciente acompanham a origem.
  O status de guia existente nunca muda aqui.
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
      admitida_em timestamptz, admitida_por_login text, admitida_por_nome text)
  LOOP
    IF r.cod_requisicao IS NULL OR r.cod_requisicao !~ '^[0-9]{13}$' THEN
      v_ignoradas := v_ignoradas + 1;
      CONTINUE;
    END IF;

    SELECT * INTO g FROM public.guias WHERE cod_requisicao = r.cod_requisicao FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.guias (cod_requisicao, id_requisicao_aplis, paciente_nome, id_fonte_pagadora,
                                fonte_pagadora_nome, id_convenio, convenio_nome, admitida_em,
                                admitida_por_login, admitida_por_nome, origem)
      VALUES (r.cod_requisicao, r.id_requisicao_aplis, r.paciente_nome, r.id_fonte_pagadora,
              r.fonte_pagadora_nome, r.id_convenio, r.convenio_nome, r.admitida_em,
              r.admitida_por_login, r.admitida_por_nome, p_origem)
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

/*
  Mudança de status de uma guia. Confere a permissão do usuário, trava a linha e compara com o
  status que a tela viu (diverge → PT409). Regras:
    - nao_recebido/devolvido exigem motivo;
    - com tarefa criada, pendente ou incerta no apLIS, a guia só pode ir para recebido;
    - nao_recebido/devolvido deixam a tarefa `pendente` (o servidor a cria em seguida).
  Devolve {guia, evento_id, status_anterior, tarefa_anterior, tarefa_cod_anterior}.
*/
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

-- Lote: marca como recebido as guias que ainda não estão; devolve o que mudou em cada uma.
CREATE OR REPLACE FUNCTION public.guia_marcar_recebidas(p_usuario_id uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.guias;
  v_nome text;
  v_evento bigint;
  v_saida jsonb := '[]'::jsonb;
BEGIN
  IF p_usuario_id IS NULL OR NOT public.user_has_permission(p_usuario_id, 'canConferirGuias') THEN
    RAISE EXCEPTION 'Você não tem permissão para conferir guias.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(array_length(p_ids, 1), 0) > 500 THEN
    RAISE EXCEPTION 'No máximo 500 guias por vez.' USING ERRCODE = '22023';
  END IF;
  v_nome := public.guia_nome_usuario(p_usuario_id);

  FOR g IN SELECT * FROM public.guias WHERE id = ANY(p_ids) AND status <> 'recebido' ORDER BY cod_requisicao FOR UPDATE
  LOOP
    UPDATE public.guias
       SET status = 'recebido', motivo = NULL, conferida_em = now(), conferida_por = p_usuario_id,
           conferida_por_nome = v_nome,
           tarefa_situacao = CASE WHEN tarefa_situacao = 'falhou' THEN 'nenhuma' ELSE tarefa_situacao END
     WHERE id = g.id;
    INSERT INTO public.guia_eventos (guia_id, tipo, status_anterior, status_novo, usuario_id, usuario_nome, dados)
    VALUES (g.id, 'status', g.status, 'recebido', p_usuario_id, v_nome, jsonb_build_object('lote', true))
    RETURNING id INTO v_evento;
    v_saida := v_saida || jsonb_build_object('id', g.id, 'cod_requisicao', g.cod_requisicao,
                                             'status_anterior', g.status, 'tarefa_anterior', g.tarefa_situacao,
                                             'tarefa_cod_anterior', g.tarefa_cod_aplis, 'evento_id', v_evento);
  END LOOP;

  RETURN v_saida;
END;
$$;

-- Desfecho de uma gravação no apLIS na guia: situação da tarefa + evento no histórico.
CREATE OR REPLACE FUNCTION public.guia_registrar_tarefa(
  p_guia_id uuid, p_situacao text, p_cod_tarefa text, p_tipo_evento text, p_usuario_id uuid, p_dados jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_situacao NOT IN ('pendente', 'criada', 'falhou', 'incerta', 'concluida') THEN
    RAISE EXCEPTION 'Situação de tarefa inválida: %', p_situacao USING ERRCODE = '22023';
  END IF;
  UPDATE public.guias
     SET tarefa_situacao = p_situacao,
         tarefa_cod_aplis = COALESCE(p_cod_tarefa, tarefa_cod_aplis)
   WHERE id = p_guia_id;
  INSERT INTO public.guia_eventos (guia_id, tipo, usuario_id, usuario_nome, dados)
  VALUES (p_guia_id, p_tipo_evento, p_usuario_id,
          CASE WHEN p_usuario_id IS NULL THEN NULL ELSE public.guia_nome_usuario(p_usuario_id) END,
          p_dados);
END;
$$;

REVOKE ALL ON FUNCTION public.guia_nome_usuario(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_reservar_sincronizacao(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_concluir_sincronizacao(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_registrar_admissoes(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_marcar_status(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_marcar_recebidas(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guia_registrar_tarefa(uuid, text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guia_nome_usuario(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_reservar_sincronizacao(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_concluir_sincronizacao(text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_registrar_admissoes(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_marcar_status(uuid, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_marcar_recebidas(uuid, uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.guia_registrar_tarefa(uuid, text, text, text, uuid, jsonb) TO service_role;

-- ─── user_profiles.login_aplis ───────────────────────────────────────────────
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS login_aplis text;
CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_login_aplis_uidx
  ON public.user_profiles (lower(login_aplis))
  WHERE login_aplis IS NOT NULL AND deleted_at IS NULL;
COMMENT ON COLUMN public.user_profiles.login_aplis IS 'Login do apLIS desta pessoa (filtro "Só as que eu admiti" da Situação de Guias). Gravado pelo Novo Usuário ao criar o usuário no apLIS ou pela RPC definir_login_aplis.';

-- Privilégio por coluna (20261203100000): authenticated lê o login, não grava direto.
GRANT SELECT (login_aplis) ON public.user_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.definir_login_aplis(p_user_id uuid, p_login text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_login text := NULLIF(lower(btrim(COALESCE(p_login, ''))), '');
BEGIN
  IF NOT public.current_user_has_permission('canManageUsers') THEN
    RAISE EXCEPTION 'Você não tem permissão para gerenciar usuários.' USING ERRCODE = '42501';
  END IF;
  IF v_login IS NOT NULL AND v_login !~ '^[a-z0-9._-]{2,60}$' THEN
    RAISE EXCEPTION 'Login do apLIS inválido.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.user_profiles SET login_aplis = v_login WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Este login do apLIS já está vinculado a outro usuário do Flow.' USING ERRCODE = 'PT409';
END;
$$;

REVOKE ALL ON FUNCTION public.definir_login_aplis(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_login_aplis(uuid, text) TO authenticated;

-- ─── Carga inicial ───────────────────────────────────────────────────────────
-- Fontes ativas de convênio (fatinstituicao.Segmento = 11, FontePagadora = 1) lidas no backup
-- em 07/12/2026, que já incluem AMHP-DF (1025) e PARTICULAR (1102). Ficam de fora NEXUS (1290),
-- Medigest (1123), ANGELO BOZA (1387) e MATER CLINICA (1014). Revisar com o gestor antes do go-live.
INSERT INTO public.guia_fontes_elegiveis (id_fonte_pagadora, nome) VALUES
  (1000, 'BRADESCO SAUDE S/A 421715'),
  (1007, 'AMIL'),
  (1008, 'ASSEFAZ'),
  (1009, 'CASSI'),
  (1025, 'AMHP-DF'),
  (1048, 'FACEB'),
  (1049, 'E-VIDA'),
  (1050, 'ALLIANZ SAÚDE'),
  (1052, 'POSTAL SAÚDE'),
  (1054, '090 SULAMERICA'),
  (1063, 'MPF'),
  (1067, 'STM'),
  (1078, 'SUL AMERICA COMPANHIA DE SEGURO SAÚDE'),
  (1097, 'E-VIDAPER'),
  (1098, 'CASSI-PER'),
  (1101, 'SAUDE CAIXA'),
  (1102, 'PARTICULAR'),
  (1122, 'BRADESCO SAUDE - 005711'),
  (1129, 'LAB PLANASSISTE'),
  (1190, 'MPM'),
  (1197, 'SIS SENADO'),
  (1204, 'FUSEX'),
  (1227, 'TST'),
  (1228, 'TRT'),
  (1231, 'TJDFT'),
  (1232, 'TRE-SAÚDE'),
  (1235, 'STF'),
  (1251, 'PMDF'),
  (1252, 'STJ'),
  (1253, 'FASCAL'),
  (1257, 'INAS GDF'),
  (1268, 'BRB SAÚDE'),
  (1281, 'POLÍCIA FEDERAL'),
  (1282, 'GEAP Autogestão em Saúde'),
  (1283, 'CÂMARA DOS DEPUTADOS'),
  (1355, 'PLAN ASSISTE MPU')
ON CONFLICT (id_fonte_pagadora) DO NOTHING;

INSERT INTO public.guia_motivos_sugeridos (texto, ordem) VALUES
  ('Falta senha de autorização', 10),
  ('Falta assinatura do paciente', 20),
  ('Pedido médico divergente', 30),
  ('Pedido médico sem carimbo e/ou assinatura', 40),
  ('Guia sem assinatura', 50),
  ('Biópsia com código errado', 60),
  ('Guia não veio no malote', 70),
  ('Veio só a cópia da guia', 80)
ON CONFLICT (texto) DO NOTHING;
