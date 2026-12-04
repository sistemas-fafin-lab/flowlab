-- EVA — Google Workspace (D51 a D55; issue 37).
--
-- A EVA usa uma conta de serviço do Google com delegação em todo o domínio, agindo como a conta
-- fixa da TI (GOOGLE_EVA_CONTA, na Vercel). O que ela faz com isso:
-- 1. Agenda (D52): a pauta sai 1 h antes da hora real da reunião da equipe, e o "fora do
--    escritório" de cada membro vira ausência. Para isso, cada membro ganha o e-mail do Google,
--    que no FlowLab costuma ser outro.
-- 2. Anotações do Meet (D53): as anotações do Gemini anexadas aos eventos da conta fixa viram
--    reuniões, analisadas como as do Granola.
-- 3. Gmail (D54): os e-mails para a conta fixa viram chamados; as respostas no mesmo assunto
--    viram comentários do chamado. ti_agente_emails guarda o que foi feito com cada e-mail.
-- 4. Reunião com Meet (D55): o pedido pelo WhatsApp passa pelo SIM (tipo de comando `reuniao`).
--
-- Tudo nasce desligado. Idempotente.

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1. CONFIGURAÇÃO
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.ti_agente_config
  ADD COLUMN IF NOT EXISTS google_agenda_ativa      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reuniao_agenda_titulo    text,
  ADD COLUMN IF NOT EXISTS google_notas_ativa       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS google_gmail_ativo       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS gmail_desde              timestamptz,
  ADD COLUMN IF NOT EXISTS gmail_solicitante_padrao uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS google_verificado_em     timestamptz,
  ADD COLUMN IF NOT EXISTS google_ultimo_erro       text,
  ADD COLUMN IF NOT EXISTS google_ausencias_em      timestamptz,
  ADD COLUMN IF NOT EXISTS google_notas_em          timestamptz;

COMMENT ON COLUMN public.ti_agente_config.google_agenda_ativa IS 'D52: a pauta pela hora real da reunião na agenda da conta fixa e o "fora do escritório" de cada membro como ausência.';
COMMENT ON COLUMN public.ti_agente_config.reuniao_agenda_titulo IS 'D52: parte do título do evento da reunião da equipe na agenda da conta fixa ("Reunião da TI"). Vazio = vale o dia e a hora de Configurações.';
COMMENT ON COLUMN public.ti_agente_config.google_notas_ativa IS 'D53: as anotações do Gemini anexadas aos eventos da conta fixa viram reuniões analisadas.';
COMMENT ON COLUMN public.ti_agente_config.google_gmail_ativo IS 'D54: os e-mails que chegam à conta fixa viram chamados.';
COMMENT ON COLUMN public.ti_agente_config.gmail_desde IS 'D54: só os e-mails depois desta hora viram chamado. O servidor grava na primeira volta depois de ligar: a caixa antiga não vira uma enxurrada de chamados.';
COMMENT ON COLUMN public.ti_agente_config.gmail_solicitante_padrao IS 'D54: em nome de quem fica o chamado de um e-mail do domínio cujo remetente não tem conta no FlowLab com esse e-mail.';
COMMENT ON COLUMN public.ti_agente_config.google_ultimo_erro IS 'D51: o erro da última chamada ao Google (null = a última deu certo). Vira aviso da saúde das integrações.';

-- ═══════════════════════════════════════════════════════════════════════════════
-- 2. MEMBROS
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.ti_agente_membros
  ADD COLUMN IF NOT EXISTS google_email     text,
  ADD COLUMN IF NOT EXISTS ausencia_google  text;

ALTER TABLE public.ti_agente_membros DROP CONSTRAINT IF EXISTS ti_agente_membros_google_email_check;
ALTER TABLE public.ti_agente_membros ADD CONSTRAINT ti_agente_membros_google_email_check
  CHECK (google_email IS NULL OR google_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

COMMENT ON COLUMN public.ti_agente_membros.google_email IS 'D52: a conta do Google da pessoa (a do FlowLab costuma ser outra). Serve para ler o "fora do escritório", convidar para reuniões e reconhecer os e-mails dela.';
COMMENT ON COLUMN public.ti_agente_membros.ausencia_google IS 'D52: as datas que a Agenda gravou ("de|até"). Se a ausência atual for outra, ela foi mudada à mão, e a Agenda não mexe mais.';

-- ═══════════════════════════════════════════════════════════════════════════════
-- 3. REUNIÕES DO MEET
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.ti_agente_reunioes ADD COLUMN IF NOT EXISTS google_evento_id text;
CREATE UNIQUE INDEX IF NOT EXISTS ti_agente_reunioes_google_evento_id_key ON public.ti_agente_reunioes (google_evento_id);

ALTER TABLE public.ti_agente_reunioes DROP CONSTRAINT IF EXISTS ti_agente_reunioes_origem_check;
ALTER TABLE public.ti_agente_reunioes ADD CONSTRAINT ti_agente_reunioes_origem_check
  CHECK (origem IN ('granola', 'manual', 'meet'));

COMMENT ON COLUMN public.ti_agente_reunioes.google_evento_id IS 'D53: o evento da agenda da conta fixa cujas anotações do Gemini viraram esta reunião.';

-- ═══════════════════════════════════════════════════════════════════════════════
-- 4. PEDIDO DE REUNIÃO PELO WHATSAPP
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.ti_agente_comandos DROP CONSTRAINT IF EXISTS ti_agente_comandos_tipo_check;
ALTER TABLE public.ti_agente_comandos ADD CONSTRAINT ti_agente_comandos_tipo_check
  CHECK (tipo IN ('cobrar', 'aprovar', 'rejeitar', 'avisar_grupo', 'lista_sugestoes', 'avisar_pessoa', 'avisar_equipe', 'reuniao'));

-- ═══════════════════════════════════════════════════════════════════════════════
-- 5. E-MAILS LIDOS
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.ti_agente_emails (
  gmail_id    text PRIMARY KEY,
  thread_id   text NOT NULL,
  remetente   text,
  assunto     text,
  resultado   text NOT NULL
    CONSTRAINT ti_agente_emails_resultado_check CHECK (resultado IN ('chamado', 'comentario', 'ignorado', 'erro')),
  motivo      text,
  chamado_id  uuid REFERENCES public.it_requests(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ti_agente_emails_created_at_idx ON public.ti_agente_emails (created_at DESC);

COMMENT ON TABLE public.ti_agente_emails IS 'D54: cada e-mail da conta fixa que a EVA leu e o que fez com ele (chamado novo, comentário, ignorado e por quê). Só o servidor grava.';

ALTER TABLE public.ti_agente_emails ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ti_agente_emails_select ON public.ti_agente_emails;
CREATE POLICY ti_agente_emails_select ON public.ti_agente_emails
  FOR SELECT TO authenticated
  USING (public.ti_agente_pode('canConfigureAgenteTI') OR public.ti_agente_pode('canManageAgenteTI'));
