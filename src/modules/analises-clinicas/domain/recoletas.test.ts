import { describe, expect, it } from 'vitest';
import type { AcRecoleta } from '../types';
import { RECOLETA_STATUS_KEY } from '../types';
import { calcularTentativasPorId, recoletaAtrasada } from './recoletas';

const recoleta = (override: Partial<AcRecoleta> = {}): AcRecoleta => ({
  id: 'rec-1',
  agendamento_id: null,
  coleta_id: null,
  origem_recoleta_id: null,
  exame_nome: 'Hemograma',
  paciente_nome: 'João',
  posto_id: 'p-1',
  local_posto: 'Centro',
  motivo: 'hemolise',
  motivo_detalhe: null,
  status: RECOLETA_STATUS_KEY.PENDENTE,
  nota: null,
  prazo_dias: 7,
  solicitado_por: 'Ana',
  solicitada_em: '2026-12-01T10:00:00.000Z',
  resolvida_em: null,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
  ...override,
});

describe('recoletaAtrasada', () => {
  const agora = new Date('2026-12-10T10:00:00.000Z');

  it('é verdadeira quando pendente e os dias decorridos superam o prazo', () => {
    expect(recoletaAtrasada(recoleta({ solicitada_em: '2026-12-02T10:00:00.000Z', prazo_dias: 7 }), agora)).toBe(true);
  });

  it('é falsa no limite exato do prazo ou abaixo dele', () => {
    expect(recoletaAtrasada(recoleta({ solicitada_em: '2026-12-03T10:00:00.000Z', prazo_dias: 7 }), agora)).toBe(false);
    expect(recoletaAtrasada(recoleta({ solicitada_em: '2026-12-05T10:00:00.000Z', prazo_dias: 7 }), agora)).toBe(false);
  });

  it('é falsa quando concluída ou cancelada mesmo após o prazo', () => {
    expect(
      recoletaAtrasada(
        recoleta({ status: RECOLETA_STATUS_KEY.CONCLUIDA, solicitada_em: '2026-11-01T10:00:00.000Z', prazo_dias: 7 }),
        agora,
      ),
    ).toBe(false);
    expect(
      recoletaAtrasada(
        recoleta({ status: RECOLETA_STATUS_KEY.CANCELADA, solicitada_em: '2026-11-01T10:00:00.000Z', prazo_dias: 7 }),
        agora,
      ),
    ).toBe(false);
  });
});

describe('calcularTentativasPorId', () => {
  it('calcula a profundidade na cadeia origem_recoleta_id (1 para primeira)', () => {
    const lista = [
      { id: 'r3', origem_recoleta_id: 'r2' },
      { id: 'r1', origem_recoleta_id: null },
      { id: 'r2', origem_recoleta_id: 'r1' },
      { id: 'r-orfa', origem_recoleta_id: 'nao-existe' },
    ];
    const mapa = calcularTentativasPorId(lista);
    expect(mapa.get('r1')).toBe(1);
    expect(mapa.get('r2')).toBe(2);
    expect(mapa.get('r3')).toBe(3);
    expect(mapa.get('r-orfa')).toBe(1);
  });

  it('termina sem estouro de pilha quando há ciclo ou auto-referência', () => {
    const lista = [
      { id: 'a', origem_recoleta_id: 'b' },
      { id: 'b', origem_recoleta_id: 'a' },
      { id: 'self', origem_recoleta_id: 'self' },
    ];
    const mapa = calcularTentativasPorId(lista);
    expect(mapa.get('a')).toBeGreaterThanOrEqual(1);
    expect(mapa.get('b')).toBeGreaterThanOrEqual(1);
    expect(mapa.get('self')).toBe(1);
  });
});
