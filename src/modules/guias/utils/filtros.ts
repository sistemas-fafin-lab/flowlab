// Filtros das telas da Situação de Guias (specs situacao-guias-conferencia e -consulta).
// Regra central: o período limita só as guias Recebido; Aguardando, Não recebido e Devolvido
// aparecem sempre, até serem resolvidas.

import type { Guia } from '../types';
import type { Intervalo } from './datas';
import { ehCodRequisicao, semAcento, type StatusGuia } from './dominio';

export type Aba = 'todas' | StatusGuia;

export const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'aguardando', rotulo: 'Aguardando' },
  { id: 'recebido', rotulo: 'Recebido' },
  { id: 'nao_recebido', rotulo: 'Não recebido' },
  { id: 'devolvido', rotulo: 'Devolvido' },
];

type GuiaFiltravel = Pick<
  Guia,
  'cod_requisicao' | 'paciente_nome' | 'status' | 'data_referencia' | 'convenio_nome' | 'fonte_pagadora_nome' | 'admitida_por_login'
>;

/** Nome do convênio para exibir e filtrar: o convênio, ou a fonte pagadora quando não há. */
export function nomeConvenio(g: Pick<Guia, 'convenio_nome' | 'fonte_pagadora_nome'>): string {
  return (g.convenio_nome ?? g.fonte_pagadora_nome ?? '').trim() || 'Sem convênio';
}

export function dentroDoPeriodo(g: Pick<Guia, 'status' | 'data_referencia'>, intervalo: Intervalo): boolean {
  if (g.status !== 'recebido') return true;
  const t = Date.parse(g.data_referencia);
  return t >= intervalo.inicio.getTime() && t < intervalo.fim.getTime();
}

/** Busca por nº da requisição (dígitos) ou nome do paciente, sem considerar acentos. */
export function casaBusca(g: Pick<Guia, 'cod_requisicao' | 'paciente_nome'>, busca: string): boolean {
  const termo = semAcento(busca);
  if (!termo) return true;
  if (/^\d+$/.test(termo)) return g.cod_requisicao.includes(termo);
  return semAcento(g.paciente_nome).includes(termo);
}

export interface Filtros {
  busca: string;
  /** '' = todos. */
  convenio: string;
  intervalo: Intervalo;
  /** Login do apLIS para "Só as que eu admiti"; null desliga. */
  soDoLogin: string | null;
}

/** Tudo menos a aba: base dos contadores das abas e dos KPIs. */
export function filtrarSemAba<T extends GuiaFiltravel>(guias: T[], f: Filtros): T[] {
  const login = f.soDoLogin?.trim().toLowerCase() || null;
  return guias.filter(
    (g) =>
      dentroDoPeriodo(g, f.intervalo) &&
      casaBusca(g, f.busca) &&
      (!f.convenio || nomeConvenio(g) === f.convenio) &&
      (!login || (g.admitida_por_login ?? '').toLowerCase() === login),
  );
}

export function filtrarPorAba<T extends Pick<Guia, 'status'>>(guias: T[], aba: Aba): T[] {
  return aba === 'todas' ? guias : guias.filter((g) => g.status === aba);
}

export function contarPorAba(guias: Pick<Guia, 'status'>[]): Record<Aba, number> {
  const c: Record<Aba, number> = { todas: guias.length, aguardando: 0, recebido: 0, nao_recebido: 0, devolvido: 0 };
  for (const g of guias) c[g.status] += 1;
  return c;
}

/** Enter no campo de busca com exatamente 13 dígitos é bipagem. */
export function ehBipagem(texto: string): boolean {
  return ehCodRequisicao(texto);
}

/** Convênios presentes na lista, em ordem alfabética, para o filtro. */
export function conveniosDaLista(guias: Pick<Guia, 'convenio_nome' | 'fonte_pagadora_nome'>[]): string[] {
  return [...new Set(guias.map(nomeConvenio))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Guias que precisam de atenção (painel da consulta e badge do menu): Devolvido e Não recebido. */
export function precisamDeAtencao<T extends Pick<Guia, 'status'>>(guias: T[]): T[] {
  return guias.filter((g) => g.status === 'devolvido' || g.status === 'nao_recebido');
}

/** Orientação do painel "Precisam de atenção". */
export function oQueFazer(status: StatusGuia): string {
  if (status === 'devolvido') return 'Corrija a guia e entregue de novo ao Faturamento. Ao bipar, ela sai daqui.';
  if (status === 'nao_recebido') return 'Localize a guia e entregue ao Faturamento. Ao bipar, ela sai daqui.';
  return '';
}
