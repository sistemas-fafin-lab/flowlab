// Datas de corte dos cartões da Home: solicitações aprovadas nos últimos 30 dias
// e produtos vencendo nos próximos 30 dias.

export interface DatasDeCorteDaHome {
  agora: string;
  trintaDiasAtras: string;
  emTrintaDias: string;
}

/** Calcula os limites em ISO usados nos contadores da Home, sem alterar a data recebida. */
export function datasDeCorteDaHome(referencia: Date = new Date()): DatasDeCorteDaHome {
  const trintaDiasAtras = new Date(referencia.getTime());
  trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);

  const emTrintaDias = new Date(referencia.getTime());
  emTrintaDias.setDate(emTrintaDias.getDate() + 30);

  return {
    agora: referencia.toISOString(),
    trintaDiasAtras: trintaDiasAtras.toISOString(),
    emTrintaDias: emTrintaDias.toISOString(),
  };
}
