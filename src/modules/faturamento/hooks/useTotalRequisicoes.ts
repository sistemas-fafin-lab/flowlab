import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardReceberFiltros } from '../types';
import { chamarLegadoApi } from './legado/api';

// Card "Total das requisições" do Dashboard (/api/faturamento/dashboard-total-requisicoes):
// ValorLiquido de todas as requisições solicitadas no período, com ou sem lote e NF.
// Hook à parte para uma falha do apLIS não derrubar os outros cards. Só período e
// operadora: lote e nota não se aplicam.

const MENSAGEM_PADRAO = 'Não foi possível calcular o total das requisições.';

/** Separador das operadoras nas deps do efeito (mesmo de useCardsGlosaSaldo). */
const SEP = '\u0001';

export interface TotalRequisicoes {
  valor: number;
  valorEmLote: number;
  qtdRequisicoes: number;
  dadoAte: string | null;
}

interface RespostaTotal {
  success?: boolean;
  error?: string;
  total?: TotalRequisicoes;
}

export interface EstadoTotalRequisicoes {
  total: TotalRequisicoes | null;
  loading: boolean;
  erro: string | null;
  recarregar: () => void;
}

export function useTotalRequisicoes(filtros: DashboardReceberFiltros): EstadoTotalRequisicoes {
  const [total, setTotal] = useState<TotalRequisicoes | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const { desde, ate } = filtros;
  const operadoraIds = filtros.operadoraIds.join(SEP);
  // Descarta resposta de um filtro já trocado.
  const buscaAtual = useRef(0);

  const carregar = useCallback(async () => {
    const busca = ++buscaAtual.current;
    setLoading(true);
    setErro(null);
    try {
      const params = new URLSearchParams({ desde, ate });
      if (operadoraIds !== '') for (const id of operadoraIds.split(SEP)) params.append('operadoraId', id);
      const body = await chamarLegadoApi<RespostaTotal>('dashboard-total-requisicoes', params, MENSAGEM_PADRAO);
      if (busca !== buscaAtual.current) return;
      setTotal(body.total ?? null);
    } catch (e) {
      if (busca !== buscaAtual.current) return;
      setTotal(null);
      setErro(e instanceof Error ? e.message : MENSAGEM_PADRAO);
    } finally {
      if (busca === buscaAtual.current) setLoading(false);
    }
  }, [desde, ate, operadoraIds]);

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { buscaAtual.current++; };
  }, [carregar]);

  return { total, loading, erro, recarregar: carregar };
}
