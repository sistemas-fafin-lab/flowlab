/**
 * Validação de caminhos do Storage que chegam do navegador e são baixados ou
 * apagados com a chave de serviço (que não passa por RLS).
 *
 * O supabase-js monta a URL do objeto como texto, e o fetch do Node resolve
 * `%2e%2e` como `..`: recusar só o `..` literal deixava sair da pasta do usuário e
 * do bucket (auditoria de segurança 02/12/2026, S-11). Por isso a regra é por
 * lista do que pode: só os segmentos esperados, cada um com letras, dígitos,
 * `.`, `_` e `-`, e nenhum formado só de pontos. `%`, barra invertida e pastas a
 * mais ficam de fora.
 */

const SEGMENTO = /^[A-Za-z0-9._-]+$/;

function segmentoValido(segmento: string): boolean {
  return SEGMENTO.test(segmento) && !/^\.+$/.test(segmento);
}

/**
 * O caminho tem exatamente `segmentos` partes válidas e, quando `prefixo` é dado,
 * a primeira é igual a ele (a pasta do usuário).
 */
export function caminhoDoStorageValido(
  caminho: unknown,
  segmentos: number,
  prefixo?: string,
): caminho is string {
  if (typeof caminho !== 'string') return false;
  const partes = caminho.split('/');
  if (partes.length !== segmentos || !partes.every(segmentoValido)) return false;
  return prefixo === undefined || partes[0] === prefixo;
}
