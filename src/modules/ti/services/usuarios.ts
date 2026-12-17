// Leituras de usuários e verificação de CPF usadas pelas telas de chamados de TI.

import { supabase } from '../../../lib/supabase';
import type { ContatoSolicitanteTI, UsuarioPerfilTI } from '../types';

/** Lê os perfis necessários para resolver nomes de responsáveis e filtrar a equipe de TI. */
export async function listarUsuariosTI(): Promise<UsuarioPerfilTI[]> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('id, name, department, disabled_at, deleted_at');

  if (error) throw error;
  return (data ?? []) as UsuarioPerfilTI[];
}

/** Lê e-mail e nome do solicitante na hora do envio do aviso (não usa cache para evitar dado obsoleto). */
export async function buscarContatoSolicitanteTI(
  userId: string,
): Promise<ContatoSolicitanteTI | null> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('email, name')
    .eq('id', userId)
    .single();

  if (error || !data) return null;
  return {
    email: (data as { email?: string | null }).email ?? null,
    name: (data as { name?: string | null }).name ?? null,
  };
}

/** Verifica via RPC `cpf_ja_cadastrado` se um CPF (11 dígitos) já possui conta no FlowLab. */
export async function verificarCpfCadastradoTI(digits: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('cpf_ja_cadastrado', { p_cpf: digits });
  if (error) throw error;
  return data === true;
}
