-- Contrato de leitura do FlowLab no banco do sistema de Admissão.
-- Rodar no SQL Editor do Supabase da Admissão, com o usuário postgres.
-- O FlowLab só lê: o role flowlab_leitura enxerga apenas a view abaixo.

-- 1) Schema próprio (fica fora do public, que a API REST do Supabase expõe)
CREATE SCHEMA IF NOT EXISTS flowlab;
REVOKE ALL ON SCHEMA flowlab FROM PUBLIC, anon, authenticated;

-- 2) View de contrato: sem CPF, contato, JSON bruto ou senha
CREATE OR REPLACE VIEW flowlab.guias_admitidas
WITH (security_invoker = false) AS
SELECT r.cod_requisicao,
       COALESCE((r.dados_consolidados #>> '{admitido,em}')::timestamptz, r.salva_em) AS admitida_em,
       r.salva_em,                                   -- marca d'água da leitura incremental
       r.salvo_por                                   AS admitida_por_id,
       p.nome_completo                               AS admitida_por_nome,
       c.usuario                                     AS admitida_por_login_aplis,
       r.paciente_nome,
       COALESCE(NULLIF(r.dados_consolidados #>> '{admitido,form,idFontePagadora}', ''),
                NULLIF(r.dados_consolidados #>> '{enviado_aplis,idFontePagadora}', ''))::int AS id_fonte_pagadora,
       r.dados_consolidados #>> '{admitido,form,fontePagadora}'                          AS fonte_pagadora,
       r.convenio_id_aplis                           AS id_convenio,
       r.convenio_nome,
       NULLIF(r.dados_consolidados #>> '{enviado_aplis,idLocalOrigem}', '')::int         AS id_local_origem,
       r.dados_consolidados #>> '{enviado_aplis,numGuia}'                                AS num_guia
  FROM public.requisicao r
  LEFT JOIN public.perfil p           ON p.id = r.salvo_por
  LEFT JOIN public.credencial_aplis c ON c.usuario_id = r.salvo_por
 WHERE r.salva_em IS NOT NULL
   AND r.dados_consolidados ? 'admitido'             -- só o que foi gravado no apLIS
   AND r.enviada_faturamento IS TRUE;                 -- e confirmado como enviado ao Faturamento (09/12/2026)

REVOKE ALL ON flowlab.guias_admitidas FROM PUBLIC, anon, authenticated;

-- 3) Índice para a leitura incremental (WHERE salva_em > :marca)
CREATE INDEX IF NOT EXISTS requisicao_salva_em_idx
  ON public.requisicao (salva_em)
  WHERE salva_em IS NOT NULL;

-- 4) Usuário somente leitura
-- Na reexecução o role já existe e mantém a senha atual.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'flowlab_leitura') THEN
    CREATE ROLE flowlab_leitura WITH LOGIN PASSWORD '<senha-forte>';
  END IF;
END $$;
GRANT USAGE  ON SCHEMA flowlab                TO flowlab_leitura;
GRANT SELECT ON flowlab.guias_admitidas       TO flowlab_leitura;
ALTER ROLE flowlab_leitura SET default_transaction_read_only = on;
ALTER ROLE flowlab_leitura SET statement_timeout = '15s';
ALTER ROLE flowlab_leitura CONNECTION LIMIT 3;

-- Teste (logado como flowlab_leitura):
--   SELECT * FROM flowlab.guias_admitidas ORDER BY salva_em DESC LIMIT 5;  -- funciona
--   SELECT * FROM public.credencial_aplis;                                  -- deve dar "permission denied"
