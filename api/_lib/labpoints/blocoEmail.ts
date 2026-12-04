// api/_lib/labpoints/blocoEmail.ts
// Trecho HTML do e-mail de boas-vindas (template `welcome_new_user`, variável
// {{labpoints_bloco}}) que avisa que o mesmo e-mail e a mesma senha temporária também dão
// acesso ao LabPoints. Só é preenchido quando a conta do LabPoints foi de fato criada; nos
// outros casos a variável vai vazia e o e-mail sai como sempre.

const URL_PADRAO = 'https://labpoints.vercel.app';

const escapeHtml = (valor: string): string =>
  valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

/** URL pública do LabPoints, sem barra no fim. `LABPOINTS_APP_URL` sobrescreve o padrão. */
export function urlAppLabpoints(): string {
  const configurada = process.env.LABPOINTS_APP_URL?.trim();
  return (configurada || URL_PADRAO).replace(/\/+$/, '');
}

export function montarBlocoLabpoints(): string {
  const login = escapeHtml(`${urlAppLabpoints()}/login`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:24px;">
                <tr><td style="padding:16px 20px;">
                  <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:0.05em;color:#94a3b8;">Também liberamos o LabPoints</p>
                  <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#475569;">
                    Entre com o <strong>mesmo e-mail</strong> e a <strong>mesma senha temporária</strong> acima.
                    No primeiro acesso o LabPoints também vai pedir que você defina uma senha só sua.
                  </p>
                  <a href="${login}" target="_blank" style="display:inline-block;padding:10px 22px;font-size:14px;font-weight:600;color:#ffffff;background:#4f46e5;text-decoration:none;border-radius:10px;">Entrar no LabPoints</a>
                </td></tr>
              </table>`;
}
