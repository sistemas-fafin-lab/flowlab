// api/_lib/aplisSite/usuarioAuditoria.ts
// Rastro e trava da criação de usuário no apLIS (tabela public.aplis_usuario_criacao).
// Uma linha por tentativa, sem a senha. O índice único parcial da migration 20261201120000 é a trava:
// enquanto houver PENDENTE, CRIADO ou INCERTO para o login, nova tentativa é recusada.

import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../supabase.js';

export type Resultado = 'PENDENTE' | 'CRIADO' | 'RECUSADO_SITE' | 'INCERTO' | 'NAO_ENVIADO';
/** Por que um login não pode ser enviado de novo. */
export type Bloqueio = 'CRIADO' | 'INCERTO' | 'PENDENTE';

const TABELA = 'aplis_usuario_criacao';
const BLOQUEIAM: Bloqueio[] = ['CRIADO', 'INCERTO', 'PENDENTE'];
const UNIQUE_VIOLATION = '23505';

/** Este login já teve uma tentativa que criou o usuário, pode tê-lo criado ou ainda está em andamento. */
export class TentativaAnterior extends Error {}
/** Não foi possível gravar ou ler o rastro: nada é enviado ao site sem ele. */
export class AuditoriaIndisponivel extends Error {}

export interface BaseTentativa {
  userId: string;
  loginAplis: string;
  modeloLogin: string;
  idModelo: number;
  grupos: number;
  funcionalidades: number;
  setores: number;
}

/** Por que este login não pode ser enviado de novo: CRIADO, INCERTO ou PENDENTE; null se pode. */
export async function tentativaAnterior(
  login: string,
  cliente: SupabaseClient = getSupabaseAdminClient(),
): Promise<Bloqueio | null> {
  const { data, error } = await cliente.from(TABELA).select('resultado').eq('login_aplis', login).in('resultado', BLOQUEIAM).limit(1);
  if (error) throw new AuditoriaIndisponivel(error.message);
  const resultado = (data?.[0] as { resultado?: Bloqueio } | undefined)?.resultado;
  return resultado ?? null;
}

/**
 * Passo obrigatório ANTES de falar com o site: grava `PENDENTE`. Duas chamadas com o mesmo login, mesmo em instâncias
 * diferentes: só uma passa (índice único). Sem auditoria gravável, nada é enviado.
 */
export async function reservar(
  base: BaseTentativa,
  cliente: SupabaseClient = getSupabaseAdminClient(),
): Promise<{ id: number }> {
  const { data, error } = await cliente
    .from(TABELA)
    .insert({
      user_id: base.userId,
      login_aplis: base.loginAplis,
      modelo_login: base.modeloLogin,
      id_modelo: base.idModelo,
      resultado: 'PENDENTE',
      grupos: base.grupos,
      funcionalidades: base.funcionalidades,
      setores: base.setores,
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) throw new TentativaAnterior(base.loginAplis);
    throw new AuditoriaIndisponivel(error.message);
  }
  return { id: Number((data as { id: number | string }).id) };
}

/**
 * Desfecho depois do envio. Se a escrita falhar, o PENDENTE já gravado segue bloqueando o login (lado seguro) e o
 * resultado real, que já existe no site, não pode virar erro que convide a repetir: só registra no log do servidor.
 */
export async function registrarDesfecho(
  id: number,
  resultado: Exclude<Resultado, 'PENDENTE'>,
  extras: { idUsuarioAplis?: number | null; mensagem?: string } = {},
  cliente: SupabaseClient = getSupabaseAdminClient(),
): Promise<void> {
  try {
    const { error } = await cliente
      .from(TABELA)
      .update({
        resultado,
        id_usuario_aplis: extras.idUsuarioAplis ?? null,
        mensagem: (extras.mensagem ?? '').slice(0, 500) || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) console.error(`[aplis/usuario] falha ao registrar o desfecho ${resultado} (linha ${id}):`, error.message);
  } catch (err) {
    console.error(`[aplis/usuario] falha ao registrar o desfecho ${resultado} (linha ${id}):`, err instanceof Error ? err.message : err);
  }
}
