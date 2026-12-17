// Sugestões do autocomplete de lotes e notas no modal de filtros do Contas a
// Receber, pelo react-query (ADR 0002). O CampoTermos já espera a digitação
// parar (debounce) e pede a lista por uma função; aqui a função passa pelo
// `queryClient.fetchQuery`, então voltar a um termo recém-digitado reaproveita o
// cache em vez de ir ao banco de novo.

import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { padraoContem } from '../utils/buscaLike';
import { normalizarSugestoes } from '../utils/filtrosReceber';

/** Quantas sugestões o campo mostra. */
const LIMITE_SUGESTOES = 8;

/** Os códigos cadastrados mudam pouco: meio minuto evita reconsultar a cada
 *  backspace sem deixar a lista velha por muito tempo. */
const VALIDADE_SUGESTOES_MS = 30_000;

export const chavesSugestoesFiltrosReceber = {
  lotes: (termo: string) => ['faturamento', 'sugestoes-lotes', termo] as const,
  notas: (termo: string) => ['faturamento', 'sugestoes-notas', termo] as const,
};

/** Onde cada campo busca: a tabela e a coluna com o código digitado. */
const ORIGEM = {
  lotes: { tabela: 'lotes', coluna: 'codigo_lote' },
  notas: { tabela: 'notas', coluna: 'numero_nota' },
} as const;

type CampoSugestao = keyof typeof ORIGEM;

/** Valores já cadastrados que contêm o termo, em ordem ascendente, sem vazios nem repetidos. */
export async function buscarSugestoes(campo: CampoSugestao, termo: string): Promise<string[]> {
  const { tabela, coluna } = ORIGEM[campo];
  const { data, error } = await supabase
    .from(tabela)
    .select(coluna)
    .ilike(coluna, padraoContem(termo))
    .order(coluna, { ascending: true })
    .limit(LIMITE_SUGESTOES);
  if (error) throw new Error(error.message);
  return normalizarSugestoes(
    ((data ?? []) as unknown as Record<string, string | null>[]).map((linha) => linha[coluna]),
  );
}

/** Funções estáveis para o `buscarSugestoes` do CampoTermos, com cache por termo.
 *  `fetchQuery` e não `useQuery`: quem decide quando buscar é o debounce do
 *  CampoTermos, que recebe uma função. */
export function useSugestoesFiltrosReceber(): {
  sugerirLotes: (termo: string) => Promise<string[]>;
  sugerirNotas: (termo: string) => Promise<string[]>;
} {
  const queryClient = useQueryClient();

  return useMemo(() => {
    const sugerir = (campo: CampoSugestao) => (termo: string) =>
      queryClient.fetchQuery({
        queryKey: chavesSugestoesFiltrosReceber[campo](termo),
        queryFn: () => buscarSugestoes(campo, termo),
        staleTime: VALIDADE_SUGESTOES_MS,
      });
    return { sugerirLotes: sugerir('lotes'), sugerirNotas: sugerir('notas') };
  }, [queryClient]);
}
