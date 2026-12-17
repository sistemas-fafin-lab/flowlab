import { describe, expect, it } from 'vitest';
import {
  filtrarExamesDeCultura,
  filtrarExamesPorTermo,
  normalizarBusca,
  type ExameAtivo,
} from './exames';

const exame = (override: Partial<ExameAtivo> = {}): ExameAtivo => ({
  id: 'ex-1',
  nome: 'HEMOGRAMA COMPLETO',
  mnemonico: 'HMG',
  material: 'S',
  is_cultura: false,
  ...override,
});

describe('normalizarBusca', () => {
  it('remove acentos, baixa a caixa e apara espaços', () => {
    expect(normalizarBusca('  Ácido Úrico · Ç  ')).toBe('acido urico · c');
  });
});

describe('filtrarExamesDeCultura', () => {
  it('retorna apenas os exames marcados como cultura', () => {
    const lista = [
      exame({ id: '1', nome: 'Hemograma', is_cultura: false }),
      exame({ id: '2', nome: 'Urocultura', is_cultura: true }),
      exame({ id: '3', nome: 'Hemocultura', is_cultura: true }),
    ];
    expect(filtrarExamesDeCultura(lista).map((e) => e.id)).toEqual(['2', '3']);
  });
});

describe('filtrarExamesPorTermo', () => {
  const catalogo: ExameAtivo[] = [
    exame({ id: '1', nome: 'ÁCIDO ÚRICO', mnemonico: 'AUR', is_cultura: false }),
    exame({ id: '2', nome: 'UROCULTURA', mnemonico: 'UROC', is_cultura: true }),
    exame({ id: '3', nome: 'GLICOSE JEJUM', mnemonico: null, is_cultura: false }),
  ];

  it('devolve lista vazia quando a busca está em branco', () => {
    expect(filtrarExamesPorTermo(catalogo, '   ')).toEqual([]);
  });

  it('filtra por nome ignorando acento e caixa', () => {
    expect(filtrarExamesPorTermo(catalogo, 'acido').map((e) => e.id)).toEqual(['1']);
  });

  it('filtra por mnemônico e tolera mnemônico nulo', () => {
    expect(filtrarExamesPorTermo(catalogo, 'uroc').map((e) => e.id)).toEqual(['2']);
    expect(filtrarExamesPorTermo(catalogo, 'glicose').map((e) => e.id)).toEqual(['3']);
  });

  it('exclui IDs já selecionados e respeita o limite', () => {
    const muitos = Array.from({ length: 25 }, (_, i) =>
      exame({ id: `id-${i}`, nome: `EXAME ${i}`, mnemonico: null }),
    );
    const res = filtrarExamesPorTermo(muitos, 'exame', {
      excluirIds: new Set(['id-0', 'id-1']),
      limite: 5,
    });
    expect(res.map((e) => e.id)).toEqual(['id-2', 'id-3', 'id-4', 'id-5', 'id-6']);
  });
});
