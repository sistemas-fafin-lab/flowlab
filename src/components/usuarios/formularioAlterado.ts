type ValorDeCampo = string | number | boolean | null | undefined | readonly (string | number)[];

function mesmoValor(a: ValorDeCampo, b: ValorDeCampo): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const ordenar = (lista: readonly (string | number)[]) => lista.map(String).sort();
    const [x, y] = [ordenar(a), ordenar(b)];
    return x.every((item, i) => item === y[i]);
  }
  // O input devolve texto: 500 (do banco) e "500" (digitado) são o mesmo valor.
  return String(a ?? '') === String(b ?? '');
}

/**
 * Diz se o formulário difere do estado em que foi aberto, para perguntar antes de
 * descartar. Campos rasos; listas comparadas sem ordem (permissões marcadas).
 */
export function formularioAlterado<T extends Record<string, ValorDeCampo>>(inicial: T, atual: T): boolean {
  return Object.keys(inicial).some((campo) => !mesmoValor(inicial[campo], atual[campo]));
}
