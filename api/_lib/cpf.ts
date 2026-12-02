// api/_lib/cpf.ts
// Normalização e validação de CPF no servidor (a API tem tsconfig próprio e não importa de src/utils/cpf).

export const normalizeCPF = (v: string): string => v.replace(/\D/g, '').trim();

export function validateCPF(cpf: string): boolean {
  const d = normalizeCPF(cpf);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n: number) => {
    const sum = d.slice(0, n).split('').reduce((acc, x, i) => acc + +x * (n + 1 - i), 0);
    const rem = (sum * 10) % 11;
    return rem === 10 || rem === 11 ? 0 : rem;
  };
  return calc(9) === +d[9] && calc(10) === +d[10];
}

/** 11 dígitos -> 000.000.000-00; qualquer outra coisa volta vazia. */
export function cpfComMascara(digitos: string): string {
  const d = normalizeCPF(digitos);
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : '';
}
