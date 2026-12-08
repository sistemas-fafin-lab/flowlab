// Lista de guias das duas telas: pendentes de qualquer data + Recebido do período, lida no
// Supabase (RLS) em páginas de 1.000 (um mês passa de 4.000 guias). Ao abrir, a cada 60 s e no
// "Atualizar", pede ao servidor a leitura do sistema de Admissão (o servidor limita a uma
// leitura a cada 5 min) e relê a lista.

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import type { EventoGuia, Guia } from '../types';
import { intervaloDoPeriodo, type Periodo } from '../utils/datas';
import { EVENTO_GUIAS_ALTERADAS, sincronizarGuias } from './api';

const PAGINA = 1000;
const ATUALIZAR_MS = 60_000;

export const COLUNAS_GUIA =
  'id, cod_requisicao, paciente_nome, id_fonte_pagadora, fonte_pagadora_nome, id_convenio, convenio_nome, admitida_em, admitida_por_login, admitida_por_nome, origem, status, motivo, conferida_em, conferida_por_nome, tarefa_cod_aplis, tarefa_situacao, data_referencia, created_at';

export async function buscarGuias(periodo: Periodo): Promise<Guia[]> {
  const { inicio, fim } = intervaloDoPeriodo(periodo);
  const filtro = `status.neq.recebido,and(data_referencia.gte.${inicio.toISOString()},data_referencia.lt.${fim.toISOString()})`;
  const todas: Guia[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await supabase
      .from('guias')
      .select(COLUNAS_GUIA)
      .or(filtro)
      .order('data_referencia', { ascending: false })
      .order('id', { ascending: true })
      .range(de, de + PAGINA - 1);
    if (error) throw new Error(error.message);
    todas.push(...((data ?? []) as unknown as Guia[]));
    if (!data || data.length < PAGINA) break;
  }
  return todas;
}

/** Histórico das guias exportadas (planilha "Histórico"), em blocos de 200 ids. */
export async function buscarEventos(ids: string[]): Promise<EventoGuia[]> {
  const eventos: EventoGuia[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const bloco = ids.slice(i, i + 200);
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await supabase
        .from('guia_eventos')
        .select('id, guia_id, tipo, status_anterior, status_novo, motivo, usuario_nome, dados, criado_em')
        .in('guia_id', bloco)
        .order('id', { ascending: true })
        .range(de, de + PAGINA - 1);
      if (error) throw new Error(error.message);
      eventos.push(...((data ?? []) as unknown as EventoGuia[]));
      if (!data || data.length < PAGINA) break;
    }
  }
  return eventos;
}

async function ultimaLeituraAdmissao(): Promise<string | null> {
  const { data } = await supabase.from('guia_importacao_estado').select('ultimo_sucesso_em').eq('fonte', 'admissao').maybeSingle();
  return (data as { ultimo_sucesso_em?: string | null } | null)?.ultimo_sucesso_em ?? null;
}

export function useGuias(periodo: Periodo) {
  const [guias, setGuias] = useState<Guia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimaLeitura, setUltimaLeitura] = useState<string | null>(null);
  const [avisoLeitura, setAvisoLeitura] = useState<string | null>(null);
  const pedido = useRef(0);

  const carregar = useCallback(async (sincronizar: boolean) => {
    const meu = ++pedido.current;
    try {
      if (sincronizar) {
        const r = await sincronizarGuias().catch(() => null);
        if (meu !== pedido.current) return;
        setAvisoLeitura(r?.status === 'erro' ? 'O sistema de Admissão não respondeu; a lista mostra o que já foi importado.' : null);
      }
      const [lista, ultima] = await Promise.all([buscarGuias(periodo), ultimaLeituraAdmissao()]);
      if (meu !== pedido.current) return;
      setGuias(lista);
      setUltimaLeitura(ultima);
      setErro(null);
    } catch (e) {
      if (meu === pedido.current) setErro(e instanceof Error ? e.message : 'Não foi possível carregar as guias.');
    } finally {
      if (meu === pedido.current) setCarregando(false);
    }
  }, [periodo]);

  useEffect(() => {
    setCarregando(true);
    void carregar(true);
    const t = window.setInterval(() => void carregar(true), ATUALIZAR_MS);
    const aoAlterar = () => void carregar(false);
    window.addEventListener(EVENTO_GUIAS_ALTERADAS, aoAlterar);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(EVENTO_GUIAS_ALTERADAS, aoAlterar);
    };
  }, [carregar]);

  /** Troca uma guia da lista pela versão que o servidor devolveu (sem esperar a releitura). */
  const substituir = useCallback((g: Guia) => {
    setGuias((lista) => {
      const i = lista.findIndex((x) => x.id === g.id);
      if (i < 0) return [g, ...lista];
      const nova = [...lista];
      nova[i] = { ...lista[i], ...g };
      return nova;
    });
  }, []);

  return { guias, carregando, erro, ultimaLeitura, avisoLeitura, recarregar: () => carregar(true), substituir };
}

/** Contadores do menu: Aguardando (Faturamento) e Precisam de atenção (consulta). Só contagem, sem linhas. */
export function useContadoresGuias(ativo: boolean, recarregarEm: string): { aguardando: number; atencao: number } {
  const [c, setC] = useState({ aguardando: 0, atencao: 0 });
  useEffect(() => {
    if (!ativo) {
      setC({ aguardando: 0, atencao: 0 });
      return;
    }
    let cancelado = false;
    const contar = async () => {
      const [a, b] = await Promise.all([
        supabase.from('guias').select('id', { count: 'exact', head: true }).eq('status', 'aguardando'),
        supabase.from('guias').select('id', { count: 'exact', head: true }).in('status', ['devolvido', 'nao_recebido']),
      ]);
      // O contador é um aviso: se falhar, o menu só fica sem ele.
      if (!cancelado) setC({ aguardando: a.count ?? 0, atencao: b.count ?? 0 });
    };
    void contar().catch(() => undefined);
    window.addEventListener(EVENTO_GUIAS_ALTERADAS, contar);
    return () => {
      cancelado = true;
      window.removeEventListener(EVENTO_GUIAS_ALTERADAS, contar);
    };
  }, [ativo, recarregarEm]);
  return c;
}

/** Login do apLIS vinculado ao usuário logado (filtro "Só as que eu admiti"). */
export function useLoginAplis(userId: string | undefined): string | null {
  const [login, setLogin] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelado = false;
    supabase
      .from('user_profiles')
      .select('login_aplis')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelado) setLogin((data as { login_aplis?: string | null } | null)?.login_aplis ?? null);
      });
    return () => {
      cancelado = true;
    };
  }, [userId]);
  return login;
}
