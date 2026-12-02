import { describe, expect, it } from 'vitest';
import { textoFormatadoHtml } from './textoFormatado';

// Dados sintéticos. A justificativa é escrita por qualquer usuário logado e
// exibida a aprovadores e administradores (auditoria 02/12/2026, S-09).
describe('textoFormatadoHtml', () => {
  it('não deixa HTML da justificativa virar elemento ativo', () => {
    const html = textoFormatadoHtml('Compra urgente <img src=x onerror="alert(1)">');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  });

  it('escapa HTML também dentro do negrito e do itálico', () => {
    const html = textoFormatadoHtml('**<script>x</script>** e *<b>y</b>*');
    expect(html).not.toMatch(/<script|<b>/);
    expect(html).toBe('<strong>&lt;script&gt;x&lt;/script&gt;</strong> e <em>&lt;b&gt;y&lt;/b&gt;</em>');
  });

  it('mantém negrito, itálico e quebras de linha', () => {
    expect(textoFormatadoHtml('**Motivo:** troca do *mouse*\nsetor A')).toBe(
      '<strong>Motivo:</strong> troca do <em>mouse</em><br />setor A',
    );
  });

  it('escapa aspas e e-comercial', () => {
    expect(textoFormatadoHtml(`R&D "teste" 'x'`)).toBe('R&amp;D &quot;teste&quot; &#39;x&#39;');
  });
});
