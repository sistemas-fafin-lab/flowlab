import { describe, expect, it } from 'vitest';
import { generateTempPassword, TEMP_PASSWORD_LENGTH } from './tempPassword.js';

describe('generateTempPassword', () => {
  const amostras = Array.from({ length: 500 }, () => generateTempPassword());

  it(`tem ${TEMP_PASSWORD_LENGTH} caracteres`, () => {
    for (const s of amostras) expect(s).toHaveLength(TEMP_PASSWORD_LENGTH);
  });

  it('sempre tem maiúscula, minúscula, dígito e símbolo', () => {
    for (const s of amostras) {
      expect(s).toMatch(/[A-Z]/);
      expect(s).toMatch(/[a-z]/);
      expect(s).toMatch(/[0-9]/);
      expect(s).toMatch(/[!@#$%&*]/);
    }
  });

  it('não usa caracteres ambíguos (I, O, l, o, 0, 1)', () => {
    for (const s of amostras) expect(s).not.toMatch(/[IOlo01]/);
  });

  it('só usa o alfabeto permitido', () => {
    for (const s of amostras) expect(s).toMatch(/^[A-HJ-NP-Za-km-np-z2-9!@#$%&*]+$/);
  });

  it('não repete: 500 senhas, todas diferentes', () => {
    expect(new Set(amostras).size).toBe(amostras.length);
  });

  it('o símbolo garantido não fica sempre na mesma posição (embaralha)', () => {
    const posicoes = new Set(amostras.map((s) => s.search(/[!@#$%&*]/)));
    expect(posicoes.size).toBeGreaterThan(3);
  });
});
