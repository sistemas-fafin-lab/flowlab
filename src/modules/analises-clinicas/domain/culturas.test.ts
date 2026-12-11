import { describe, expect, it } from 'vitest';
import type { AcCultura, AcCulturaEtapa } from '../types';
import { CULTURA_STATUS_KEY } from '../types';
import {
  calcularKpisCulturas,
  culturaAtrasada,
  etapaAnterior,
  proximaEtapa,
} from './culturas';

const cultura = (override: Partial<AcCultura> = {}): AcCultura => ({
  id: 'cult-1',
  agendamento_id: null,
  exame_id: 'ex-1',
  exame_nome: 'Urocultura',
  paciente_nome: 'Maria',
  posto_id: 'p-1',
  local_posto: 'Centro',
  etapa_ordem: 1,
  status: CULTURA_STATUS_KEY.EM_ANDAMENTO,
  nota: null,
  resultado: null,
  iniciada_em: '2026-12-01T10:00:00.000Z',
  prazo_dias: 5,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
  ...override,
});

const etapas: AcCulturaEtapa[] = [
  { id: 'e1', ordem: 1, nome: 'Semeadura', ativo: true },
  { id: 'e2', ordem: 2, nome: 'Incubação', ativo: true },
  { id: 'e3', ordem: 4, nome: 'Identificação', ativo: true },
];

describe('culturaAtrasada', () => {
  const agora = new Date('2026-12-10T10:00:00.000Z');

  it('é verdadeira quando em andamento e os dias decorridos superam o prazo', () => {
    expect(culturaAtrasada(cultura({ iniciada_em: '2026-12-04T10:00:00.000Z', prazo_dias: 5 }), agora)).toBe(true);
  });

  it('é falsa no limite do prazo ou quando não está em andamento', () => {
    expect(culturaAtrasada(cultura({ iniciada_em: '2026-12-05T10:00:00.000Z', prazo_dias: 5 }), agora)).toBe(false);
    expect(
      culturaAtrasada(
        cultura({ status: CULTURA_STATUS_KEY.POSITIVA, iniciada_em: '2026-11-01T10:00:00.000Z', prazo_dias: 5 }),
        agora,
      ),
    ).toBe(false);
    expect(
      culturaAtrasada(
        cultura({ status: CULTURA_STATUS_KEY.PRONTA_LAUDO, iniciada_em: '2026-11-01T10:00:00.000Z', prazo_dias: 5 }),
        agora,
      ),
    ).toBe(false);
  });
});

describe('calcularKpisCulturas', () => {
  const agora = new Date('2026-12-10T10:00:00.000Z');

  it('devolve zeros para lista vazia', () => {
    expect(calcularKpisCulturas([], agora)).toEqual({
      emAndamento: 0,
      positivas: 0,
      prontas: 0,
      positividade: 0,
      resolvidas: 0,
      atrasadas: 0,
    });
  });

  it('calcula contagens, atrasadas e taxa de positividade sobre resolvidas (positivas + prontas)', () => {
    const lista = [
      cultura({ id: '1', status: CULTURA_STATUS_KEY.EM_ANDAMENTO, iniciada_em: '2026-12-01T10:00:00.000Z', prazo_dias: 5 }),
      cultura({ id: '2', status: CULTURA_STATUS_KEY.EM_ANDAMENTO, iniciada_em: '2026-12-09T10:00:00.000Z', prazo_dias: 5 }),
      cultura({ id: '3', status: CULTURA_STATUS_KEY.POSITIVA }),
      cultura({ id: '4', status: CULTURA_STATUS_KEY.PRONTA_LAUDO }),
      cultura({ id: '5', status: CULTURA_STATUS_KEY.PRONTA_LAUDO }),
    ];
    expect(calcularKpisCulturas(lista, agora)).toEqual({
      emAndamento: 2,
      positivas: 1,
      prontas: 2,
      positividade: 33,
      resolvidas: 3,
      atrasadas: 1,
    });
  });
});

describe('proximaEtapa e etapaAnterior', () => {
  it('avança para a próxima etapa existente (mesmo com lacunas na ordem) e devolve null no fim', () => {
    expect(proximaEtapa(etapas, 1)?.ordem).toBe(2);
    expect(proximaEtapa(etapas, 2)?.ordem).toBe(4);
    expect(proximaEtapa(etapas, 4)).toBeNull();
  });

  it('retrocede para a etapa imediatamente anterior e devolve null no início', () => {
    expect(etapaAnterior(etapas, 4)?.ordem).toBe(2);
    expect(etapaAnterior(etapas, 2)?.ordem).toBe(1);
    expect(etapaAnterior(etapas, 1)).toBeNull();
  });

  it('devolve null quando não há etapas', () => {
    expect(proximaEtapa([], 1)).toBeNull();
    expect(etapaAnterior([], 1)).toBeNull();
  });
});
