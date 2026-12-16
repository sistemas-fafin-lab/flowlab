/*
  # Situação de Guias — fontes excluídas no lugar de fontes elegíveis

  Decisão do Faturamento em 07/12/2026: todos os convênios entram na fila de guias; ficam de
  fora só as fontes pagadoras NEXUS (1290), Medigest (1123), ANGELO BOZA (1387) e
  MATER CLINICA (1014). Uma lista de permitidas deixaria de fora toda fonte nova cadastrada no
  apLIS, então a regra passa a ser uma lista de excluídas:

    entra na fila ⇔ a requisição tem fonte pagadora E a fonte não está em guia_fontes_excluidas

  1. `guia_fontes_excluidas` (canGerenciarGuias edita; quem vê a Situação de Guias lê).
  2. Carga com as 4 fontes.
  3. Remove `guia_fontes_elegiveis` (criada em 20261207150000_guia_situacao.sql).

  Guias que já estão na fila não mudam. Para trazer admissões que a regra antiga ignorou, rode o
  "Importar período" da configuração (ou guias-importar) para os dias afetados.
*/

CREATE TABLE IF NOT EXISTS public.guia_fontes_excluidas (
  id_fonte_pagadora  integer PRIMARY KEY,
  nome               text NOT NULL CHECK (btrim(nome) <> ''),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES auth.users(id)
);

COMMENT ON TABLE public.guia_fontes_excluidas IS 'Fontes pagadoras cujas requisições NÃO entram na fila de guias. Toda outra fonte entra. Só a fonte conta, nunca o local de origem.';

ALTER TABLE public.guia_fontes_excluidas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS guia_fontes_excluidas_select ON public.guia_fontes_excluidas;
DROP POLICY IF EXISTS guia_fontes_excluidas_insert ON public.guia_fontes_excluidas;
DROP POLICY IF EXISTS guia_fontes_excluidas_update ON public.guia_fontes_excluidas;
DROP POLICY IF EXISTS guia_fontes_excluidas_delete ON public.guia_fontes_excluidas;

CREATE POLICY guia_fontes_excluidas_select ON public.guia_fontes_excluidas FOR SELECT TO authenticated
  USING (public.guia_pode_ver());
CREATE POLICY guia_fontes_excluidas_insert ON public.guia_fontes_excluidas FOR INSERT TO authenticated
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));
CREATE POLICY guia_fontes_excluidas_update ON public.guia_fontes_excluidas FOR UPDATE TO authenticated
  USING (public.current_user_has_permission('canGerenciarGuias'))
  WITH CHECK (public.current_user_has_permission('canGerenciarGuias'));
CREATE POLICY guia_fontes_excluidas_delete ON public.guia_fontes_excluidas FOR DELETE TO authenticated
  USING (public.current_user_has_permission('canGerenciarGuias'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.guia_fontes_excluidas TO authenticated;
GRANT ALL ON public.guia_fontes_excluidas TO service_role;

INSERT INTO public.guia_fontes_excluidas (id_fonte_pagadora, nome) VALUES
  (1014, 'MATER CLINICA'),
  (1123, 'MEDIGEST'),
  (1290, 'NEXUS'),
  (1387, 'ANGELO BOZA')
ON CONFLICT (id_fonte_pagadora) DO NOTHING;

DROP TABLE IF EXISTS public.guia_fontes_elegiveis;
