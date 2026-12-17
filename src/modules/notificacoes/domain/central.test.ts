import { describe, expect, it } from 'vitest';
import {
  atualizarNotificacao,
  contarNaoLidas,
  inserirNotificacao,
  marcarNotificacaoComoLida,
  marcarTodasComoLidas,
  type UserNotification,
} from './central';

function notificacao(id: string, created_at: string, is_read = false): UserNotification {
  return { id, user_id: 'u1', title: `T ${id}`, content: 'c', module: 'SYSTEM', type: 'info', link: null, is_read, created_at };
}

const n1 = notificacao('n1', '2026-12-11T10:00:00.000Z');
const n2 = notificacao('n2', '2026-12-11T09:00:00.000Z', true);
const n3 = notificacao('n3', '2026-12-11T08:00:00.000Z');

describe('inserirNotificacao', () => {
  it('a mais recente entra no topo', () => {
    const nova = notificacao('n0', '2026-12-11T11:00:00.000Z');
    expect(inserirNotificacao([n1, n2], nova).map(n => n.id)).toEqual(['n0', 'n1', 'n2']);
  });

  it('fica na posição pelo instante, mesmo com a data em outro formato', () => {
    const meio = notificacao('nm', '2026-12-11T09:30:00+00:00');
    expect(inserirNotificacao([n1, n2, n3], meio).map(n => n.id)).toEqual(['n1', 'nm', 'n2', 'n3']);
  });

  it('a mais antiga vai para o fim', () => {
    const velha = notificacao('nv', '2026-12-10T00:00:00.000Z');
    expect(inserirNotificacao([n1], velha).map(n => n.id)).toEqual(['n1', 'nv']);
  });

  it('o mesmo id não duplica: troca pela nova', () => {
    const repetida = { ...n1, title: 'Novo título' };
    const lista = inserirNotificacao([n1, n2], repetida);
    expect(lista).toHaveLength(2);
    expect(lista[0].title).toBe('Novo título');
  });

  it('respeita o limite, ficando com as mais recentes', () => {
    const nova = notificacao('n0', '2026-12-11T11:00:00.000Z');
    expect(inserirNotificacao([n1, n2, n3], nova, 3).map(n => n.id)).toEqual(['n0', 'n1', 'n2']);
  });

  it('o limite padrão é 50', () => {
    const cheia = Array.from({ length: 50 }, (_, i) =>
      notificacao(`x${i}`, new Date(Date.UTC(2026, 11, 1, 0, 50 - i)).toISOString()),
    );
    const lista = inserirNotificacao(cheia, notificacao('nova', '2026-12-11T00:00:00.000Z'));
    expect(lista).toHaveLength(50);
    expect(lista[0].id).toBe('nova');
    expect(lista.some(n => n.id === 'x49')).toBe(false);
  });

  it('lista vazia', () => {
    expect(inserirNotificacao([], n1)).toEqual([n1]);
  });
});

describe('atualizarNotificacao', () => {
  it('troca a de mesmo id', () => {
    const lida = { ...n1, is_read: true };
    expect(atualizarNotificacao([n1, n2], lida)).toEqual([lida, n2]);
  });

  it('se não está na lista, devolve a mesma lista', () => {
    const lista = [n1, n2];
    expect(atualizarNotificacao(lista, n3)).toBe(lista);
  });
});

describe('marcarNotificacaoComoLida', () => {
  it('marca só a de id informado', () => {
    const lista = marcarNotificacaoComoLida([n1, n3], 'n1');
    expect(lista.map(n => n.is_read)).toEqual([true, false]);
  });

  it('já lida ou ausente devolve a mesma lista', () => {
    const lista = [n1, n2];
    expect(marcarNotificacaoComoLida(lista, 'n2')).toBe(lista);
    expect(marcarNotificacaoComoLida(lista, 'zz')).toBe(lista);
  });
});

describe('marcarTodasComoLidas', () => {
  it('marca todas', () => {
    expect(marcarTodasComoLidas([n1, n2, n3]).every(n => n.is_read)).toBe(true);
  });

  it('sem não lidas devolve a mesma lista', () => {
    const lista = [n2];
    expect(marcarTodasComoLidas(lista)).toBe(lista);
  });
});

describe('contarNaoLidas', () => {
  it('conta as não lidas', () => {
    expect(contarNaoLidas([n1, n2, n3])).toBe(2);
    expect(contarNaoLidas([])).toBe(0);
  });
});
