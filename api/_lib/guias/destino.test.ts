import { describe, expect, it } from 'vitest';
import { destinoPadrao, escolhaDestinoValida } from '../../../src/modules/guias/utils/dominio.js';
import { destinoDaEscolha, destinoGravado, ErroConferencia } from './conferencia.js';

const guia = { admitida_por_login: 'maria.silva', admitida_por_nome: 'Maria Silva' };

describe('destino da tarefa', () => {
  it('escolha do corpo: aceita setores, quem admitiu e pessoa; recusa o resto', () => {
    expect(escolhaDestinoValida({ tipo: 'atendimento' })).toEqual({ tipo: 'atendimento' });
    expect(escolhaDestinoValida({ tipo: 'usuario', idUsuario: '251', nome: ' Vinícius ' })).toEqual({ tipo: 'usuario', idUsuario: 251, nome: 'Vinícius' });
    expect(escolhaDestinoValida({ tipo: 'usuario', idUsuario: 0, nome: 'x' })).toBeNull();
    expect(escolhaDestinoValida({ tipo: 'setor', codSetor: 9 })).toBeNull();
    expect(escolhaDestinoValida('protocolo')).toBeNull();
  });

  it('padrão: quem admitiu; sem login, o setor Admissão', () => {
    expect(destinoPadrao(guia)).toEqual({ tipo: 'admitiu' });
    expect(destinoPadrao({ admitida_por_login: '  ' })).toEqual({ tipo: 'admissao' });
  });

  it('Protocolo foi descontinuado como escolha', () => {
    expect(escolhaDestinoValida({ tipo: 'protocolo' })).toBeNull();
  });

  it('setores: Admissão 2, Atendimento 24', () => {
    expect(destinoDaEscolha({ tipo: 'admissao' }, guia)).toMatchObject({ codSetor: 2 });
    expect(destinoDaEscolha({ tipo: 'atendimento' }, guia)).toMatchObject({ codSetor: 24 });
  });

  it('quem admitiu usa o login da guia; sem login é recusado', () => {
    expect(destinoDaEscolha({ tipo: 'admitiu' }, guia)).toEqual({ loginAplis: 'maria.silva', nome: 'Maria Silva' });
    expect(() => destinoDaEscolha({ tipo: 'admitiu' }, { admitida_por_login: null, admitida_por_nome: null })).toThrow(ErroConferencia);
  });

  it('destino gravado no rastro; ausente, inválido ou setor 37 = null (usa o padrão)', () => {
    expect(destinoGravado({ idDestinatario: 251, nome: 'V' })).toEqual({ idDestinatario: 251, nome: 'V' });
    expect(destinoGravado({ loginAplis: 'x' })).toMatchObject({ loginAplis: 'x' });
    expect(destinoGravado({ codSetor: 24 })).toMatchObject({ codSetor: 24 });
    expect(destinoGravado(null)).toBeNull();
    expect(destinoGravado({ codSetor: 37 })).toBeNull();
    expect(destinoGravado({ codSetor: 'a' })).toBeNull();
  });
});
