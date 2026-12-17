export const LIMITE_ILIMITADO = 999_999_999;

export interface EntradaAlcada {
  approvalLevel?: string | null;
  customMaxAmount?: number | string | null;
  levelMaxAmount?: number | string | null;
  /** Usado quando a consulta traz apenas `effective_max_amount` da view. */
  effectiveMaxAmount?: number | string | null;
  canApprove?: boolean | null;
}

export interface AlcadaEfetiva {
  approvalLevel: string;
  maxAmount: number;
  canApprove: boolean;
  ilimitado: boolean;
}

export const SEM_ALCADA: AlcadaEfetiva = {
  approvalLevel: 'none',
  maxAmount: 0,
  canApprove: false,
  ilimitado: false,
};

export function normalizarValorAlcada(
  valor: number | string | null | undefined,
): number | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  const numero = typeof valor === 'number' ? valor : Number(valor);
  return Number.isNaN(numero) ? null : numero;
}

/**
 * Calcula a alçada efetiva de aprovação de cotações (regra de `get_user_approval_limit`
 * desde 20261015180000): limite próprio prevalece sobre o do nível; valores `>= 999999999`
 * viram sem limite (`Infinity`); sem linha de alçada, não aprova.
 */
export function calcularLimiteEfetivo(
  entrada: EntradaAlcada | null | undefined,
): AlcadaEfetiva {
  if (!entrada) {
    return { ...SEM_ALCADA };
  }

  const proprio = normalizarValorAlcada(entrada.customMaxAmount);
  const doNivel = normalizarValorAlcada(entrada.levelMaxAmount);
  const efetivoDaView = normalizarValorAlcada(entrada.effectiveMaxAmount);
  const valor = proprio ?? doNivel ?? efetivoDaView ?? 0;
  const ilimitado = valor >= LIMITE_ILIMITADO;

  return {
    approvalLevel: entrada.approvalLevel || 'none',
    maxAmount: ilimitado ? Infinity : valor,
    canApprove: Boolean(entrada.canApprove),
    ilimitado,
  };
}
