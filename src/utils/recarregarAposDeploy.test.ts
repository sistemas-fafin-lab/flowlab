import { describe, expect, it } from 'vitest';
import { deveRecarregarAposFalhaDeCarga } from './recarregarAposDeploy';

describe('deveRecarregarAposFalhaDeCarga: tela que não carrega depois de um deploy', () => {
  const agora = 1_000_000;

  it('recarrega na primeira falha (a aba ainda pede os arquivos do deploy anterior)', () => {
    expect(deveRecarregarAposFalhaDeCarga(agora, null)).toBe(true);
  });

  it('não recarrega de novo logo em seguida, para não entrar em laço se o erro for outro', () => {
    expect(deveRecarregarAposFalhaDeCarga(agora, String(agora - 5_000))).toBe(false);
  });

  it('volta a recarregar num deploy seguinte, passado o intervalo', () => {
    expect(deveRecarregarAposFalhaDeCarga(agora, String(agora - 60_000))).toBe(true);
  });

  it('trata marca ilegível como ausente', () => {
    expect(deveRecarregarAposFalhaDeCarga(agora, 'lixo')).toBe(true);
  });
});
