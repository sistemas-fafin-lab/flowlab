// Importação de ocorrências antigas (openspec qualidade-medidas-disciplinares-ia, D4).
// O front sobe os arquivos para importacoes/<lote>/<item> e cria lote e itens
// (RLS: Manage). Até 15 arquivos a leitura é imediata, um por chamada; acima,
// cada arquivo é preparado e o lote vai à Batch API do Gemini. A revisão
// confirma cada item por qa_oc_confirmar_importacao.

import { supabase } from '../../lib/supabase';
import { chamarQualidadeApi } from './qualidadeApi';
import type { Risco } from './domain/classificacaoEnvolvido.js';

export const LIMITE_IMEDIATO = 15;
export const TAMANHO_MAXIMO = 10 * 1024 * 1024;
const BUCKET = 'qa-ocorrencias-anexos';
export const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MIMES_ACEITOS = ['application/pdf', 'image/png', 'image/jpeg', MIME_DOCX];
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.docx';

export type StatusLote = 'enviado' | 'processando' | 'pronto' | 'concluido' | 'erro';
export type StatusItem = 'pendente' | 'lido' | 'erro' | 'confirmado' | 'descartado';

export interface EnvolvidoExtraido {
  nome: string;
  candidatos: { id: string; nome: string; score: number }[];
  colaborador_id: string | null;
}

/** Leitura da IA (api/_lib/qualidade/leituraOcorrenciaAntiga.ts). */
export interface Extracao {
  titulo: string | null;
  data_fato: string | null;
  registrado_originalmente_por: string | null;
  requisicoes: string[];
  motivo_id: string | null;
  departamento_id: string | null;
  descricao: string | null;
  providencias_imediatas: string | null;
  analise: string | null;
  impactos: string | null;
  classificacao: Risco | null;
  justificativa: string | null;
  medida_epoca: string | null;
  envolvidos: EnvolvidoExtraido[];
  assinado: boolean;
}

export interface ItemImportacao {
  id: string;
  lote_id: string;
  caminho: string;
  nome: string;
  mime: string;
  tamanho: number | null;
  status: StatusItem;
  erro: string | null;
  assinado: boolean | null;
  extraido: Extracao | null;
  item_principal_id: string | null;
  registro_id: string | null;
  criado_em: string;
}

export interface Lote {
  id: string;
  modo: 'imediato' | 'batch';
  status: StatusLote;
  total: number;
  erro: string | null;
  criado_em: string;
  itens: ItemImportacao[];
}

const falha = (oque: string, e: { message: string } | null) => {
  if (e) throw new Error(`${oque}: ${e.message}`);
};

/** Concluído quando nada mais espera revisão (o banco só marca até "pronto"). */
export function statusVisivel(l: Lote): StatusLote {
  if (l.status === 'pronto' && l.itens.length && l.itens.every((i) => i.status === 'confirmado' || i.status === 'descartado')) return 'concluido';
  return l.status;
}

export async function listarLotes(): Promise<Lote[]> {
  const { data, error } = await supabase
    .from('qa_importacao_lotes')
    .select('id, modo, status, total, erro, criado_em, itens:qa_importacao_itens(id, lote_id, caminho, nome, mime, tamanho, status, erro, assinado, extraido, item_principal_id, registro_id, criado_em)')
    .order('criado_em', { ascending: false })
    .limit(30);
  falha('Falha ao listar as importações', error);
  // Lote sem nenhum item vivo (envio descartado ou que não subiu nada) sai da lista.
  return ((data ?? []) as Lote[]).filter((l) => l.itens.some((i) => i.status !== 'descartado')).map((l) => ({ ...l, itens: [...l.itens].sort((a, b) => a.criado_em.localeCompare(b.criado_em) || a.nome.localeCompare(b.nome)) }));
}

/** Recusa formato e tamanho antes de subir; devolve os aceitos e as mensagens dos recusados. */
export function validarArquivos(arquivos: File[]): { aceitos: File[]; recusados: string[] } {
  const aceitos: File[] = [];
  const recusados: string[] = [];
  for (const a of arquivos) {
    if (!MIMES_ACEITOS.includes(a.type)) recusados.push(`${a.name}: formato não aceito (use PDF, JPG, PNG ou DOCX).`);
    else if (a.size > TAMANHO_MAXIMO) recusados.push(`${a.name}: passa de 10 MB.`);
    else aceitos.push(a);
  }
  return { aceitos, recusados };
}

const extensao = (nome: string) => (nome.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? 'bin').toLowerCase();

/** "Failed to fetch" não diz nada a quem lê: o fetch caiu sem resposta (rede, ou o navegador não leu o arquivo). */
export const motivoDaFalha = (e: unknown) => {
  const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? 'sem resposta do servidor (conexão caiu ou o arquivo não pôde ser lido)' : m;
};

/** Uma nova tentativa depois de 1 s: quedas de rede isoladas não derrubam o envio inteiro. */
async function comNovaTentativa<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
    return fn();
  }
}

