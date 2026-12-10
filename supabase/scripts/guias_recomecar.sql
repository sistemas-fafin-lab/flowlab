-- Recomeça a fila de guias do zero (pedido de 10/12/2026): apaga todas as guias, o histórico e o
-- registro das tarefas do apLIS. Rodar uma vez, no SQL Editor, depois do deploy que tirou o
-- backup do apLIS como entrada (só o sistema de Admissão e o envio bipado criam guias).
--
-- Depois disto a próxima leitura do sistema de Admissão traz de volta o que ele confirmou como
-- enviado ao Faturamento nos últimos 3 dias, já no setor Admissão.
-- As tarefas já abertas no apLIS não são tocadas: ficam lá.

BEGIN;

-- O histórico é imutável por trigger; desliga só durante a limpeza.
ALTER TABLE public.guia_eventos DISABLE TRIGGER guia_eventos_imutavel;

DELETE FROM public.guia_tarefas_aplis;
DELETE FROM public.guia_eventos;
DELETE FROM public.guias;

ALTER TABLE public.guia_eventos ENABLE TRIGGER guia_eventos_imutavel;

-- Conferência: tudo zerado.
SELECT (SELECT count(*) FROM public.guias) AS guias,
       (SELECT count(*) FROM public.guia_eventos) AS eventos,
       (SELECT count(*) FROM public.guia_tarefas_aplis) AS tarefas;

COMMIT;
