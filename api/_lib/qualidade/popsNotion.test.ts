import { describe, expect, it } from 'vitest';
import { blocosParaTexto, lerPagina, montarPops, type PaginaNotion } from './popsNotion.js';

const pag = (id: string, paiId: string | null, titulo = id): PaginaNotion => ({ id, titulo, paiId, editadoEm: '2026-11-24T17:35:28.814Z', url: null });

describe('lerPagina', () => {
  it('lê título, pai sem hífens e ignora lixeira', () => {
    const bruta = {
      object: 'page', id: 'aa-bb', last_edited_time: '2026-11-24T00:00:00.000Z', url: 'https://x',
      parent: { type: 'page_id', page_id: 'cc-dd' },
      properties: { title: { type: 'title', title: [{ plain_text: 'Uso do ' }, { plain_text: 'exaustor' }] } },
    };
    expect(lerPagina(bruta)).toEqual({ id: 'aabb', titulo: 'Uso do exaustor', paiId: 'ccdd', editadoEm: '2026-11-24T00:00:00.000Z', url: 'https://x' });
    expect(lerPagina({ ...bruta, in_trash: true })).toBeNull();
  });
});

describe('montarPops', () => {
  it('pasta = filha da raiz; subpáginas herdam a pasta; fora da raiz é ignorado', () => {
    const paginas = [
      pag('raiz', 'laboratorio'), pag('histo', 'raiz', 'Histologia'), pag('p1', 'histo', 'Processador'),
      pag('p1a', 'p1', 'Anexo do processador'), pag('solta', 'outra'),
    ];
    const pops = montarPops(paginas, 'raiz');
    expect(pops.map((p) => [p.notion_page_id, p.pasta])).toEqual([['p1', 'Histologia'], ['p1a', 'Histologia']]);
  });
});

describe('blocosParaTexto', () => {
  it('converte títulos, listas, tarefas, tabelas e aninhados; pula subpáginas', () => {
    const rt = (t: string) => [{ plain_text: t }];
    const blocos = [
      { id: 'b1', type: 'heading_2', heading_2: { rich_text: rt('Objetivo') } },
      { id: 'b2', type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt('Conferir o bloco') }, has_children: true },
      { id: 'b3', type: 'to_do', to_do: { rich_text: rt('Etiquetar'), checked: true } },
      { id: 'b4', type: 'child_page', child_page: { title: 'Outro POP' } },
      { id: 'b5', type: 'table', table: {}, has_children: true },
    ];
    const filhos = new Map<string, unknown[]>([
      ['b2', [{ id: 'b21', type: 'paragraph', paragraph: { rich_text: rt('com a lâmina') } }]],
      ['b5', [{ id: 'r1', type: 'table_row', table_row: { cells: [rt('Risco'), rt('Crítico')] } }]],
    ]);
    expect(blocosParaTexto(blocos, filhos)).toBe('## Objetivo\n- Conferir o bloco\n  com a lâmina\n- [x] Etiquetar\n| Risco | Crítico |');
  });
});
