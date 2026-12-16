import { describe, expect, it } from 'vitest';
import {
  EVENTO_PAGAMENTO_NO_PARTICULAR,
  EVENTOS_NAO_COBRAVEIS,
  EVENTOS_NAO_COBRAVEIS_PARTICULAR,
} from './regrasCobranca';

describe('EVENTOS_NAO_COBRAVEIS_PARTICULAR', () => {
  it('cobra o 1040 (pagamento no particular) na lista de Particulares', () => {
    expect(EVENTOS_NAO_COBRAVEIS).toContain(EVENTO_PAGAMENTO_NO_PARTICULAR);
    expect(EVENTOS_NAO_COBRAVEIS_PARTICULAR).not.toContain(EVENTO_PAGAMENTO_NO_PARTICULAR);
  });

  it('mantém fora todos os outros status não faturáveis', () => {
    expect(EVENTOS_NAO_COBRAVEIS_PARTICULAR).toEqual(
      EVENTOS_NAO_COBRAVEIS.filter((c) => c !== EVENTO_PAGAMENTO_NO_PARTICULAR),
    );
    expect(EVENTOS_NAO_COBRAVEIS_PARTICULAR).toEqual([8, 58, 64, 1015, 1020, 1023, 1037]);
  });
});
