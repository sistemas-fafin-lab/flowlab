// Previsão de entrega das solicitações pelo react-query (ADR 0002): lê as cotações
// aprovadas ou convertidas em compra, com aprovações, propostas e prazos, e calcula
// solicitação → data (YYYY-MM-DD) pela função pura computeRequestDeliveryForecast.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import {
  computeRequestDeliveryForecast,
  DELIVERY_FORECAST_QUOTATION_STATUSES,
  type DeliveryForecastQuotationRow,
} from '../../quotations/utils/requestDeliveryForecast';

export const chavesPrevisaoDeEntrega = {
  todas: ['solicitacoes', 'previsao-de-entrega'] as const,
};

async function lerPrevisaoDeEntrega(): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from('quotations')
    .select(`
      request_id, status, selected_proposal_id, converted_to_purchase_at,
      quotation_approvals ( status, approved_at ),
      quotation_proposals ( id, is_winner, average_delivery_days, quotation_proposal_items ( delivery_days ) )
    `)
    .not('request_id', 'is', null)
    .in('status', [...DELIVERY_FORECAST_QUOTATION_STATUSES]);
  if (error) throw error;
  return computeRequestDeliveryForecast((data ?? []) as DeliveryForecastQuotationRow[]);
}

/**
 * Previsão de entrega por solicitação (id → YYYY-MM-DD); só tem as que já têm cotação aprovada.
 * As gravações de solicitações e cotações do useInventory invalidam esta chave (issue 15).
 */
export function usePrevisaoDeEntrega() {
  return useQuery({ queryKey: chavesPrevisaoDeEntrega.todas, queryFn: lerPrevisaoDeEntrega });
}
