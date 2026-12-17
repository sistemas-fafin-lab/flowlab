import { describe, expect, it } from 'vitest';
import { motivoParaBarrarBaixa } from './baixa';

describe('motivoParaBarrarBaixa', () => {
  it('libera a baixa de uma solicitação aprovada, sem assinatura e sem movimentações', () => {
    expect(motivoParaBarrarBaixa({ status: 'approved', temAssinatura: false, movimentacoes: 0 })).toBeNull();
  });

  it('barra a solicitação já concluída e a marca como processada', () => {
    expect(motivoParaBarrarBaixa({ status: 'completed', temAssinatura: false, movimentacoes: 0 })).toEqual({
      mensagem: 'Esta solicitação já foi concluída anteriormente.',
      marcarComoProcessada: true,
    });
  });

  it('barra a solicitação que já tem assinatura de quem retirou, sem marcá-la como processada', () => {
    expect(motivoParaBarrarBaixa({ status: 'approved', temAssinatura: true, movimentacoes: 0 })).toEqual({
      mensagem: 'Esta solicitação já possui registro de retirada.',
      marcarComoProcessada: false,
    });
  });

  it('barra a solicitação que já tem movimentações, dizendo quantas', () => {
    expect(motivoParaBarrarBaixa({ status: 'approved', temAssinatura: false, movimentacoes: 2 })).toEqual({
      mensagem: 'Esta solicitação já possui 2 movimentação(ões) registrada(s).',
      marcarComoProcessada: true,
    });
  });

  it('a conclusão tem precedência sobre a assinatura', () => {
    expect(motivoParaBarrarBaixa({ status: 'completed', temAssinatura: true, movimentacoes: 3 })?.mensagem).toBe(
      'Esta solicitação já foi concluída anteriormente.',
    );
  });
});
