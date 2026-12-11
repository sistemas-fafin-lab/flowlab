import { describe, expect, it } from 'vitest';
import { formularioAlterado } from './formularioAlterado';

const cargo = { name: 'Analista', description: '', permissions: ['a', 'b'], boardId: '' };

describe('formularioAlterado', () => {
  it('é falso quando nada mudou', () => {
    expect(formularioAlterado(cargo, { ...cargo, permissions: ['a', 'b'] })).toBe(false);
  });

  it('é verdadeiro quando um campo de texto mudou', () => {
    expect(formularioAlterado(cargo, { ...cargo, name: 'Analista Sênior' })).toBe(true);
  });

  it('ignora a ordem das listas (desmarcar e remarcar uma permissão não conta)', () => {
    expect(formularioAlterado(cargo, { ...cargo, permissions: ['b', 'a'] })).toBe(false);
  });

  it('é verdadeiro quando a lista ganhou ou perdeu item', () => {
    expect(formularioAlterado(cargo, { ...cargo, permissions: ['a'] })).toBe(true);
    expect(formularioAlterado(cargo, { ...cargo, permissions: ['a', 'b', 'c'] })).toBe(true);
  });

  it('trata número e o mesmo número digitado no input como iguais', () => {
    expect(formularioAlterado({ valor: 500 as string | number }, { valor: '500' })).toBe(false);
    expect(formularioAlterado({ valor: 500 as string | number }, { valor: '600' })).toBe(true);
  });

  it('é verdadeiro quando um booleano mudou', () => {
    expect(formularioAlterado({ pode: false }, { pode: true })).toBe(true);
  });
});
