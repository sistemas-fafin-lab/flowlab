import { describe, expect, it } from 'vitest';
import { caminhoAnexoNoBucket, caminhoDoBucketPelaUrl, nomeArquivoSeguro } from './anexos';

describe('nomeArquivoSeguro e caminhoAnexoNoBucket', () => {
  it('mantém caracteres permitidos e troca espaços, acentos e símbolos por sublinhado', () => {
    expect(nomeArquivoSeguro('Relatório final (v2) - ação.pdf')).toBe('Relat_rio_final__v2__-_a__o.pdf');
    expect(nomeArquivoSeguro('log_2026-12-10.txt')).toBe('log_2026-12-10.txt');
  });

  it('monta o caminho no bucket como <usuário>/<chamado>/<timestamp>_<nome seguro>', () => {
    expect(caminhoAnexoNoBucket('usr-1', 'task-9', 'print tela 1.png', 1733850000000)).toBe(
      'usr-1/task-9/1733850000000_print_tela_1.png',
    );
  });
});

describe('caminhoDoBucketPelaUrl', () => {
  it('extrai e decodifica o caminho após o segmento do bucket', () => {
    const url =
      'https://proj.supabase.co/storage/v1/object/public/it-attachments/usr-1/task-9/1733850000000_meu%20arquivo%20%C3%A7.pdf';
    expect(caminhoDoBucketPelaUrl(url)).toBe('usr-1/task-9/1733850000000_meu arquivo ç.pdf');
  });

  it('retorna null quando a URL não pertence ao bucket ou não tem caminho após ele', () => {
    expect(caminhoDoBucketPelaUrl('https://proj.supabase.co/storage/v1/object/public/outro-bucket/a.png')).toBeNull();
    expect(caminhoDoBucketPelaUrl('https://proj.supabase.co/storage/v1/object/public/it-attachments/')).toBeNull();
    expect(caminhoDoBucketPelaUrl('')).toBeNull();
  });

  it('devolve o trecho bruto se houver escape de URL malformado', () => {
    const url = 'https://proj.supabase.co/storage/v1/object/public/it-attachments/usr-1/100%_erro.txt';
    expect(caminhoDoBucketPelaUrl(url)).toBe('usr-1/100%_erro.txt');
  });
});
