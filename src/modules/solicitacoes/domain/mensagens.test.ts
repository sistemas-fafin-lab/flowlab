import { describe, expect, it } from 'vitest';
import { juntarMensagem, lidaPorOutros, naoLida, naoLidasPorSolicitacao, type MensagemDaSolicitacao } from './mensagens';

const mensagem = (id: string, created_at: string, extra: Partial<MensagemDaSolicitacao> = {}): MensagemDaSolicitacao => ({
  id,
  request_id: 'sol-1',
  author_id: 'ana',
  author_name: 'Ana',
  content: `texto ${id}`,
  created_at,
  read_by: ['ana'],
  ...extra,
});

describe('juntarMensagem', () => {
  it('acrescenta a mensagem nova no fim da conversa', () => {
    const antes = [mensagem('m1', '2026-12-09T10:00:00Z')];
    const depois = juntarMensagem(antes, mensagem('m2', '2026-12-09T10:05:00Z'));
    expect(depois.map(m => m.id)).toEqual(['m1', 'm2']);
  });

  it('troca no lugar a mensagem que já está na conversa, sem duplicar', () => {
    const antes = [mensagem('m1', '2026-12-09T10:00:00Z'), mensagem('m2', '2026-12-09T10:05:00Z')];
    const lida = mensagem('m1', '2026-12-09T10:00:00Z', { read_by: ['ana', 'bia'] });
    const depois = juntarMensagem(antes, lida);
    expect(depois.map(m => m.id)).toEqual(['m1', 'm2']);
    expect(depois[0].read_by).toEqual(['ana', 'bia']);
  });

  it('põe na ordem de envio a mensagem que chega atrasada', () => {
    const antes = [mensagem('m1', '2026-12-09T10:00:00Z'), mensagem('m3', '2026-12-09T10:10:00Z')];
    const depois = juntarMensagem(antes, mensagem('m2', '2026-12-09T10:05:00Z'));
    expect(depois.map(m => m.id)).toEqual(['m1', 'm2', 'm3']);
  });

  it('compara o instante, não o texto da data', () => {
    // 10:10 UTC escrito com fuso de Brasília vem antes de 10:05 UTC no texto.
    const antes = [mensagem('m1', '2026-12-09T10:00:00Z'), mensagem('m3', '2026-12-09T07:10:00-03:00')];
    const depois = juntarMensagem(antes, mensagem('m2', '2026-12-09T10:05:00+00:00'));
    expect(depois.map(m => m.id)).toEqual(['m1', 'm2', 'm3']);
  });
});

describe('lidaPorOutros', () => {
  it('é lida quando alguém além do autor leu', () => {
    expect(lidaPorOutros(mensagem('m1', '2026-12-09T10:00:00Z', { read_by: ['ana', 'bia'] }))).toBe(true);
  });

  it('não é lida quando só o autor está na lista, ou a lista está vazia', () => {
    expect(lidaPorOutros(mensagem('m1', '2026-12-09T10:00:00Z', { read_by: ['ana'] }))).toBe(false);
    expect(lidaPorOutros(mensagem('m1', '2026-12-09T10:00:00Z', { read_by: null }))).toBe(false);
  });
});

describe('naoLidasPorSolicitacao', () => {
  it('conta por Solicitação as mensagens dos outros que o usuário não leu', () => {
    const mensagens = [
      mensagem('m1', '2026-12-09T10:00:00Z', { request_id: 'sol-1', author_id: 'ana', read_by: ['ana'] }),
      mensagem('m2', '2026-12-09T10:01:00Z', { request_id: 'sol-1', author_id: 'ana', read_by: null }),
      mensagem('m3', '2026-12-09T10:02:00Z', { request_id: 'sol-1', author_id: 'ana', read_by: ['ana', 'bia'] }),
      mensagem('m4', '2026-12-09T10:03:00Z', { request_id: 'sol-2', author_id: 'caio', read_by: ['caio'] }),
    ];
    const naoLidas = naoLidasPorSolicitacao(mensagens, 'bia');
    expect(naoLidas.get('sol-1')).toBe(2);
    expect(naoLidas.get('sol-2')).toBe(1);
    expect(naoLidas.get('sol-3')).toBeUndefined();
  });

  it('não conta as mensagens do próprio usuário nem as sem autor', () => {
    const mensagens = [
      mensagem('m1', '2026-12-09T10:00:00Z', { author_id: 'bia', read_by: ['bia'] }),
      mensagem('m2', '2026-12-09T10:01:00Z', { author_id: null, read_by: [] }),
    ];
    expect(naoLidasPorSolicitacao(mensagens, 'bia').size).toBe(0);
  });
});

describe('naoLida', () => {
  it('é não lida a mensagem de outra pessoa que o usuário ainda não leu', () => {
    expect(naoLida(mensagem('m1', '2026-12-09T10:00:00Z', { author_id: 'ana', read_by: ['ana'] }), 'bia')).toBe(true);
  });

  it('deixa de ser não lida quando o usuário lê, e nunca é para o próprio autor', () => {
    expect(naoLida(mensagem('m1', '2026-12-09T10:00:00Z', { author_id: 'ana', read_by: ['ana', 'bia'] }), 'bia')).toBe(false);
    expect(naoLida(mensagem('m1', '2026-12-09T10:00:00Z', { author_id: 'bia', read_by: [] }), 'bia')).toBe(false);
  });
});
