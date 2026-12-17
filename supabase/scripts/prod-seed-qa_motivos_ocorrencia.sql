-- Seed de qa_motivos_ocorrencia para PRODUÇÃO (jqxeqmeikqclmmongclj).
--
-- Diagnóstico: o campo "Motivo" do formulário de registro de ocorrência
-- (Qualidade → Ocorrências) só mostra "Selecione" no deploy da Vercel.
-- Mesma causa de prod-seed-qa_setores.sql: 20260820120000_qualidade_piloto.sql
-- cria qa_motivos_ocorrencia com CREATE TABLE IF NOT EXISTS e nenhuma
-- migration insere dado; o projeto de teste já tinha os motivos, produção não.
--
-- Replica os 45 motivos ATIVOS do projeto de teste (eqzqkztgzcngnxmihdom),
-- lidos em 2026-12-16. setor_tipico_id fica nulo (também é nulo no teste).
--
-- Idempotente: ON CONFLICT (nome) DO NOTHING — seguro rodar mais de uma vez.
-- Rodar no SQL Editor do projeto de PRODUÇÃO. Conferir antes:
--   SELECT count(*) FROM qa_motivos_ocorrencia;

INSERT INTO qa_motivos_ocorrencia (nome, ativo) VALUES
  ('AMOSTRA INADEQUADA', true),
  ('ARMAZENAMENTO INADEQUADO', true),
  ('ATRASO', true),
  ('AUTORIZAÇÃO PENDENTE', true),
  ('CADASTRO INCOMPLETO', true),
  ('CADASTRO INCORRETO', true),
  ('COBRANÇA INCORRETA', true),
  ('COLETA INADEQUADA', true),
  ('COMPORTAMENTO INADEQUADO', true),
  ('DESCARTE INADEQUADO', true),
  ('DESCUMPRIMENTO DE PRAZO', true),
  ('DESCUMPRIMENTO DE PROCEDIMENTO', true),
  ('DIVERGÊNCIA DE MATERIAL', true),
  ('DOCUMENTAÇÃO INCOMPLETA', true),
  ('ERRO DE DIGITAÇÃO', true),
  ('ERRO DE SISTEMA', true),
  ('EXAME INCORRETO', true),
  ('FALHA DE COMUNICAÇÃO', true),
  ('FALHA DE CONFERÊNCIA', true),
  ('FALHA DE EQUIPAMENTO', true),
  ('FALHA DE IDENTIFICAÇÃO', true),
  ('FALHA DE REGISTRO', true),
  ('FALHA ENTRE SETORES', true),
  ('FALHA NA HIGIENIZAÇÃO', true),
  ('FALHA NA SUPERVISÃO', true),
  ('FALHA NO ATENDIMENTO', true),
  ('FALTA DE INSUMO', true),
  ('FALTA DE MATERIAL', true),
  ('FALTA DE RETORNO', true),
  ('FALTA DE TREINAMENTO', true),
  ('FATURAMENTO INCORRETO', true),
  ('GLOSA', true),
  ('GUIA INCORRETA', true),
  ('INFORMAÇÃO INCORRETA', true),
  ('LAUDO INCORRETO', true),
  ('MATERIAL INADEQUADO', true),
  ('MATERIAL INSUFICIENTE', true),
  ('NOTIFICAÇÃO NÃO REALIZADA', true),
  ('OCORRÊNCIA NÃO REGISTRADA', true),
  ('PAGAMENTO PENDENTE', true),
  ('PENDÊNCIA NÃO RESOLVIDA', true),
  ('PROCESSO INCORRETO', true),
  ('PROCESSO NÃO REALIZADO', true),
  ('RESULTADO INCORRETO', true),
  ('TRANSPORTE INADEQUADO', true)
ON CONFLICT (nome) DO NOTHING;

SELECT count(*) AS motivos_ativos FROM qa_motivos_ocorrencia WHERE ativo;
