// Previsão de entrega das solicitações pelo react-query (ADR 0002): lê as cotações
// aprovadas ou convertidas em compra, com aprovações, propostas e prazos, e calcula
// solicitação → data (YYYY-MM-DD) pela função pura computeRequestDeliveryForecast.

import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
 *
 * `listaDeSolicitacoes`: quando muda (aprovar, rejeitar, finalizar, Realtime), a previsão é
 * buscada de novo, como a tela fazia antes. Ponte até a lista e as cotações passarem para o
 * react-query (issues 15, 22 e 23), quando as mutações invalidam esta chave.
 */
export function usePrevisaoDeEntrega(listaDeSolicitacoes?: unknown) {
  const queryClient = useQueryClient();
  const primeiraVez = useRef(true);
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false;
      return;
    }
    void queryClient.invalidateQueries({ queryKey: chavesPrevisaoDeEntrega.todas });
  }, [listaDeSolicitacoes, queryClient]);

  return useQuery({ queryKey: chavesPrevisaoDeEntrega.todas, queryFn: lerPrevisaoDeEntrega });
}
