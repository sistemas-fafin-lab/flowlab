import { describe, expect, it } from 'vitest';
import { setorDoUsuario } from '../../../src/modules/guias/utils/dominio.js';
import { ehAutorDaAdmissao, usuarioFlowDe, type UsuariosFlow } from './setores.js';

const paula = { login: '', nome: 'Paula Cristina Vale', cargo: 'Supervisora de Atendimento' };
const flow: UsuariosFlow = {
  porLogin: new Map([['maria.silva', { login: 'maria.silva', nome: 'Maria Silva', cargo: 'Admissão' }]]),
  porNome: new Map([['paula cristina vale', paula], ['ana souza', null]]),
};

describe('usuarioFlowDe', () => {
  it('usa o login vinculado e, sem ele, o nome (sem acento nem caixa)', () => {
    expect(usuarioFlowDe(flow, 'maria.silva', 'Outro Nome')?.cargo).toBe('Admissão');
    expect(usuarioFlowDe(flow, 'paula.cristina', 'PAULA  CRISTINA VALE')).toBe(paula);
    expect(usuarioFlowDe(flow, 'ana.souza', 'Ana Souza')).toBeNull();
  });

  it('nos dois setores do apLIS, o cargo achado pelo nome desempata', () => {
    expect(setorDoUsuario([2, 24], usuarioFlowDe(flow, 'paula.cristina', 'Paula Cristina Vale')?.cargo)).toBe('atendimento');
  });
});

describe('ehAutorDaAdmissao', () => {
  const autores = [{ nome: 'JULLYA EVELYN ALVES BRANCO', login: 'jullya.evelyn' }, { nome: 'Vanessa Ribeiro', login: null }];
  it('reconhece pelo login do apLIS ou pelo nome (sem acento nem caixa)', () => {
    expect(ehAutorDaAdmissao({ nome: 'Outra', login: 'JULLYA.EVELYN' }, autores)).toBe(true);
    expect(ehAutorDaAdmissao({ nome: 'Jullya Evelyn Alves Branco', login: null }, autores)).toBe(true);
    expect(ehAutorDaAdmissao({ nome: 'Vanessa  Ribeiro', login: 'vanessa' }, autores)).toBe(true);
    expect(ehAutorDaAdmissao({ nome: 'Camila Rocha', login: 'camila' }, autores)).toBe(false);
    expect(ehAutorDaAdmissao({ nome: null, login: null }, [{ nome: null, login: null }])).toBe(false);
  });
});
