// Trava contra baixa duplicada, conferida antes de abrir o modal de baixa no estoque.
// A situação vem sempre do banco, na hora (lerSituacaoParaBaixa), nunca do cache.

export interface SituacaoParaBaixa {
  status: string;
  temAssinatura: boolean;
  /** Movimentações de estoque já registradas para a solicitação. */
  movimentacoes: number;
}

export interface BaixaBarrada {
  mensagem: string;
  /** A tela passa a tratar a solicitação como já processada nesta sessão. */
  marcarComoProcessada: boolean;
}

/** Por que a baixa não pode ser feita, ou `null` se pode. */
export function motivoParaBarrarBaixa({ status, temAssinatura, movimentacoes }: SituacaoParaBaixa): BaixaBarrada | null {
  if (status === 'completed') {
    return { mensagem: 'Esta solicitação já foi concluída anteriormente.', marcarComoProcessada: true };
  }
  if (temAssinatura) {
    return { mensagem: 'Esta solicitação já possui registro de retirada.', marcarComoProcessada: false };
  }
  if (movimentacoes > 0) {
    return {
      mensagem: `Esta solicitação já possui ${movimentacoes} movimentação(ões) registrada(s).`,
      marcarComoProcessada: true,
    };
  }
  return null;
}
