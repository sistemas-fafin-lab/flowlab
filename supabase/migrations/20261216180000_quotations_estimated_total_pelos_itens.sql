-- ═══════════════════════════════════════════════════════════════════════════════
-- Cotações — valor estimado gravado pelos itens (issue 40)
-- Migration: 20261216180000_quotations_estimated_total_pelos_itens.sql
--
-- Problema (.scratch/refactor/issues/40):
--   • createQuotation gravava o estimado em final_total_amount (contorno de antes de
--     20260428120002 criar estimated_total) e nunca gravava estimated_total.
--   • Escolher a vencedora sobrescreve final_total_amount, e voltar para análise o
--     apaga: a cotação ficava sem nenhum valor (R$ 0,00 na tela e nível de alçada 1).
--   • Adicionar ou remover item só mudava o estado da tela.
--   • "Iniciar Cotação" da SC (useInventory) não grava nenhum dos dois.
--
-- O que muda:
--   1. Um gatilho em quotation_items recalcula quotations.estimated_total a cada item
--      inserido, alterado ou apagado: SUM(quantity × estimated_unit_price), que ignora
--      itens sem preço estimado e dá NULL quando nenhum tem. Cobre todos os caminhos que
--      gravam itens (createQuotation, addItem/removeItem, Iniciar Cotação, itens legados
--      das propostas) sem depender da tela. A mesma regra está em
--      src/modules/quotations/utils/estimatedTotal.ts, para o estado local da tela.
--      É SECURITY DEFINER porque quem grava itens nem sempre poderá atualizar quotations
--      (issue 41).
--   2. final_total_amount fica só para o total da proposta vencedora.
--   3. Acerto dos dados:
--      a) estimated_total recalculado pelos itens nas cotações em que algum item tem
--         preço estimado (produção, 16/12: 25 das 43);
--      b) cotações sem vencedora com final_total_amount (o estimado do contorno) passam
--         esse valor para estimated_total, se ele ainda estiver vazio, e ficam sem
--         final_total_amount (produção, 16/12: nenhuma; teste: COT-202612-H2UH).
--      As que não têm estimativa nos itens nem valor do contorno ficam com
--      estimated_total NULL (produção: 18, criadas por "Iniciar Cotação").
--
-- O nível de alçada não muda de regra: as RPCs de decisão e getQuotationAmountFromRow
-- usam COALESCE(final_total_amount, estimated_total, 0).
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Gatilho ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.quotation_items_recalcular_estimated_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cotacoes uuid[];
BEGIN
  v_cotacoes := CASE TG_OP
    WHEN 'INSERT' THEN ARRAY[NEW.quotation_id]
    WHEN 'DELETE' THEN ARRAY[OLD.quotation_id]
    ELSE ARRAY[OLD.quotation_id, NEW.quotation_id]
  END;

  UPDATE public.quotations q
     SET estimated_total = t.total
    FROM (
      SELECT c.id,
             (SELECT SUM(i.quantity * i.estimated_unit_price)
                FROM public.quotation_items i
               WHERE i.quotation_id = c.id) AS total
        FROM unnest(v_cotacoes) AS c(id)
       WHERE c.id IS NOT NULL
    ) t
   WHERE q.id = t.id
     AND q.estimated_total IS DISTINCT FROM ROUND(t.total, 2);

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.quotation_items_recalcular_estimated_total() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_quotation_items_recalcular_estimated_total ON public.quotation_items;
CREATE TRIGGER trigger_quotation_items_recalcular_estimated_total
  AFTER INSERT OR DELETE OR UPDATE OF quotation_id, quantity, estimated_unit_price
  ON public.quotation_items
  FOR EACH ROW
  EXECUTE FUNCTION public.quotation_items_recalcular_estimated_total();

-- ─── 2. Acerto dos dados ──────────────────────────────────────────────────────
-- a) Pelos itens, onde algum item tem preço estimado.
UPDATE public.quotations q
   SET estimated_total = t.total
  FROM (
    SELECT quotation_id, SUM(quantity * estimated_unit_price) AS total
      FROM public.quotation_items
     GROUP BY quotation_id
    HAVING SUM(quantity * estimated_unit_price) IS NOT NULL
  ) t
 WHERE q.id = t.quotation_id
   AND q.estimated_total IS DISTINCT FROM ROUND(t.total, 2);

-- b) Sem vencedora, final_total_amount é o estimado gravado pelo contorno.
--    "Sem vencedora" exige as três coisas: nenhuma proposta selecionada, nenhuma
--    marcada is_winner (fluxo antigo) e status de antes da aprovação. Na dúvida, a
--    linha fica como está: apagar o total de uma vencedora não tem volta.
UPDATE public.quotations q
   SET estimated_total = COALESCE(q.estimated_total, q.final_total_amount),
       final_total_amount = NULL
 WHERE q.selected_proposal_id IS NULL
   AND q.final_total_amount IS NOT NULL
   AND q.status IN ('draft', 'open', 'pending', 'sent_to_suppliers', 'waiting_responses',
                    'in_progress', 'under_review', 'cancelled')
   AND NOT EXISTS (
     SELECT 1 FROM public.quotation_proposals p
      WHERE p.quotation_id = q.id AND p.is_winner IS TRUE
   );

COMMIT;
