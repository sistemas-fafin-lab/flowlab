// Regras puras da tela de Culturas: atraso em relação ao prazo, KPIs (incluindo
// taxa de positividade) e navegação entre etapas da trilha.

import { CULTURA_STATUS_KEY, type AcCultura, type AcCulturaEtapa } from '../types';
import { diasDecorridos } from './datas';

export const culturaAtrasada = (
  c: Pick<AcCultura, 'status' | 'iniciada_em' | 'prazo_dias'>,
  agora: Date = new Date(),
): boolean => c.status === CULTURA_STATUS_KEY.EM_ANDAMENTO && diasDecorridos(c.iniciada_em, agora) > c.prazo_dias;

export interface KpisCulturas {
  emAndamento: number;
  positivas: number;
  prontas: number;
  positividade: number;
  resolvidas: number;
  atrasadas: number;
}

export const calcularKpisCulturas = (
  culturas: readonly AcCultura[],
  agora: Date = new Date(),
): KpisCulturas => {
  const emAndamento = culturas.filter((c) => c.status === CULTURA_STATUS_KEY.EM_ANDAMENTO).length;
  const positivas = culturas.filter((c) => c.status === CULTURA_STATUS_KEY.POSITIVA).length;
  const prontas = culturas.filter((c) => c.status === CULTURA_STATUS_KEY.PRONTA_LAUDO).length;
  const resolvidas = positivas + prontas;
  const positividade = resolvidas ? Math.round((positivas / resolvidas) * 100) : 0;
  const atrasadas = culturas.filter((c) => culturaAtrasada(c, agora)).length;
  return { emAndamento, positivas, prontas, positividade, resolvidas, atrasadas };
};

export const proximaEtapa = (
  etapas: readonly AcCulturaEtapa[],
  etapaAtual: number,
): AcCulturaEtapa | null => {
  const maiores = etapas.filter((e) => e.ordem > etapaAtual).sort((a, b) => a.ordem - b.ordem);
  return maiores[0] ?? null;
};

export const etapaAnterior = (
  etapas: readonly AcCulturaEtapa[],
  etapaAtual: number,
): AcCulturaEtapa | null => {
  const menores = etapas.filter((e) => e.ordem < etapaAtual).sort((a, b) => a.ordem - b.ordem);
  return menores.length ? menores[menores.length - 1] : null;
};
