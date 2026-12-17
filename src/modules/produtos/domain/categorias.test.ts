import { describe, expect, it } from 'vitest';
import { categoriasDistintas, categoriasParaCadastro } from './categorias';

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

describe('categoriasParaCadastro', () => {
  it('sempre começa por general mesmo com catálogo vazio', () => {
    expect(categoriasParaCadastro([])).toEqual(['general']);
  });

  it('mantém general em primeiro e ordena as demais do catálogo', () => {
    expect(categoriasParaCadastro(['technical', 'general', 'epi', 'limpeza'])).toEqual([
      'general',
      'epi',
      'limpeza',
      'technical',
    ]);
  });

  it('acrescenta categorias novas criadas na tela sem duplicar', () => {
    expect(categoriasParaCadastro(['technical'], ['limpeza', 'technical', 'general', 'epi'])).toEqual([
      'general',
      'technical',
      'limpeza',
      'epi',
    ]);
  });
});
