-- ═══════════════════════════════════════════════════════════════════════════════
-- Situação de Guias: o histórico aceita os eventos do envio bipado
-- Migration: 20261210130000_guia_eventos_tipo_envio.sql
--
-- guia_registrar_envio (20261209120000 e 20261210120000) grava eventos 'envio' e 'reenvio', mas o
-- CHECK de guia_eventos.tipo (20261207150000) não os tinha: todo "Enviar" falhava com 23514 e a
-- tela mostrava "Não foi possível gravar a conferência". Nada era gravado (a RPC é uma transação).
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.guia_eventos DROP CONSTRAINT IF EXISTS guia_eventos_tipo_check;
ALTER TABLE public.guia_eventos ADD CONSTRAINT guia_eventos_tipo_check CHECK (tipo IN (
  'entrada', 'readmissao', 'complemento', 'status',
  'tarefa_criada', 'tarefa_falhou', 'tarefa_incerta', 'tarefa_concluida', 'tarefa_conclusao_falhou',
  'envio', 'reenvio'));
