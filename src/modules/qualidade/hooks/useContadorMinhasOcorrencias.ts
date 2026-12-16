// Contador do item "Minhas ocorrências" no menu (Layout). Fica fora do index
// do módulo para o Layout não carregar a Qualidade inteira: só chama a RPC.
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';

/** Disparado pelas telas de registro depois de uma ação, para o contador reler. */
export const EVENTO_OCORRENCIAS_ALTERADAS = 'flowlab:ocorrencias-alteradas';

export function useContadorMinhasOcorrencias(ativo: boolean, recarregarEm: string): number {
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!ativo) {
      setTotal(0);
      return;
    }
    let cancelado = false;
    const buscar = () => {
      supabase.rpc('qa_oc_minhas_pendencias').then(({ data, error }) => {
        // O contador é um aviso: se falhar, o menu só fica sem ele.
        if (error) console.warn('[minhas-ocorrencias] contador:', error.message);
        else if (!cancelado) setTotal((data as number | null) ?? 0);
      });
    };
    buscar();
    window.addEventListener(EVENTO_OCORRENCIAS_ALTERADAS, buscar);
    return () => {
      cancelado = true;
      window.removeEventListener(EVENTO_OCORRENCIAS_ALTERADAS, buscar);
    };
  }, [ativo, recarregarEm]);

  return total;
}
