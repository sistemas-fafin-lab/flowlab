// Regras puras do drill-down do widget "Aging da carteira" (AgingDetalheModal).

import { diasDeAtraso } from './formato';
import type { OperadoraResumo } from '../types';

export interface ItemAging {
  id: string;
  numeroNota: string | null;
  /** Códigos dos lotes do título (nota_lote é N:N), na ordem que vieram. */
  lotes: string[];
  operadoraNome: string | null;
  dataVencimento: string | null;
  valorSaldo: number;
  diasAtraso: number | null;
}

/** Formato cru devolvido pelo PostgREST para `notas` com `operadoras(nome)` e
 *  `nota_lote(lotes(codigo_lote))`. */
export interface LinhaAging {
  id_nota: string;
  numero_nota: string | null;
  data_vencimento: string | null;
  valor_saldo_cobravel: number | string;
  operadoras: { nome: string } | null;
  nota_lote: { lotes: { codigo_lote: string } | null }[] | null;
}

export function rotuloAtraso(dias: number | null): string {
  if (dias === null) return '—';
  if (dias > 0) return `${dias}d em atraso`;
  if (dias === 0) return 'vence hoje';
  return `vence em ${Math.abs(dias)}d`;
}

export function linhaParaItemAging(linha: LinhaAging): ItemAging {
  return {
    id: linha.id_nota,
    numeroNota: linha.numero_nota,
    lotes: (linha.nota_lote ?? [])
      .map((vinculo) => vinculo.lotes?.codigo_lote)
      .filter((codigo): codigo is string => Boolean(codigo)),
    operadoraNome: linha.operadoras?.nome ?? null,
    dataVencimento: linha.data_vencimento,
    valorSaldo: Number(linha.valor_saldo_cobravel ?? 0),
    diasAtraso: diasDeAtraso(linha.data_vencimento),
  };
}

/** Opções do filtro de operadora: "Todas" ('' = todas as da meta) e as
 *  consideradas na meta, pelo nome — o mesmo recorte que o gráfico aplica. */
export function opcoesOperadoraAging(operadoras: readonly OperadoraResumo[]): { value: string; label: string }[] {
  return [
    { value: '', label: 'Todas as operadoras' },
    ...operadoras
      .filter((o) => o.consideradaMeta)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((o) => ({ value: o.id, label: o.nome })),
  ];
}

export function saldoTotal(itens: readonly Pick<ItemAging, 'valorSaldo'>[]): number {
  return itens.reduce((soma, item) => soma + item.valorSaldo, 0);
}
