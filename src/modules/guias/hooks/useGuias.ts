// Lista de guias das duas telas, lida no Supabase (RLS) em páginas de 1.000 (um mês passa de
// 4.000 guias), já limitada pelas datas de envio e de conferência escolhidas: os contadores
// "enviadas × recebidas" contam o mesmo conjunto. As pendentes enviadas antes do período ficam
// fora e são contadas à parte (aviso na tela). Ao abrir, a cada 60 s e no "Atualizar", pede ao
// servidor a leitura do sistema de Admissão (o servidor limita a uma leitura a cada 5 min).

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import type { EventoGuia, Guia } from '../types';
import { diaLab, intervaloDeDias } from '../utils/datas';
import { EVENTO_GUIAS_ALTERADAS, sincronizarGuias } from './api';

const PAGINA = 1000;
const ATUALIZAR_MS = 60_000;

export const COLUNAS_GUIA =
  'id, cod_requisicao, paciente_nome, id_fonte_pagadora, fonte_pagadora_nome, id_convenio, convenio_nome, admitida_em, admitida_por_login, admitida_por_nome, origem, status, motivo, conferida_em, conferida_por_nome, tarefa_cod_aplis, tarefa_situacao, clinica_nome, setor, envio_id, enviada_em, enviada_por_nome, data_referencia, created_at';

/** Datas dos filtros ('AAAA-MM-DD'; '' = sem limite). */
export interface FiltroDatas {
  envioDe: string;
  envioAte: string;
  confDe: string;
  confAte: string;
}

/** Padrão das telas: enviadas nos últimos 7 dias, qualquer data de conferência. */
export const datasPadrao = (): FiltroDatas => ({ envioDe: diaLab(-6), envioAte: diaLab(0), confDe: '', confAte: '' });

export async function buscarGuias(d: FiltroDatas): Promise<Guia[]> {
  const envio = intervaloDeDias(d.envioDe, d.envioAte);
  const conf = intervaloDeDias(d.confDe, d.confAte);
  const todas: Guia[] = [];
  for (let de = 0; ; de += PAGINA) {
    let q = supabase.from('guias').select(COLUNAS_GUIA);
    if (envio.inicio) q = q.gte('data_referencia', envio.inicio.toISOString());
    if (envio.fim) q = q.lt('data_referencia', envio.fim.toISOString());
    if (conf.inicio) q = q.gte('conferida_em', conf.inicio.toISOString());
    if (conf.fim) q = q.lt('conferida_em', conf.fim.toISOString());
    const { data, error } = await q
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

/** Pendentes (não Recebido) enviadas antes do "De" do envio: ficam fora da lista. */
async function pendentesAntes(d: FiltroDatas): Promise<number> {
  const { inicio } = intervaloDeDias(d.envioDe, '');
  if (!inicio || d.confDe || d.confAte) return 0;
  const { count } = await supabase.from('guias').select('id', { count: 'exact', head: true }).neq('status', 'recebido').lt('data_referencia', inicio.toISOString());
  return count ?? 0;
}

async function ultimaLeituraAdmissao(): Promise<string | null> {
  const { data } = await supabase.from('guia_importacao_estado').select('ultimo_sucesso_em').eq('fonte', 'admissao').maybeSingle();
  return (data as { ultimo_sucesso_em?: string | null } | null)?.ultimo_sucesso_em ?? null;
}

export function useGuias(datas: FiltroDatas) {
  const { envioDe, envioAte, confDe, confAte } = datas;
  const [guias, setGuias] = useState<Guia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimaLeitura, setUltimaLeitura] = useState<string | null>(null);
  const [avisoLeitura, setAvisoLeitura] = useState<string | null>(null);
  const [antes, setAntes] = useState(0);
  const pedido = useRef(0);

  const carregar = useCallback(async (sincronizar: boolean) => {
    const meu = ++pedido.current;
    try {
      if (sincronizar) {
        const r = await sincronizarGuias().catch(() => null);
        if (meu !== pedido.current) return;
        setAvisoLeitura(r?.status === 'erro' ? 'O sistema de Admissão não respondeu; a lista mostra o que já foi importado.' : null);
      }
      const d = { envioDe, envioAte, confDe, confAte };
      const [lista, ultima, nAntes] = await Promise.all([buscarGuias(d), ultimaLeituraAdmissao(), pendentesAntes(d).catch(() => 0)]);
      if (meu !== pedido.current) return;
      setGuias(lista);
      setAntes(nAntes);
      setUltimaLeitura(ultima);
      setErro(null);
    } catch (e) {
      if (meu === pedido.current) setErro(e instanceof Error ? e.message : 'Não foi possível carregar as guias.');
    } finally {
      if (meu === pedido.current) setCarregando(false);
    }
  }, [envioDe, envioAte, confDe, confAte]);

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

  return { guias, carregando, erro, ultimaLeitura, avisoLeitura, pendentesAntes: antes, recarregar: () => carregar(true), substituir };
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
