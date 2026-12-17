// Configuração da Situação de Guias pelo react-query (ADR 0002): fontes pagadoras
// excluídas (`guia_fontes_excluidas`) e motivos sugeridos (`guia_motivos_sugeridos`).
// Criar, ativar/desativar ou excluir um motivo invalida o prefixo ['guias', 'motivos-sugeridos'],
// atualizando ConfigGuiasModal e MotivoDialog juntos sem recarregar a página.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import type { FonteExcluida, MotivoSugerido } from '../types';

export const chavesConfigGuias = {
  fontesExcluidas: ['guias', 'fontes-excluidas'] as const,
  motivosSugeridos: ['guias', 'motivos-sugeridos'] as const,
  motivosSugeridosTodos: ['guias', 'motivos-sugeridos', 'todos'] as const,
  motivosSugeridosAtivos: ['guias', 'motivos-sugeridos', 'ativos'] as const,
};

export interface SalvarFonteExcluidaEntrada extends FonteExcluida {
  updated_by: string | null;
}

export interface InserirMotivoSugeridoEntrada {
  texto: string;
  ordem: number;
}

export interface AlterarAtivoMotivoEntrada {
  id: number;
  ativo: boolean;
}

async function listarFontesExcluidas(): Promise<FonteExcluida[]> {
  const { data, error } = await supabase
    .from('guia_fontes_excluidas')
    .select('id_fonte_pagadora, nome')
    .order('nome', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as FonteExcluida[];
}

async function salvarFonteExcluida(entrada: SalvarFonteExcluidaEntrada): Promise<void> {
  const { error } = await supabase.from('guia_fontes_excluidas').upsert({
    id_fonte_pagadora: entrada.id_fonte_pagadora,
    nome: entrada.nome,
    updated_at: new Date().toISOString(),
    updated_by: entrada.updated_by,
  });
  if (error) throw new Error(error.message);
}

async function excluirFonteExcluida(idFontePagadora: number): Promise<void> {
  const { error } = await supabase
    .from('guia_fontes_excluidas')
    .delete()
    .eq('id_fonte_pagadora', idFontePagadora);
  if (error) throw new Error(error.message);
}

async function listarMotivosSugeridos(): Promise<MotivoSugerido[]> {
  const { data, error } = await supabase
    .from('guia_motivos_sugeridos')
    .select('id, texto, ordem, ativo')
    .order('ordem', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as MotivoSugerido[];
}

async function listarMotivosSugeridosAtivos(): Promise<string[]> {
  const { data, error } = await supabase
    .from('guia_motivos_sugeridos')
    .select('texto')
    .eq('ativo', true)
    .order('ordem', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { texto: string }[]).map((m) => m.texto);
}

async function inserirMotivoSugerido(entrada: InserirMotivoSugeridoEntrada): Promise<void> {
  const { error } = await supabase
    .from('guia_motivos_sugeridos')
    .insert({ texto: entrada.texto, ordem: entrada.ordem });
  if (error) throw new Error(error.message);
}

async function alterarAtivoMotivoSugerido(entrada: AlterarAtivoMotivoEntrada): Promise<void> {
  const { error } = await supabase
    .from('guia_motivos_sugeridos')
    .update({ ativo: entrada.ativo, updated_at: new Date().toISOString() })
    .eq('id', entrada.id);
  if (error) throw new Error(error.message);
}

async function excluirMotivoSugerido(id: number): Promise<void> {
  const { error } = await supabase.from('guia_motivos_sugeridos').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export function useFontesExcluidas() {
  return useQuery({
    queryKey: chavesConfigGuias.fontesExcluidas,
    queryFn: listarFontesExcluidas,
  });
}

export function useSalvarFonteExcluida() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarFonteExcluida,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesConfigGuias.fontesExcluidas }),
  });
}

export function useExcluirFonteExcluida() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: excluirFonteExcluida,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesConfigGuias.fontesExcluidas }),
  });
}

/** Todos os motivos sugeridos (ativos e inativos), para a tela de configuração. */
export function useMotivosSugeridos() {
  return useQuery({
    queryKey: chavesConfigGuias.motivosSugeridosTodos,
    queryFn: listarMotivosSugeridos,
  });
}

/** Apenas os textos dos motivos ativos, para o diálogo de devolução / não recebido. */
export function useMotivosSugeridosAtivos() {
  return useQuery({
    queryKey: chavesConfigGuias.motivosSugeridosAtivos,
    queryFn: listarMotivosSugeridosAtivos,
  });
}

function useGravarMotivoSugerido<T>(gravar: (entrada: T) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: gravar,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesConfigGuias.motivosSugeridos }),
  });
}

export function useInserirMotivoSugerido() {
  return useGravarMotivoSugerido(inserirMotivoSugerido);
}

export function useAlterarAtivoMotivoSugerido() {
  return useGravarMotivoSugerido(alterarAtivoMotivoSugerido);
}

export function useExcluirMotivoSugerido() {
  return useGravarMotivoSugerido(excluirMotivoSugerido);
}
