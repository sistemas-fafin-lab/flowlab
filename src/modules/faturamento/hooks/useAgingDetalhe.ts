// Drill-down do widget "Aging da carteira" pelo react-query (ADR 0002): os
// títulos em aberto de uma faixa, filtrados por operadora e número da nota.
// Consulta própria, NÃO reaproveita useContasReceber: aquele hook filtra
// `data_vencimento` como range livre e pagina no servidor; aqui o range vem da
// faixa clicada (faixaAgingParaRange) e a lista só precisa de um teto de linhas.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { padraoContem } from '../utils/buscaLike';
import { faixaAgingParaRange } from '../utils/formato';
import { linhaParaItemAging, type ItemAging, type LinhaAging } from '../utils/agingDetalhe';
import type { AgingBucket, TituloStatus } from '../types';

// Mesmo recorte de "título em aberto" que a RPC fat_dashboard_receber usa
// para montar o aging (20260903120000_aging_por_operadora.sql): fora
// cancelada/recebida/liquidada/parcialmente recebida, com saldo cobrável positivo (saldo sem a
// glosa em disputa no apLIS — 20261119160000_fat_saldo_em_recurso.sql). Tipado em cima de
// TituloStatus (não uma string PostgREST solta) para um nome de status errado
// virar erro de compilação em vez de silenciosamente não excluir nada.
// Parcialmente recebido também sai: o que faltou é glosa, não atraso
// (20261123120000_fat_aging_sem_parcial.sql).
const STATUS_FORA_DO_AGING: readonly TituloStatus[] = ['cancelada', 'recebida', 'liquidada', 'parcialmente_recebida'];

// Teto de linhas: o widget agrega a carteira inteira, e uma operadora com
// centenas de títulos atrasados não precisa carregar tudo de uma vez só para
// a usuária ver "quais operadoras, quais títulos" por trás do agregado.
const LIMITE_LINHAS_AGING = 300;

export interface FiltrosAgingDetalhe {
  bucket: AgingBucket;
  /** '' = todas as operadoras de `operadorasMeta`. */
  operadoraId: string;
  /** Ids das operadoras consideradas na meta (idsOperadorasConsideradasMeta). */
  operadorasMeta: string[];
  /** Trecho do número da nota, já sem espaços nas pontas; '' = sem busca. */
  nota: string;
}

export interface AgingDetalhe {
  itens: ItemAging[];
  /** Total de títulos do recorte, mesmo os além do teto de linhas. */
  total: number;
}

export const chavesAgingDetalhe = {
  filtros: (filtros: FiltrosAgingDetalhe) => ['faturamento', 'aging-detalhe', filtros] as const,
};

async function buscarAgingDetalhe(filtros: FiltrosAgingDetalhe): Promise<AgingDetalhe> {
  const { desde, ate, incluirSemVencimento } = faixaAgingParaRange(filtros.bucket);

  let query = supabase
    .from('notas')
    .select(
      'id_nota, numero_nota, data_vencimento, valor_saldo_cobravel, operadoras(nome), nota_lote(lotes(codigo_lote))',
      { count: 'exact' },
    )
    .not('status', 'in', `(${STATUS_FORA_DO_AGING.join(',')})`)
    .gt('valor_saldo_cobravel', 0)
    .order('data_vencimento', { ascending: true, nullsFirst: true })
    .limit(LIMITE_LINHAS_AGING);

  query = filtros.operadoraId
    ? query.eq('operadora_id', filtros.operadoraId)
    : query.in('operadora_id', filtros.operadorasMeta);
  // `%`, `_` e `\` digitados viram literais, não curingas do LIKE.
  if (filtros.nota) query = query.ilike('numero_nota', padraoContem(filtros.nota));

  if (incluirSemVencimento && desde) {
    query = query.or(`data_vencimento.is.null,data_vencimento.gte.${desde}`);
  } else {
    if (desde) query = query.gte('data_vencimento', desde);
    if (ate) query = query.lte('data_vencimento', ate);
  }

  const { data, count, error } = await query;
  if (error) throw new Error(error.message);
  return {
    itens: ((data ?? []) as unknown as LinhaAging[]).map(linhaParaItemAging),
    total: count ?? 0,
  };
}

export function useAgingDetalhe(filtros: FiltrosAgingDetalhe) {
  return useQuery({
    queryKey: chavesAgingDetalhe.filtros(filtros),
    queryFn: () => buscarAgingDetalhe(filtros),
  });
}