/** SHA-256 em hex: o mesmo arquivo, com qualquer nome, tem a mesma impressão. */
export async function hashDoArquivo(arquivo: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await arquivo.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashesJaImportados(hashes: string[]): Promise<Set<string>> {
  const achados = new Set<string>();
  for (let i = 0; i < hashes.length; i += 100) {
    const { data, error } = await supabase.from('qa_importacao_itens').select('hash').in('hash', hashes.slice(i, i + 100)).neq('status', 'descartado');
    falha('Falha ao conferir arquivos já importados', error);
    for (const r of data ?? []) achados.add(r.hash as string);
  }
  return achados;
}

export interface EnvioDoLote {
  lote: { loteId: string; itens: string[]; modo: Lote['modo'] } | null;
  /** Nomes dos arquivos que já estão em outra importação (ou repetidos na seleção). */
  jaImportados: string[];
  /** Arquivos que não subiram; os outros seguem. */
  falhas: { nome: string; motivo: string }[];
}

/**
 * Cria o lote, registra os itens e sobe os arquivos. Pula o que já foi importado
 * (hash) e segue quando um arquivo falha: ele vira item descartado com o motivo.
 */
export async function criarLote(arquivos: File[], aoProgredir?: (feitos: number) => void): Promise<EnvioDoLote> {
  const falhas: EnvioDoLote['falhas'] = [];
  const lidos: { arquivo: File; hash: string }[] = [];
  for (const arquivo of arquivos) {
    try {
      lidos.push({ arquivo, hash: await hashDoArquivo(arquivo) });
    } catch {
      falhas.push({ nome: arquivo.name, motivo: 'o navegador não conseguiu ler o arquivo (aberto em outro programa ou só na nuvem?)' });
    }
  }
  const existentes = await hashesJaImportados(lidos.map((l) => l.hash));
  const jaImportados: string[] = [];
  const novos: typeof lidos = [];
  for (const l of lidos) {
    if (existentes.has(l.hash)) jaImportados.push(l.arquivo.name);
    else novos.push(l);
    existentes.add(l.hash); // repetido dentro da própria seleção
  }
  if (!novos.length) return { lote: null, jaImportados, falhas };

  const loteId = crypto.randomUUID();
  const modo: Lote['modo'] = novos.length > LIMITE_IMEDIATO ? 'batch' : 'imediato';
  const { error } = await supabase.from('qa_importacao_lotes').insert({ id: loteId, modo, total: novos.length });
  falha('Falha ao criar a importação', error);

  const itens: string[] = [];
  for (const { arquivo, hash } of novos) {
    const id = crypto.randomUUID();
    const caminho = `importacoes/${loteId}/${id}.${extensao(arquivo.name)}`;
    // Item antes do arquivo: o índice único do hash barra a corrida entre dois envios.
    const { error: eItem } = await supabase.from('qa_importacao_itens')
      .insert({ id, lote_id: loteId, caminho, nome: arquivo.name, mime: arquivo.type, tamanho: arquivo.size, hash });
    if (eItem) {
      if (eItem.code === '23505') jaImportados.push(arquivo.name);
      else falhas.push({ nome: arquivo.name, motivo: eItem.message });
      continue;
    }
    try {
      await comNovaTentativa(async () => {
        const { error: eUp } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
        if (eUp) throw eUp;
      });
      itens.push(id);
      aoProgredir?.(itens.length);
    } catch (e) {
      falhas.push({ nome: arquivo.name, motivo: motivoDaFalha(e) });
      // Descartado libera o hash: o arquivo pode ser enviado de novo.
      await supabase.from('qa_importacao_itens').update({ status: 'descartado', erro: `Não subiu: ${motivoDaFalha(e)}` }).eq('id', id);
    }
  }
  if (itens.length !== novos.length) {
    await supabase.from('qa_importacao_lotes')
      .update(itens.length ? { total: itens.length } : { status: 'erro', erro: 'Nenhum arquivo foi enviado.' }).eq('id', loteId);
  }
  return { lote: itens.length ? { loteId, itens, modo } : null, jaImportados, falhas };
}

/** Envio em lote que parou antes de ir à IA (aba fechada, queda de rede). */
export const envioIncompleto = (l: Lote) => l.modo === 'batch' && l.status === 'enviado';

/** Retoma o preparo e o envio à IA dos itens que já subiram. */
export const continuarEnvio = (l: Lote, aoProgredir?: Parameters<typeof processarLote>[1]) =>
  processarLote({ loteId: l.id, modo: 'batch', itens: l.itens.filter((i) => i.status === 'pendente').map((i) => i.id) }, aoProgredir);

/** Apaga os arquivos e descarta os itens de um envio incompleto. */
export async function descartarLote(l: Lote): Promise<void> {
  const caminhos = l.itens.filter((i) => i.status !== 'confirmado').map((i) => i.caminho);
  for (let i = 0; i < caminhos.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(caminhos.slice(i, i + 100));
    falha('Falha ao apagar os arquivos', error);
  }
  const { error } = await supabase.from('qa_importacao_itens')
    .update({ status: 'descartado', atualizado_em: new Date().toISOString() }).eq('lote_id', l.id).neq('status', 'confirmado');
  falha('Falha ao descartar os arquivos', error);
  const { error: eLote } = await supabase.from('qa_importacao_lotes')
    .update({ status: 'erro', erro: 'Envio descartado.', atualizado_em: new Date().toISOString() }).eq('id', l.id);
  falha('Falha ao descartar o envio', eLote);
}

export const lerItem = (itemId: string) =>
  chamarQualidadeApi<{ status: StatusItem }>('importacao-ler-item', { itemId }, 'Falha ao ler o arquivo.');

/** Lê os arquivos (≤ 15) ou prepara e envia o lote à Batch API (> 15). */
export async function processarLote(
  lote: { loteId: string; itens: string[]; modo: Lote['modo'] },
  aoProgredir?: (feitos: number, etapa: 'lendo' | 'preparando' | 'enviando') => void,
): Promise<void> {
  if (lote.modo === 'imediato') {
    for (const [i, id] of lote.itens.entries()) {
      // A falha de um arquivo fica no item (status erro); os outros seguem.
      await lerItem(id).catch(() => undefined);
      aoProgredir?.(i + 1, 'lendo');
    }
    return;
  }
  for (const [i, id] of lote.itens.entries()) {
    await comNovaTentativa(() => chamarQualidadeApi('importacao-preparar-item', { itemId: id }, 'Falha ao preparar o arquivo.'));
    aoProgredir?.(i + 1, 'preparando');
  }
  aoProgredir?.(lote.itens.length, 'enviando');
  await chamarQualidadeApi('importacao-criar-batch', { loteId: lote.loteId }, 'Falha ao enviar o lote à IA.');
}

export const consultarLotes = () =>
  chamarQualidadeApi<{ lotes: { id: string; status: string }[] }>('importacao-consultar-batches', {}, 'Falha ao consultar os lotes.');

export async function descartarItem(id: string): Promise<void> {
  const { error } = await supabase.from('qa_importacao_itens').update({ status: 'descartado', item_principal_id: null, atualizado_em: new Date().toISOString() }).eq('id', id);
  falha('Falha ao descartar', error);
  // Os juntados a este voltam para a fila, em vez de ficarem presos a um principal descartado.
  const { error: eFilhos } = await supabase.from('qa_importacao_itens').update({ item_principal_id: null }).eq('item_principal_id', id);
  falha('Falha ao separar os arquivos juntados', eFilhos);
}

/** O item `complementar` passa a ser anexo do `principal` ao confirmar. */
export async function juntarItens(principalId: string, complementarId: string | null, desfazerId?: string): Promise<void> {
  if (desfazerId) {
    const { error } = await supabase.from('qa_importacao_itens').update({ item_principal_id: null }).eq('id', desfazerId);
    falha('Falha ao separar', error);
  }
  if (complementarId) {
    const { error } = await supabase.from('qa_importacao_itens').update({ item_principal_id: principalId }).eq('id', complementarId);
    falha('Falha ao juntar', error);
  }
}

export async function urlDoArquivo(caminho: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 600);
  falha('Falha ao abrir o arquivo', error);
  return data!.signedUrl;
}

