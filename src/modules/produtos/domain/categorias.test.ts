import { describe, expect, it } from 'vitest';
import { categoriasDistintas } from './categorias';

describe('categoriasDistintas', () => {
  it('lista cada categoria uma vez, na ordem em que aparece', () => {
    expect(categoriasDistintas(['general', 'technical', 'general', 'technical'])).toEqual(['general', 'technical']);
  });

  it('ignora produto sem categoria', () => {
    expect(categoriasDistintas(['general', null, '', undefined, 'technical'])).toEqual(['general', 'technical']);
  });

  it('sem produtos, sem categorias', () => {
    expect(categoriasDistintas([])).toEqual([]);
  });
});
