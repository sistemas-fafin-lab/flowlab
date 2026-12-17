import type { SupabaseClient } from '@supabase/supabase-js';
import { describeError } from './errors.js';

/**
 * Ids dos cargos (custom_roles) que têm a chave de permissão.
 *
 * `custom_roles.permissions` é jsonb: o filtro vai como JSON (`["…"]`). Um array JS no
 * `.contains` vira o literal de array do Postgres (`{…}`), e o PostgREST responde
 * "invalid input syntax for type json" (.scratch/refactor/issues/38).
 */
export async function idsDeCargosComPermissao(db: SupabaseClient, chave: string): Promise<string[]> {
  const { data, error } = await db.from('custom_roles').select('id').contains('permissions', JSON.stringify([chave]));
  // describeError: o log guarda o code/details do PostgREST (foi o 22P02 que achou este bug).
  if (error) throw new Error(describeError(error));
  return (data ?? []).map((c) => c.id as string);
}
