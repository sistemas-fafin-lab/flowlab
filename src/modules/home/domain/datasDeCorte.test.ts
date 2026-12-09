import { describe, expect, it } from 'vitest';
import { datasDeCorteDaHome } from './datasDeCorte';

describe('datasDeCorteDaHome', () => {
  it('calcula 30 dias atrás e 30 dias à frente preservando o horário e sem mutar a entrada', () => {
    const referencia = new Date('2026-06-15T12:30:00.000Z');
    const resultado = datasDeCorteDaHome(referencia);

    expect(resultado).toEqual({
      agora: '2026-06-15T12:30:00.000Z',
      trintaDiasAtras: '2026-05-16T12:30:00.000Z',
      emTrintaDias: '2026-07-15T12:30:00.000Z',
    });
    expect(referencia.toISOString()).toBe('2026-06-15T12:30:00.000Z');
  });

  it('atravessa virada de ano corretamente', () => {
    const referencia = new Date('2026-01-10T10:00:00.000Z');
    const resultado = datasDeCorteDaHome(referencia);

    expect(resultado.trintaDiasAtras).toBe('2025-12-11T10:00:00.000Z');
    expect(resultado.emTrintaDias).toBe('2026-02-09T10:00:00.000Z');
  });
});
