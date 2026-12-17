// Leituras e gravações de níveis de alçada (`approval_level_config`) e alçadas por
// usuário (`user_approval_limits_with_details` / `user_approval_limits`).

import { supabase } from '../../../lib/supabase';
import { calcularLimiteEfetivo, normalizarValorAlcada, type AlcadaEfetiva, type EntradaAlcada } from '../domain/alcada';

export interface NivelAlcada {
  id: string;
  level: string;
  label: string;
  maxAmount: number;
  description: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
}

export interface AlcadaUsuario {
  userId: string;
  approvalLevel: string;
  customMaxAmount: number | null;
  effectiveMaxAmount: number;
  canApprove: boolean;
  ilimitado: boolean;
}

export interface DadosAlcadaUsuario {
  approvalLevel: string;
  customMaxAmount: number | null;
  canApprove: boolean;
}

interface LinhaNivelAlcada {
  id: string;
  level: string;
  label: string;
  max_amount: number | string;
  description: string | null;
  color: string | null;
  display_order: number;
  is_active: boolean | null;
}

interface LinhaAlcadaView {
  user_id: string;
  approval_level: string | null;
  level_max_amount: number | string | null;
  custom_max_amount: number | string | null;
  effective_max_amount: number | string | null;
  can_approve: boolean | null;
}

const entradaDaLinha = (linha: Omit<LinhaAlcadaView, 'user_id'>): EntradaAlcada => ({
  approvalLevel: linha.approval_level,
  customMaxAmount: linha.custom_max_amount,
  levelMaxAmount: linha.level_max_amount,
  effectiveMaxAmount: linha.effective_max_amount,
  canApprove: linha.can_approve,
});

/** Lista níveis de alçada ordenados por `display_order`. */
export async function listarNiveisDeAlcada(): Promise<NivelAlcada[]> {
  const { data, error } = await supabase
    .from('approval_level_config')
    .select('*')
    .order('display_order', { ascending: true });

  if (error) throw error;

  return ((data ?? []) as LinhaNivelAlcada[]).map((level) => ({
    id: level.id,
    level: level.level,
    label: level.label,
    maxAmount: parseFloat(String(level.max_amount)),
    description: level.description ?? '',
    color: level.color ?? 'blue',
    displayOrder: level.display_order,
    isActive: level.is_active ?? true,
  }));
}

/** Atualiza cada nível de alçada (`label`, `max_amount`, `description`). */
export async function salvarNiveisDeAlcada(
  niveis: readonly Pick<NivelAlcada, 'id' | 'label' | 'maxAmount' | 'description'>[],
): Promise<void> {
  for (const nivel of niveis) {
    const { error } = await supabase
      .from('approval_level_config')
      .update({
        label: nivel.label,
        max_amount: nivel.maxAmount,
        description: nivel.description,
      })
      .eq('id', nivel.id);

    if (error) throw error;
  }
}

/**
 * Lê as alçadas dos usuários direto da view `user_approval_limits_with_details`
 * (sem caminho alternativo na tabela) e calcula o limite efetivo pela regra pura
 * `calcularLimiteEfetivo`.
 */
export async function listarAlcadasDosUsuarios(): Promise<Record<string, AlcadaUsuario>> {
  const { data, error } = await supabase
    .from('user_approval_limits_with_details')
    .select('user_id, approval_level, level_max_amount, custom_max_amount, effective_max_amount, can_approve');

  if (error) throw error;

  const mapa: Record<string, AlcadaUsuario> = {};
  for (const linha of (data ?? []) as LinhaAlcadaView[]) {
    const efetiva = calcularLimiteEfetivo(entradaDaLinha(linha));

    mapa[linha.user_id] = {
      userId: linha.user_id,
      approvalLevel: efetiva.approvalLevel,
      customMaxAmount: normalizarValorAlcada(linha.custom_max_amount),
      effectiveMaxAmount: efetiva.maxAmount,
      canApprove: efetiva.canApprove,
      ilimitado: efetiva.ilimitado,
    };
  }

  return mapa;
}

/**
 * Alçada efetiva de um usuário, lida da view `user_approval_limits_with_details`. Sem linha,
 * não aprova (`calcularLimiteEfetivo(null)`). Erro da consulta é lançado.
 */
export async function buscarAlcadaDoUsuario(userId: string): Promise<AlcadaEfetiva> {
  const { data, error } = await supabase
    .from('user_approval_limits_with_details')
    .select('approval_level, level_max_amount, custom_max_amount, effective_max_amount, can_approve')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;

  const linha = data as Omit<LinhaAlcadaView, 'user_id'> | null;
  return calcularLimiteEfetivo(linha && entradaDaLinha(linha));
}

/**
 * Faz upsert da alçada de um usuário em `user_approval_limits`.
 * Erro continua registrado apenas no console, sem interromper o salvamento da edição.
 */
export async function salvarAlcadaDoUsuario(
  userId: string,
  alcada: DadosAlcadaUsuario,
): Promise<void> {
  const { error } = await supabase
    .from('user_approval_limits')
    .upsert(
      {
        user_id: userId,
        approval_level: alcada.approvalLevel,
        custom_max_amount: alcada.customMaxAmount,
        can_approve: alcada.canApprove,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );

  if (error) {
    console.error('Erro ao salvar alçada:', error);
  }
}
