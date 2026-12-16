/**
 * Códigos de requisição que estão na tabela de uma tela da Qualidade.
 *
 * As ações que devolvem o nome do paciente do LIS (PII sob demanda, P10) recebem
 * os códigos do cliente. Sem este filtro, quem tinha canViewQualidade mandava
 * códigos quaisquer e lia o nome de qualquer paciente do LIS (auditoria de
 * segurança de 02/12/2026, S-15). Só passam os códigos que a tela de fato mostra,
 * como buscar-pii-ihq já fazia lendo os códigos do próprio banco.
 *
 * Lê com o cliente do usuário, para respeitar a RLS. Falha fechada: erro na leitura
 * devolve `null`, e o handler não consulta o LIS.
 */
import { getSupabaseUserClient } from '../supabase.js';

export type TabelaComCodigo = 'qa_requisicoes' | 'qa_cortesias';

/** Lotes para o `.in()`: 500 códigos numa só URL passariam do limite do gateway. */
const TAMANHO_LOTE = 100;

export async function codigosNaTabela(
  token: string,
  tabela: TabelaComCodigo,
  codigos: string[],
): Promise<string[] | null> {
  const supabase = getSupabaseUserClient(token);
  const encontrados = new Set<string>();
  for (let i = 0; i < codigos.length; i += TAMANHO_LOTE) {
    const lote = codigos.slice(i, i + TAMANHO_LOTE);
    const { data, error } = await supabase.from(tabela).select('cod_requisicao').in('cod_requisicao', lote);
    if (error) {
      console.error(`[qualidade/escopoCodigos] erro ao ler ${tabela}:`, error.message);
      return null;
    }
    for (const linha of (data ?? []) as { cod_requisicao: string }[]) encontrados.add(linha.cod_requisicao);
  }
  return codigos.filter((c) => encontrados.has(c));
}

export const ERRO_LEITURA_ESCOPO = 'Não foi possível conferir as requisições da tela.';
