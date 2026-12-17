import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
vi.mock('./qualidadeApi', () => ({ chamarQualidadeApi: vi.fn() }));

const { degrauDaMedida, hashDoArquivo, motivoDaFalha, statusVisivel, validarArquivos, MIME_DOCX } = await import('./importacaoOcorrencias');

const escada = [
  { id: 'd1', nome: 'Orientação verbal' },
  { id: 'd2', nome: 'Advertência escrita' },
  { id: 'd3', nome: 'Suspensão' },
];

describe('importação de ocorrências antigas', () => {
  it('o hash depende só do conteúdo, não do nome', async () => {
    const a = await hashDoArquivo(new File(['abc'], 'a.pdf'));
    expect(a).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await hashDoArquivo(new File(['abc'], 'outro nome.pdf'))).toBe(a);
  });

  it('traduz a queda de rede do fetch', () => {
    expect(motivoDaFalha(new TypeError('Failed to fetch'))).toMatch(/sem resposta do servidor/);
    expect(motivoDaFalha({ message: 'Bucket not found' })).toBe('Bucket not found');
  });

  it('casa a medida da época com o degrau', () => {
    expect(degrauDaMedida('Advertência', escada)?.id).toBe('d2');
    expect(degrauDaMedida('SUSPENSAO', escada)?.id).toBe('d3');
    expect(degrauDaMedida('Demissão', escada)).toBeNull();
    expect(degrauDaMedida(null, escada)).toBeNull();
  });

  it('recusa formato e tamanho', () => {
    const arq = (name: string, type: string, size = 100) => ({ name, type, size }) as File;
    const { aceitos, recusados } = validarArquivos([
      arq('a.pdf', 'application/pdf'), arq('b.docx', MIME_DOCX), arq('c.xlsx', 'application/vnd.ms-excel'), arq('d.pdf', 'application/pdf', 11 * 1024 * 1024),
    ]);
    expect(aceitos.map((a) => a.name)).toEqual(['a.pdf', 'b.docx']);
    expect(recusados).toHaveLength(2);
  });

  it('lote concluído quando nada espera revisão', () => {
    const lote = (status: string[]) => ({ status: 'pronto', itens: status.map((s) => ({ status: s })) }) as never;
    expect(statusVisivel(lote(['confirmado', 'descartado']))).toBe('concluido');
    expect(statusVisivel(lote(['confirmado', 'lido']))).toBe('pronto');
  });
});
