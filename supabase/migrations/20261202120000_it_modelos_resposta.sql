/*
  # TI — Modelos de resposta dos chamados

  Texto pronto para a TI usar na conversa do chamado e no texto de resolução (ex.: a lista de
  acessos de um novo colaborador). O texto marca com {{campo}} o que muda de um chamado para o
  outro; a tela pede só esses campos e preenche o resto a partir do chamado.

  Só quem tem `canManageIT` lê e edita: o texto pode levar a senha inicial padrão e links de
  convite, que o solicitante não deve ver. É a mesma permissão que já edita it_requests.

  `tipo_chamado` limita onde o modelo aparece (NULL = em qualquer chamado). Idempotente.
*/

CREATE TABLE IF NOT EXISTS public.it_modelos_resposta (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome          text NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 1 AND 80),
  texto         text NOT NULL CHECK (char_length(btrim(texto)) BETWEEN 1 AND 4000),
  tipo_chamado  text CHECK (tipo_chamado IN ('suporte', 'desenvolvimento', 'consultoria', 'novo_colaborador')),
  created_by    uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.it_modelos_resposta IS
  'Modelos de resposta da TI. O texto usa {{campo}} para o que muda a cada chamado. Só canManageIT lê e edita.';

-- Dois modelos com o mesmo nome (ignorando maiúsculas) só atrapalham a escolha.
CREATE UNIQUE INDEX IF NOT EXISTS it_modelos_resposta_nome_uidx
  ON public.it_modelos_resposta (lower(btrim(nome)));

CREATE OR REPLACE FUNCTION public.it_modelos_resposta_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_it_modelos_resposta_updated_at ON public.it_modelos_resposta;
CREATE TRIGGER trg_it_modelos_resposta_updated_at
  BEFORE UPDATE ON public.it_modelos_resposta
  FOR EACH ROW EXECUTE FUNCTION public.it_modelos_resposta_set_updated_at();

ALTER TABLE public.it_modelos_resposta ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "it_modelos_resposta_select" ON public.it_modelos_resposta;
CREATE POLICY "it_modelos_resposta_select" ON public.it_modelos_resposta
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageIT')));

DROP POLICY IF EXISTS "it_modelos_resposta_insert" ON public.it_modelos_resposta;
CREATE POLICY "it_modelos_resposta_insert" ON public.it_modelos_resposta
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_has_permission('canManageIT')));

DROP POLICY IF EXISTS "it_modelos_resposta_update" ON public.it_modelos_resposta;
CREATE POLICY "it_modelos_resposta_update" ON public.it_modelos_resposta
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageIT')))
  WITH CHECK ((SELECT public.current_user_has_permission('canManageIT')));

DROP POLICY IF EXISTS "it_modelos_resposta_delete" ON public.it_modelos_resposta;
CREATE POLICY "it_modelos_resposta_delete" ON public.it_modelos_resposta
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_has_permission('canManageIT')));

-- ─── Modelo inicial: acessos de um novo colaborador ───────────────────────────
-- Campo automático (vem do chamado): setor.
-- Campos a preencher a cada uso: login, email_pessoal, email_setor, senha_aplis, link_slack. Quem quiser que a senha
-- padrão do apLIS e o link do Slack já venham no texto edita o modelo na tela e troca os dois
-- campos pelo valor fixo — de propósito não vão aqui, para não irem para o git.
INSERT INTO public.it_modelos_resposta (nome, texto, tipo_chamado)
SELECT
  'Novo colaborador — acessos',
  -- $modelo$ ... $modelo$: o texto entra como está, com as quebras de linha (uma sequência de E'...'
  -- em linhas separadas não se concatena no Postgres e dá erro de sintaxe).
  $modelo$1. apLIS: https://lab.aplis.inf.br/index.php
   usuário: {{login}}
   senha: {{senha_aplis}}

2. Novo alias do e-mail do setor {{setor}}:
   {{login}}@laboratoriolab.com.br
   Tudo que chega nele vai para a caixa de e-mail do setor {{setor}}: {{email_setor}}

3. FlowLab: https://flow-lab.vercel.app/
   A senha temporária chegou na caixa de e-mail do setor {{setor}} ou no e-mail pessoal ({{email_pessoal}}), pois a conta foi criada com esse e-mail e depois alterada para o alias. O login é com o novo e-mail.
   login: {{login}}@laboratoriolab.com.br
   senha: está no e-mail

4. LabPoints: https://labpoints.vercel.app/dashboard
   Você cria sua conta com o e-mail novo.

5. Slack, convite: {{link_slack}}
   Entre também com o e-mail novo.$modelo$,
  'novo_colaborador'
WHERE NOT EXISTS (
  SELECT 1 FROM public.it_modelos_resposta WHERE lower(btrim(nome)) = lower('Novo colaborador — acessos')
);
