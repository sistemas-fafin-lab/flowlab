import { describe, expect, it } from 'vitest';
import { resolverClinicas } from './clinicas.js';

describe('resolverClinicas', () => {
  it('usa o nome pelo id e, sem id conhecido, a clínica da requisição', () => {
    const guias = [
      { id: 'a', cod_requisicao: '0200063117008', clinica_id: 7 },
      { id: 'b', cod_requisicao: '0085090696005', clinica_id: null },
      { id: 'c', cod_requisicao: '0085090699006', clinica_id: 99 },
      { id: 'd', cod_requisicao: '0200063119002', clinica_id: null },
    ];
    const r = resolverClinicas(guias, new Map([[7, 'CLAFS']]), new Map([
      ['0085090696005', { id: 3, nome: 'Ecomed' }],
      ['0085090699006', { id: 99, nome: 'Clínica Sudoeste' }],
    ]));
    expect(Object.fromEntries(r)).toEqual({
      a: { id: 7, nome: 'CLAFS' },
      b: { id: 3, nome: 'Ecomed' },
      c: { id: 99, nome: 'Clínica Sudoeste' },
    });
  });
});
