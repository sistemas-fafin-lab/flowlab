// api/_lib/tempPassword.ts
// Senha temporária de primeiro acesso (cadastro de usuário). Vale para o FlowLab e, quando
// o usuário é criado também no LabPoints, a MESMA senha segue para lá (api/_lib/labpoints).
//
// 12 caracteres: um de cada classe garantido (maiúscula, minúscula, dígito, símbolo) mais 8
// quaisquer, embaralhados. Sem caracteres ambíguos (I, O, l, o, 0, 1) porque a pessoa pode
// digitar a senha a partir do e-mail. Usa `randomInt`, que sorteia sem o viés de módulo do
// `randomBytes(1)[0] % n`, e o embaralhamento é Fisher–Yates uniforme.

import { randomInt } from 'node:crypto';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

export const TEMP_PASSWORD_LENGTH = 12;

const pick = (set: string): string => set[randomInt(set.length)];

export function generateTempPassword(): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < TEMP_PASSWORD_LENGTH) chars.push(pick(ALL));

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
