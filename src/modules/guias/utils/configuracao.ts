// Regras puras da configuração da Situação de Guias e das sugestões do MotivoDialog.

import type { FonteExcluida } from '../types';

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
