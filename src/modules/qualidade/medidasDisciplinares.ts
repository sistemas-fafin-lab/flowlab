// Medidas disciplinares por departamento, configuração (janela e POPs) e a
// cópia dos POPs do Notion (openspec qualidade-medidas-disciplinares-ia).
// Leitura e cadastro direto nas tabelas (RLS: View lê, Manage escreve);
// a sincronização com o Notion passa por /api/qualidade/pops-sincronizar.

import { supabase } from '../../lib/supabase';
import { chamarQualidadeApi } from './qualidadeApi';
import type { Risco } from './domain/classificacaoEnvolvido.js';

export interface Degrau {
  id: string;
  departamento_id: string;
  nome: string;
  ordem: number;
  descricao: string | null;
  reincidencias_a_partir: number;
  risco_minimo: Risco;
  ativo: boolean;
}

export type DegrauNovo = Omit<Degrau, 'id' | 'ativo'> & { id?: string };

export interface ConfigDepartamento {
  departamento_id: string;
  janela_meses: number;
  pastas_pop: string[];
}

export interface PastaPop {
  pasta_id: string;
  pasta: string;
  total: number;
  /** Última vez que algum POP da pasta foi copiado do Notion. */
  sincronizado_em: string | null;
}

const CHAVE_CRITERIOS = 'ocorrencias.pop_criterios_notion_id';
export const JANELA_PADRAO = 12;

const falha = (oque: string, e: { message: string; code?: string } | null) => {
  if (!e) return;
  if (e.code === '23505') throw new Error('Já existe um degrau ativo com essa ordem neste setor.');
  if (e.code === '42501') throw new Error('Só a Qualidade (Gerenciar Qualidade) pode fazer isso.');
  throw new Error(`${oque}: ${e.message}`);
};

export async function listarDegraus(): Promise<Degrau[]> {
  const { data, error } = await supabase.from('qa_medidas_disciplinares').select('*').order('ordem');
  falha('Falha ao listar as medidas', error);
  return (data ?? []) as Degrau[];
}

export async function salvarDegrau(d: DegrauNovo): Promise<void> {
  const linha = {
    departamento_id: d.departamento_id, nome: d.nome.trim(), ordem: d.ordem, descricao: d.descricao?.trim() || null,
    reincidencias_a_partir: d.reincidencias_a_partir, risco_minimo: d.risco_minimo, atualizado_em: new Date().toISOString(),
  };
  const { error } = d.id
    ? await supabase.from('qa_medidas_disciplinares').update(linha).eq('id', d.id)
    : await supabase.from('qa_medidas_disciplinares').insert(linha);
  falha('Falha ao salvar o degrau', error);
}

/** Nunca apaga: o degrau pode estar em registros; desativado some das novas escolhas. */
export async function desativarDegrau(id: string): Promise<void> {
  const { error } = await supabase.from('qa_medidas_disciplinares').update({ ativo: false, atualizado_em: new Date().toISOString() }).eq('id', id);
  falha('Falha ao remover o degrau', error);
}

export async function listarConfigs(): Promise<ConfigDepartamento[]> {
  const { data, error } = await supabase.from('qa_departamento_config').select('departamento_id, janela_meses, pastas_pop');
  falha('Falha ao ler a configuração', error);
  return (data ?? []) as ConfigDepartamento[];
}

export async function salvarConfig(c: ConfigDepartamento): Promise<void> {
  const { error } = await supabase.from('qa_departamento_config').upsert({ ...c, atualizado_em: new Date().toISOString() });
  falha('Falha ao salvar a configuração', error);
}

export async function listarPastasPop(): Promise<PastaPop[]> {
  const { data, error } = await supabase.from('qa_pops').select('pasta_id, pasta, sincronizado_em').eq('ativo', true);
  falha('Falha ao ler os POPs', error);
  const pastas = new Map<string, PastaPop>();
  for (const p of data ?? []) {
    const atual = pastas.get(p.pasta_id) ?? { pasta_id: p.pasta_id, pasta: p.pasta, total: 0, sincronizado_em: null };
    atual.total++;
    if (!atual.sincronizado_em || p.sincronizado_em > atual.sincronizado_em) atual.sincronizado_em = p.sincronizado_em;
    pastas.set(p.pasta_id, atual);
  }
  return [...pastas.values()].sort((a, b) => a.pasta.localeCompare(b.pasta, 'pt-BR'));
}

/** POPs de uma pasta, para escolher o de critérios. */
export async function listarPopsDaPasta(pastaId: string): Promise<{ notion_page_id: string; titulo: string }[]> {
  const { data, error } = await supabase.from('qa_pops').select('notion_page_id, titulo').eq('pasta_id', pastaId).eq('ativo', true).order('titulo');
  falha('Falha ao ler os POPs', error);
  return data ?? [];
}

export async function lerPopCriterios(): Promise<{ notion_page_id: string; titulo: string; pasta: string; pasta_id: string } | null> {
  const { data, error } = await supabase.from('qa_parametros').select('valor').eq('chave', CHAVE_CRITERIOS).maybeSingle();
  falha('Falha ao ler o POP de critérios', error);
  const id = typeof data?.valor === 'string' ? data.valor : null;
  if (!id) return null;
  const { data: pop } = await supabase.from('qa_pops').select('notion_page_id, titulo, pasta, pasta_id').eq('notion_page_id', id).maybeSingle();
  return pop ?? { notion_page_id: id, titulo: 'POP não encontrado na cópia', pasta: '—', pasta_id: '' };
}

export async function definirPopCriterios(notionPageId: string | null): Promise<void> {
  const { error } = await supabase.from('qa_parametros').update({ valor: notionPageId, atualizado_em: new Date().toISOString() }).eq('chave', CHAVE_CRITERIOS);
  falha('Falha ao salvar o POP de critérios', error);
}

export interface ResultadoSync { concluido: boolean; pendentes: number; baixados: number; desativados: number; total: number }

/** Repete a passada (≈45 s cada) até baixar tudo; `aoProgredir` recebe cada passada. */
export async function sincronizarPops(aoProgredir?: (r: ResultadoSync) => void): Promise<ResultadoSync> {
  let r: ResultadoSync | null = null;
  for (let i = 0; i < 30; i++) {
    r = await chamarQualidadeApi<ResultadoSync>('pops-sincronizar', {}, 'Falha ao sincronizar os POPs.');
    aoProgredir?.(r);
    if (r.concluido) break;
  }
  return r!;
}