export async function possiveisDuplicatas(p: { data: string; requisicoes: string; colaboradores: string[]; motivo: string | null }) {
  const { data, error } = await supabase.rpc('qa_oc_possiveis_duplicatas', {
    p_data: p.data, p_requisicoes: p.requisicoes, p_colaboradores: p.colaboradores, p_motivo: p.motivo,
  });
  falha('Falha ao procurar duplicatas', error);
  return (data ?? []) as { id: string; numero: string; origem: string }[];
}

export interface EnvolvidoConfirmado {
  colaborador_id: string;
  classificacao: Risco | '';
  medida_id: string;
  medida_outra: string;
  justificativa: string;
}

export interface DadosConfirmacao {
  data_fato: string;
  unidade: string;
  motivo_id: string;
  departamento_id: string;
  cod_requisicao: string;
  registrado_originalmente_por: string;
  descricao: string;
  providencias_imediatas: string;
  analise: string;
  impactos: string;
  assinado: boolean;
  envolvidos: EnvolvidoConfirmado[];
}

export async function confirmarItem(itemId: string, dados: DadosConfirmacao): Promise<string> {
  const { data, error } = await supabase.rpc('qa_oc_confirmar_importacao', { p_item_id: itemId, p_dados: dados });
  falha('Não foi possível confirmar', error);
  return data as string;
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Casa a medida escrita no documento ("Advertência") com um degrau da escada ("Advertência escrita"). */
export function degrauDaMedida<T extends { id: string; nome: string }>(texto: string | null, degraus: T[]): T | null {
  if (!texto) return null;
  const t = normalizar(texto);
  return (
    degraus.find((d) => normalizar(d.nome) === t) ??
    degraus.find((d) => normalizar(d.nome).startsWith(t) || t.startsWith(normalizar(d.nome))) ??
    degraus.find((d) => normalizar(d.nome).split(/\s+/)[0] === t.split(/\s+/)[0]) ??
    null
  );
}
