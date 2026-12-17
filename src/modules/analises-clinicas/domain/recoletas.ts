// Regras puras da tela de Recoletas: atraso em relação ao prazo e cálculo da
// profundidade de tentativa em cadeias de recoleta encadeada.

import { RECOLETA_STATUS_KEY, type AcRecoleta } from '../types';
import { diasDecorridos } from './datas';

// Atrasada = ainda pendente e já passou do prazo para a nova coleta.
export const recoletaAtrasada = (
  r: Pick<AcRecoleta, 'status' | 'solicitada_em' | 'prazo_dias'>,
  agora: Date = new Date(),
): boolean => r.status === RECOLETA_STATUS_KEY.PENDENTE && diasDecorridos(r.solicitada_em, agora) > r.prazo_dias;

// Número da tentativa = profundidade na cadeia origem_recoleta_id (1 = primeira).
// Usa `visitando` para proteger contra ciclos e auto-referências.
export const calcularTentativasPorId = (
  recoletas: readonly Pick<AcRecoleta, 'id' | 'origem_recoleta_id'>[],
): Map<string, number> => {
  const byId = new Map(recoletas.map((r) => [r.id, r]));
  const memo = new Map<string, number>();
  const visitando = new Set<string>();

  const depth = (r: Pick<AcRecoleta, 'id' | 'origem_recoleta_id'>): number => {
    const cached = memo.get(r.id);
    if (cached !== undefined) return cached;
    if (visitando.has(r.id)) return 0;

    visitando.add(r.id);
    const pai = r.origem_recoleta_id ? byId.get(r.origem_recoleta_id) : undefined;
    const n = pai ? depth(pai) + 1 : 1;
    visitando.delete(r.id);

    memo.set(r.id, n);
    return n;
  };

  const resultado = new Map<string, number>();
  for (const r of recoletas) resultado.set(r.id, depth(r));
  return resultado;
};
