/**
 * A requisição está na foto de Glosas e Recursos (glosa_recurso_requisicoes)?
 *
 * As rotas que entregam dados do legado a partir de um id vindo do cliente (as
 * imagens digitalizadas, por exemplo) limitam o alcance às requisições que a tela
 * mostra, como o card de detalhe já faz. Sem isso, a permissão da tela abria o
 * legado inteiro por id sequencial (auditoria de segurança de 02/12/2026, S-12).
 *
 * Lê com o cliente do usuário, para respeitar a RLS da foto. Falha fechada: erro na
 * leitura não libera nada.
 */
import { getSupabaseUserClient } from '../supabase.js';

export type ResultadoFotoGlosas = 'na_foto' | 'fora_da_foto' | 'erro';

export async function requisicaoNaFotoDeGlosas(token: string, idRequisicao: number): Promise<ResultadoFotoGlosas> {
  const { data, error } = await getSupabaseUserClient(token)
    .from('glosa_recurso_requisicoes')
    .select('id_requisicao')
    .eq('id_requisicao', idRequisicao)
    .maybeSingle();
  if (error) {
    console.error('[faturamento/fotoGlosas] Supabase:', error.message);
    return 'erro';
  }
  return data ? 'na_foto' : 'fora_da_foto';
}

export const ERRO_LEITURA_FOTO = 'Não foi possível conferir a requisição em Glosas e Recursos.';
export const FORA_DA_FOTO = 'Requisição não encontrada na foto de glosas e recursos.';
