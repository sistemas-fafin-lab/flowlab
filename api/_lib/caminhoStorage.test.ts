import { describe, expect, it } from 'vitest';
import { caminhoDoStorageValido } from './caminhoStorage.js';

describe('caminhoDoStorageValido', () => {
  it('aceita o formato gerado pelo navegador', () => {
    expect(caminhoDoStorageValido('user-1/0f8fad5b-d9cb-469f-a165-70867728950e/1-pedido_med.pdf', 3, 'user-1')).toBe(true);
    expect(caminhoDoStorageValido('0f8fad5b-d9cb-469f-a165-70867728950e/foto.jpg', 2)).toBe(true);
  });

  it.each([
    ['%2e%2e', 'user-1/%2e%2e/%2e%2e/colaborador-holerites/x.pdf'],
    ['.. literal', 'user-1/../x.pdf'],
    ['segmento só de pontos', 'user-1/abc/..'],
    ['barra invertida', 'user-1/abc/..\\x.pdf'],
    ['barra no começo', '/user-1/abc/x.pdf'],
    ['segmento vazio', 'user-1//x.pdf'],
    ['pasta a mais', 'user-1/abc/def/x.pdf'],
    ['espaço', 'user-1/abc/x y.pdf'],
  ])('recusa %s', (_caso, caminho) => {
    expect(caminhoDoStorageValido(caminho, 3, 'user-1')).toBe(false);
  });

  it('recusa a pasta de outro usuário e o que não é texto', () => {
    expect(caminhoDoStorageValido('user-2/abc/x.pdf', 3, 'user-1')).toBe(false);
    expect(caminhoDoStorageValido(42, 3, 'user-1')).toBe(false);
  });
});
