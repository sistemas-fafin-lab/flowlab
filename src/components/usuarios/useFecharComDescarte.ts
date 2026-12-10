import { useCallback, useState } from 'react';

/**
 * Fechar um drawer de formulário: direto se nada mudou; com alteração, mostra a faixa
 * de descarte (fechar de novo — ESC, fundo, X — enquanto ela aparece não descarta).
 * Durante o salvamento não fecha: o save já em voo gravaria mesmo com o "Descartar", e o
 * `aoFechar` dele, ao terminar, fecharia o próximo drawer que tivesse sido aberto.
 */
export function useFecharComDescarte(alterado: boolean, salvando: boolean, aoFechar: () => void) {
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false);
  const tentarFechar = useCallback(() => {
    if (salvando) return;
    if (alterado) setConfirmandoDescarte(true);
    else aoFechar();
  }, [alterado, salvando, aoFechar]);
  return {
    confirmandoDescarte,
    tentarFechar,
    continuarEditando: () => setConfirmandoDescarte(false),
    descartar: aoFechar,
  };
}
