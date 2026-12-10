// api/_lib/guias/autorizacao.ts
// Autorização das ações /api/faturamento/guias-*. Diferente de autorizarFaturamento, devolve
// quem é o operador: as RPCs guia_* rodam com o service role (auth.uid() nulo) e recebem o
// usuário por parâmetro, então o handler precisa do id e do nome de quem chamou.

import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../supabase.js';

export type ChaveGuias = 'canConferirGuias' | 'canViewSituacaoGuias' | 'canGerenciarGuias' | 'canEnviarGuias' | 'canSupervisionarGuias';

export interface OperadorGuias {
  id: string;
  nome: string;
  permissoes: string[];
}

export type ResultadoAutorizacao =
  | { ok: true; operador: OperadorGuias }
  | { ok: false; status: number; payload: { success: false; error: string } };

const negar = (status: number, error: string): ResultadoAutorizacao => ({ ok: false, status, payload: { success: false, error } });

/** O operador tem alguma das `chaves`? Sessão pelo JWT do header `Authorization: Bearer`. */
export async function autorizarGuias(
  token: string | null,
  chaves: ChaveGuias[],
  cliente: SupabaseClient = getSupabaseAdminClient(),
): Promise<ResultadoAutorizacao> {
  if (!token) return negar(401, 'Token de autenticação ausente.');

  const { data: caller, error: callerErr } = await cliente.auth.getUser(token);
  if (callerErr || !caller?.user) return negar(401, 'Sessão inválida ou expirada.');

  const { data: perfil } = await cliente
    .from('user_profiles')
    .select('name, email, deleted_at, disabled_at, custom_roles(permissions)')
    .eq('id', caller.user.id)
    .single();

  const p = perfil as {
    name?: string | null;
    email?: string | null;
    deleted_at?: string | null;
    disabled_at?: string | null;
    custom_roles?: { permissions?: string[] } | null;
  } | null;
  if (!p || p.deleted_at || p.disabled_at) return negar(403, 'Usuário sem acesso.');

  const permissoes = p.custom_roles?.permissions ?? [];
  if (!chaves.some((c) => permissoes.includes(c))) return negar(403, 'Sem permissão para esta ação da Situação de Guias.');

  return {
    ok: true,
    operador: { id: caller.user.id, nome: (p.name ?? '').trim() || p.email || 'Usuário', permissoes },
  };
}
