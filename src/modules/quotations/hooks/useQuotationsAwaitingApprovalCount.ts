import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../hooks/useAuth';
import { buscarAlcadaDoUsuario } from '../../usuarios';
import { countQuotationsAwaitingMyApproval } from '../utils/countQuotationsAwaitingMyApproval';

interface UseQuotationsAwaitingApprovalCountResult {
  count: number;
  canApprove: boolean;
  loading: boolean;
}

/**
 * Conta quantas cotações "awaiting_approval" o usuário logado tem alçada
 * para aprovar — mesmo critério de valor de getPermissions().canApprove
 * (useQuotation.ts). `enabled` evita a consulta para quem não tem acesso ao
 * módulo de cotações.
 */
export const useQuotationsAwaitingApprovalCount = (
  enabled: boolean,
): UseQuotationsAwaitingApprovalCountResult => {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);

  const userId = user?.id;

  const run = useCallback(async () => {
    if (!enabled || !userId) {
      setCanApprove(false);
      setCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Mesma alçada de useMyApprovalLimit (limite efetivo de Usuários); sem linha, não aprova.
      const config = await buscarAlcadaDoUsuario(userId);

      if (!config.canApprove) {
        setCanApprove(false);
        setCount(0);
        return;
      }

      // Só colunas que existem em quotations: uma coluna inexistente no select
      // faz o PostgREST recusar a consulta inteira (42703).
      const { data: rows, error: rowsError } = await supabase
        .from('quotations')
        .select('final_total_amount, estimated_total')
        .eq('status', 'awaiting_approval');
      // Quem tem alçada continua vendo o card; a falha da contagem vira 0.
      if (rowsError) console.error('Error fetching quotations awaiting approval count:', rowsError);

      setCanApprove(true);
      setCount(countQuotationsAwaitingMyApproval(rows || [], config.maxAmount));
    } catch (error) {
      console.error('Error fetching quotations awaiting approval count:', error);
      setCanApprove(false);
      setCount(0);
    } finally {
      setLoading(false);
    }
  }, [enabled, userId]);

  useEffect(() => {
    run();
  }, [run]);

  return { count, canApprove, loading };
};
