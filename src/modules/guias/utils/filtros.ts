// Filtros das telas da Situação de Guias (protótipo .design-sync/ProtocoloGuias_Fat.html).
// As datas de envio e de conferência são aplicadas na leitura (useGuias); aqui ficam os filtros
// por pessoa, clínica, convênio, setor, busca e aba, a contagem por setor e o agrupamento por envio.

import type { Guia } from '../types';
import { formatarDataHora } from './datas';
import { ROTULO_SETOR, semAcento, type SetorGuia, type StatusGuia } from './dominio';

export type Aba = 'todas' | StatusGuia;

export const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'aguardando', rotulo: 'Aguardando' },
  { id: 'recebido', rotulo: 'Recebido' },
  { id: 'nao_recebido', rotulo: 'Não recebido' },
  { id: 'devolvido', rotulo: 'Devolvido' },
];

export type ChaveSetor = SetorGuia | 'sem';
export type FiltroSetor = 'todos' | ChaveSetor;

/** Valor do filtro "Recebido por" para as guias ainda não conferidas. */
export const NAO_CONFERIDAS = '__nenhum';

/** Nome do convênio para exibir e filtrar: o convênio, ou a fonte pagadora quando não há. */
export function nomeConvenio(g: Pick<Guia, 'convenio_nome' | 'fonte_pagadora_nome'>): string {
  return (g.convenio_nome ?? g.fonte_pagadora_nome ?? '').trim() || 'Sem convênio';
}

export function nomeClinica(g: Pick<Guia, 'clinica_nome'>): string {
  return (g.clinica_nome ?? '').trim() || 'Sem clínica';
}

/** Quem enviou: quem bipou o envio no Atendimento; senão quem admitiu. */
export function enviadoPor(g: Pick<Guia, 'enviada_por_nome' | 'admitida_por_nome'>): string {
  return (g.enviada_por_nome ?? g.admitida_por_nome ?? '').trim() || 'Sem registro';
}

export function chaveSetor(g: Pick<Guia, 'setor'>): ChaveSetor {
  return g.setor ?? 'sem';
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
  /** '' = todos, em todos os seletores. */
  convenio: string;
  clinica: string;
  enviadoPor: string;
  /** Nome de quem conferiu, ou NAO_CONFERIDAS. */
  recebidoPor: string;
  setor: FiltroSetor;
  /** Login do apLIS para "Só as que eu admiti"; null desliga. */
  soDoLogin: string | null;
}

export const FILTROS_VAZIOS: Filtros = { busca: '', convenio: '', clinica: '', enviadoPor: '', recebidoPor: '', setor: 'todos', soDoLogin: null };

/** Quantos filtros de seleção estão ativos (para o "N filtros ativos"). */
export function contarFiltrosAtivos(f: Pick<Filtros, 'convenio' | 'clinica' | 'enviadoPor' | 'recebidoPor'>): number {
  return [f.convenio, f.clinica, f.enviadoPor, f.recebidoPor].filter(Boolean).length;
}

type GuiaFiltravel = Pick<
  Guia,
  'cod_requisicao' | 'paciente_nome' | 'status' | 'convenio_nome' | 'fonte_pagadora_nome' | 'admitida_por_login' | 'clinica_nome' | 'enviada_por_nome' | 'admitida_por_nome' | 'conferida_por_nome' | 'setor'
>;

