// Regras puras da configuração da Situação de Guias e das sugestões do MotivoDialog.

import type { ResumoSincronizacao } from '../hooks/api';
import type { FonteExcluida } from '../types';
import { diaLab, intervaloDeDias } from './datas';

export type ResultadoValidacaoFonte =
  | { ok: true; fonte: FonteExcluida }
  | { ok: false; erro: string };

/** Valida e normaliza o formulário de fonte excluída (código inteiro positivo e nome preenchido). */
export function validarFonteExcluida(idTexto: string, nomeTexto: string): ResultadoValidacaoFonte {
  const idLimpo = idTexto.trim();
  const id = Number(idLimpo);
  const nome = nomeTexto.trim();
  if (!idLimpo || !Number.isInteger(id) || id <= 0 || !nome) {
    return { ok: false, erro: 'Informe o código da fonte pagadora no apLIS e o nome.' };
  }
  return { ok: true, fonte: { id_fonte_pagadora: id, nome } };
}

/** Próxima ordem ao inserir um motivo sugerido (10 a mais que o maior existente, ou 10 quando vazio). */
export function proximaOrdemMotivo(motivos: readonly { ordem: number }[]): number {
  if (motivos.length === 0) return 10;
  let maior = motivos[0].ordem;
  for (let i = 1; i < motivos.length; i++) {
    if (motivos[i].ordem > maior) maior = motivos[i].ordem;
  }
  return maior + 10;
}

export const SUGESTOES_PADRAO: readonly string[] = [
  'Falta senha de autorização',
  'Falta assinatura do paciente',
  'Pedido médico divergente',
  'Pedido médico sem carimbo e/ou assinatura',
  'Guia sem assinatura',
  'Biópsia com código errado',
  'Guia não veio no malote',
  'Veio só a cópia da guia',
];

/** Resolve a lista de sugestões do MotivoDialog, voltando para SUGESTOES_PADRAO quando vazia ou indisponível. */
export function resolverSugestoesMotivo(motivos: readonly string[] | null | undefined): readonly string[] {
  return motivos && motivos.length > 0 ? motivos : SUGESTOES_PADRAO;
}

export interface PeriodoImportacao {
  desde: string;
  ate: string;
}

export interface IntervaloImportacaoIso {
  desdeIso: string;
  ateIso: string;
}

export type ItemResumoImportacao = Pick<ResumoSincronizacao, 'status' | 'importadas' | 'erro'> & {
  /** 'admissao' = sistema de Admissão; qualquer outra = backup do apLIS. */
  fonte: string;
  lidas: number;
};

/** Período padrão da aba Importar: de 7 dias atrás até hoje, no relógio de Brasília. */
export function periodoPadraoImportacao(agora: Date = new Date()): PeriodoImportacao {
  return { desde: diaLab(-7, agora), ate: diaLab(0, agora) };
}

/**
 * Converte De/Até ('AAAA-MM-DD') para dias inteiros no relógio de Brasília (00h do início até 00h
 * do dia seguinte ao fim). Devolve null quando alguma data está vazia, inválida ou invertida.
 */
export function intervaloImportacao(desde: string, ate: string): IntervaloImportacaoIso | null {
  const { inicio, fim } = intervaloDeDias(desde, ate);
  if (!inicio || !fim || inicio >= fim) return null;
  return { desdeIso: inicio.toISOString(), ateIso: fim.toISOString() };
}

/** Formata o resumo devolvido por `guias-importar` para exibição na aba Importar. */
export function formatarResumoImportacao(resumos: readonly ItemResumoImportacao[]): string {
  return resumos
    .map((r) => `${r.fonte === 'admissao' ? 'Sistema de Admissão' : 'Backup do apLIS'}: ${r.status === 'ok' ? `${r.lidas} lidas, ${r.importadas} novas na fila` : r.erro ?? r.status}`)
    .join(' · ');
}
