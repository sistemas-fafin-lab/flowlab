import { describe, expect, it } from 'vitest';
import { normalizarComentarioChamado, textoAvisoComentario } from './comentarios';

describe('normalizarComentarioChamado', () => {
  it('converte uma linha completa de comentário de resolução com autor e anexos válidos', () => {
    const resultado = normalizarComentarioChamado({
      id: 'com-1',
      user_id: 'usr-1',
      content: 'Driver reinstalado e testado.',
      created_at: '2026-12-10T14:30:00Z',
      kind: 'resolution',
      attachments: [
        { url: 'https://cdn.example/print.png', name: 'print.png', size: 2048, type: 'image/png' },
      ],
      author: { name: 'Ana Paula' },
    });

    expect(resultado).toEqual({
      id: 'com-1',
      user_id: 'usr-1',
      content: 'Driver reinstalado e testado.',
      created_at: '2026-12-10T14:30:00Z',
      kind: 'resolution',
      attachments: [
        { url: 'https://cdn.example/print.png', name: 'print.png', size: 2048, type: 'image/png' },
      ],
      author_name: 'Ana Paula',
    });
  });

  it('normaliza tipo desconhecido ou ausente para comment, conteúdo vazio para string vazia e ignora anexos malformados', () => {
    const resultado = normalizarComentarioChamado({
      id: 'com-2',
      user_id: 'usr-2',
      content: null,
      created_at: '2026-12-10T15:00:00Z',
      kind: 'outro',
      attachments: [
        null,
        { url: 'https://cdn.example/ok.pdf', name: 'ok.pdf' },
        { name: 'sem-url.txt' },
      ],
      author: null,
    });

    expect(resultado).toEqual({
      id: 'com-2',
      user_id: 'usr-2',
      content: '',
      created_at: '2026-12-10T15:00:00Z',
      kind: 'comment',
      attachments: [{ url: 'https://cdn.example/ok.pdf', name: 'ok.pdf', size: 0 }],
      author_name: undefined,
    });
  });
});

describe('textoAvisoComentario', () => {
  it('usa o próprio texto quando o comentário tem conteúdo', () => {
    expect(textoAvisoComentario('  Já reiniciei o serviço.  ', 0)).toBe('Já reiniciei o serviço.');
    expect(textoAvisoComentario('Segue print', 2)).toBe('Segue print');
  });

  it('gera o texto no singular ou plural quando o comentário tem só anexos', () => {
    expect(textoAvisoComentario('', 1)).toBe('1 anexo novo no chamado.');
    expect(textoAvisoComentario('   ', 3)).toBe('3 anexos novos no chamado.');
    expect(textoAvisoComentario('', 0)).toBe('');
  });
});
