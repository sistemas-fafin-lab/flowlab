import { describe, expect, it } from 'vitest';
import { motivoParaRecusarAnexo } from './anexos';

const MB = 1024 * 1024;
const arquivo = (name: string, type: string, size = 1000) => ({ name, type, size });

describe('motivoParaRecusarAnexo', () => {
  it('aceita PDF, PNG e JPEG', () => {
    expect(motivoParaRecusarAnexo(arquivo('nota.pdf', 'application/pdf'))).toBeNull();
    expect(motivoParaRecusarAnexo(arquivo('foto.png', 'image/png'))).toBeNull();
    expect(motivoParaRecusarAnexo(arquivo('foto.jpg', 'image/jpeg'))).toBeNull();
  });

  it('recusa outro tipo, dizendo qual arquivo', () => {
    expect(motivoParaRecusarAnexo(arquivo('planilha.xlsx', 'application/vnd.ms-excel'))).toEqual({
      titulo: 'Tipo de arquivo inválido',
      mensagem: '"planilha.xlsx": apenas PDF, PNG e JPEG são permitidos.',
    });
  });

  it('aceita até 10MB e recusa acima', () => {
    expect(motivoParaRecusarAnexo(arquivo('ok.pdf', 'application/pdf', 10 * MB))).toBeNull();
    expect(motivoParaRecusarAnexo(arquivo('grande.pdf', 'application/pdf', 10 * MB + 1))).toEqual({
      titulo: 'Arquivo muito grande',
      mensagem: '"grande.pdf" excede 10MB.',
    });
  });
});
