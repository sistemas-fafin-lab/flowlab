import { describe, expect, it } from 'vitest';
import { calcularAtribuicao, opcoesResponsavel } from './itAtribuicao';

describe('calcularAtribuicao', () => {
  it('separa quem entrou e quem saiu', () => {
    expect(calcularAtribuicao(['a', 'b'], ['b', 'c'], 'in_progress', 'x')).toEqual({
      adicionados: ['c'],
      removidos: ['a'],
    });
  });

  it('sem mudança nenhuma, nada entra nem sai', () => {
    expect(calcularAtribuicao(['a'], ['a'], 'pending', 'a')).toEqual({ adicionados: [], removidos: [] });
  });

  it('assumir um chamado pendente inicia o atendimento', () => {
    expect(calcularAtribuicao([], ['eu'], 'pending', 'eu').novoStatus).toBe('in_progress');
    expect(calcularAtribuicao(['outro'], ['outro', 'eu'], 'pending', 'eu').novoStatus).toBe('in_progress');
  });

  it('atribuir a outra pessoa não mexe no status', () => {
    expect(calcularAtribuicao([], ['outro'], 'pending', 'eu').novoStatus).toBeUndefined();
  });

  it('tirar a si mesmo não mexe no status', () => {
    expect(calcularAtribuicao(['eu'], [], 'in_progress', 'eu').novoStatus).toBeUndefined();
  });

  it('chamado já em andamento, resolvido ou cancelado mantém o status', () => {
    for (const status of ['in_progress', 'resolved', 'cancelled'] as const) {
      expect(calcularAtribuicao([], ['eu'], status, 'eu').novoStatus).toBeUndefined();
    }
  });
});

describe('opcoesResponsavel', () => {
  const equipe = [
    { id: 'c', name: 'Carla' },
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Bruno' },
  ];

  it('lista a equipe em ordem alfabética', () => {
    const r = opcoesResponsavel({ equipe, meuId: 'z', meuNome: 'Zé', nomes: {}, atribuidos: [] });
    expect(r.map((o) => o.value)).toEqual(['z', 'a', 'b', 'c']);
  });

  it('quem está logado vem primeiro e marcado "(você)", sem repetir', () => {
    const r = opcoesResponsavel({ equipe, meuId: 'b', meuNome: 'Bruno', nomes: {}, atribuidos: [] });
    expect(r.map((o) => o.label)).toEqual(['Bruno (você)', 'Ana', 'Carla']);
  });

  it('quem está logado entra mesmo fora da equipe de TI', () => {
    const r = opcoesResponsavel({ equipe, meuId: 'z', meuNome: 'Zé', nomes: {}, atribuidos: [] });
    expect(r[0]).toEqual({ value: 'z', label: 'Zé (você)' });
  });

  it('responsável de fora da equipe continua na lista, para poder tirar', () => {
    const r = opcoesResponsavel({ equipe, meuId: 'a', meuNome: 'Ana', nomes: { x: 'Xavier' }, atribuidos: ['x'] });
    expect(r.find((o) => o.value === 'x')?.label).toBe('Xavier');
  });

  it('responsável que não existe mais aparece como usuário removido', () => {
    const r = opcoesResponsavel({ equipe, meuId: 'a', meuNome: 'Ana', nomes: {}, atribuidos: ['sumiu'] });
    expect(r.find((o) => o.value === 'sumiu')?.label).toBe('Usuário removido');
  });
});