/** Tudo menos a aba: base dos contadores das abas. */
export function filtrarSemAba<T extends GuiaFiltravel>(guias: T[], f: Filtros): T[] {
  const login = f.soDoLogin?.trim().toLowerCase() || null;
  return guias.filter(
    (g) =>
      casaBusca(g, f.busca) &&
      (!f.convenio || nomeConvenio(g) === f.convenio) &&
      (!f.clinica || nomeClinica(g) === f.clinica) &&
      (!f.enviadoPor || enviadoPor(g) === f.enviadoPor) &&
      (!f.recebidoPor || (f.recebidoPor === NAO_CONFERIDAS ? g.status === 'aguardando' : g.conferida_por_nome === f.recebidoPor)) &&
      (f.setor === 'todos' || chaveSetor(g) === f.setor) &&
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

export interface Placar {
  enviadas: number;
  recebidas: number;
  aguardando: number;
  naoRecebidas: number;
  devolvidas: number;
}

export function placar(guias: Pick<Guia, 'status'>[]): Placar {
  const c = contarPorAba(guias);
  return { enviadas: c.todas, recebidas: c.recebido, aguardando: c.aguardando, naoRecebidas: c.nao_recebido, devolvidas: c.devolvido };
}

/** Enviadas × recebidas de cada setor (e de todos), sobre as guias já filtradas sem setor. */
export function placarPorSetor(guias: Pick<Guia, 'status' | 'setor'>[]): Record<FiltroSetor, Placar> {
  const de = (s: ChaveSetor) => guias.filter((g) => chaveSetor(g) === s);
  return { todos: placar(guias), admissao: placar(de('admissao')), atendimento: placar(de('atendimento')), sem: placar(de('sem')) };
}

/** Valores distintos de um campo, em ordem alfabética, para os seletores. */
export function opcoes<T>(guias: T[], valor: (g: T) => string | null | undefined): string[] {
  const vistos = new Set<string>();
  for (const g of guias) {
    const v = valor(g)?.trim();
    if (v) vistos.add(v);
  }
  return [...vistos].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export interface GrupoEnvio<T> {
  chave: string;
  setor: ChaveSetor;
  /** Envio bipado pelo Atendimento (senão, entraram sozinhas). */
  bipado: boolean;
  titulo: string;
  quando: string;
  guias: T[];
}

type GuiaAgrupavel = Pick<
  Guia,
  'cod_requisicao' | 'setor' | 'envio_id' | 'enviada_em' | 'enviada_por_nome' | 'admitida_por_nome' | 'data_referencia'
>;

/**
 * Guias por envio: cada envio bipado é um grupo; as que entraram sozinhas agrupam por quem
 * admitiu e dia. Grupos do mais recente ao mais antigo; dentro, pelo nº da requisição.
 */
export function agruparPorEnvio<T extends GuiaAgrupavel>(guias: T[]): GrupoEnvio<T>[] {
  const grupos = new Map<string, GrupoEnvio<T> & { data: string }>();
  for (const g of guias) {
    const dia = formatarDataHora(g.data_referencia).slice(0, 10);
    const chave = g.envio_id ? `envio:${g.envio_id}` : `${chaveSetor(g)}|${enviadoPor(g)}|${dia}`;
    let grupo = grupos.get(chave);
    if (!grupo) {
      const quem = enviadoPor(g);
      grupo = {
        chave,
        setor: chaveSetor(g),
        bipado: Boolean(g.envio_id),
        titulo: g.envio_id ? `Envio de ${quem}` : g.setor === 'admissao' ? `Aprovadas na admissão por ${quem}` : `Admitidas por ${quem}`,
        quando: g.envio_id ? formatarDataHora(g.enviada_em) : `${dia} · entraram sozinhas`,
        guias: [],
        data: g.data_referencia,
      };
      grupos.set(chave, grupo);
    }
    grupo.guias.push(g);
    if (g.data_referencia > grupo.data) grupo.data = g.data_referencia;
  }
  return [...grupos.values()]
    .sort((a, b) => b.data.localeCompare(a.data))
    .map((g) => ({ chave: g.chave, setor: g.setor, bipado: g.bipado, titulo: g.titulo, quando: g.quando, guias: g.guias.sort((x, y) => x.cod_requisicao.localeCompare(y.cod_requisicao)) }));
}

export const rotuloSetor = (s: ChaveSetor) => ROTULO_SETOR[s];

/** Guias que precisam de atenção (painel da consulta e badge do menu): Devolvido e Não recebido. */
export function precisamDeAtencao<T extends Pick<Guia, 'status'>>(guias: T[]): T[] {
  return guias.filter((g) => g.status === 'devolvido' || g.status === 'nao_recebido');
}

/** Orientação do painel "Precisam de atenção". */
export function oQueFazer(status: StatusGuia, podeEnviar = false): string {
  const bipe = podeEnviar ? 'bipe de novo no Envio acima' : 'entregue de novo ao Faturamento';
  if (status === 'devolvido') return `Corrija a guia e ${bipe}.`;
  if (status === 'nao_recebido') return `Localize a guia e ${bipe}.`;
  return '';
}

/** "Recebidas: Admissão 5 de 8 · Atendimento 6 de 10" (Situação das guias). */
export function resumoSetores(placar: Record<FiltroSetor, Placar>): string {
  const setores: ChaveSetor[] = ['admissao', 'atendimento', ...(placar.sem.enviadas ? (['sem'] as const) : [])];
  return `Recebidas: ${setores.map((s) => `${ROTULO_SETOR[s]} ${placar[s].recebidas} de ${placar[s].enviadas}`).join(' · ')}`;
}
