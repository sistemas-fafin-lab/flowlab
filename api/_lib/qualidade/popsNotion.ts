/**
 * Cópia dos POPs do Notion para qa_pops (design D5).
 *
 * Estrutura conferida em 16/12/2026: a página raiz "Procedimentos Operacionais
 * Padrão (POPs)" tem subpáginas-pasta (Histologia, Triagem, ...) e cada pasta
 * tem as páginas de POP. A busca do Notion lista todas as páginas
 * compartilhadas com a integração, com a data da última edição e o pai, em
 * poucas chamadas; só o conteúdo das páginas alteradas é baixado.
 * Retomável: cada chamada trabalha até o prazo e devolve o que falta.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** O que usamos do cliente do Notion (@notionhq/client), para testar sem rede. */
export interface ClienteNotion {
  search(args: { filter: { property: 'object'; value: 'page' }; start_cursor?: string; page_size?: number }): Promise<{
    results: unknown[]; has_more: boolean; next_cursor: string | null;
  }>;
  blocks: {
    children: {
      list(args: { block_id: string; start_cursor?: string; page_size?: number }): Promise<{
        results: unknown[]; has_more: boolean; next_cursor: string | null;
      }>;
    };
  };
}

export interface PaginaNotion { id: string; titulo: string; paiId: string | null; editadoEm: string; url: string | null }
export interface PopRemoto { notion_page_id: string; pasta_id: string; pasta: string; titulo: string; url: string | null; notion_editado_em: string }

const semHifen = (id: string) => id.replace(/-/g, '');

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === 'object';
const textoRico = (v: unknown): string =>
  Array.isArray(v) ? v.map((t) => (ehObj(t) && typeof t.plain_text === 'string' ? t.plain_text : '')).join('') : '';

/** Página da busca → título, pai, data. Páginas na lixeira ficam de fora. */
export function lerPagina(bruto: unknown): PaginaNotion | null {
  if (!ehObj(bruto) || bruto.object !== 'page' || bruto.in_trash === true || bruto.archived === true) return null;
  const props = ehObj(bruto.properties) ? bruto.properties : {};
  const prop = Object.values(props).find((p) => ehObj(p) && p.type === 'title') as Obj | undefined;
  const pai = ehObj(bruto.parent) && bruto.parent.type === 'page_id' ? String(bruto.parent.page_id) : null;
  return {
    id: semHifen(String(bruto.id)),
    titulo: textoRico(prop?.title).trim() || 'Sem título',
    paiId: pai ? semHifen(pai) : null,
    editadoEm: String(bruto.last_edited_time ?? ''),
    url: typeof bruto.url === 'string' ? bruto.url : null,
  };
}

/**
 * Pastas = filhas diretas da raiz; POP = qualquer página abaixo de uma pasta
 * (a pasta é o ancestral filho da raiz). Fora da raiz: ignorada.
 */
export function montarPops(paginas: PaginaNotion[], raizId: string): PopRemoto[] {
  const raiz = semHifen(raizId);
  const porId = new Map(paginas.map((p) => [p.id, p]));
  const pastaDe = (p: PaginaNotion): PaginaNotion | null => {
    let atual = p;
    for (let i = 0; i < 20 && atual.paiId; i++) {
      if (atual.paiId === raiz) return atual;
      const pai = porId.get(atual.paiId);
      if (!pai) return null;
      atual = pai;
    }
    return null;
  };
  const pops: PopRemoto[] = [];
  for (const p of paginas) {
    if (p.paiId === raiz || p.id === raiz) continue; // a pasta em si não é POP
    const pasta = pastaDe(p);
    if (!pasta) continue;
    pops.push({ notion_page_id: p.id, pasta_id: pasta.id, pasta: pasta.titulo, titulo: p.titulo, url: p.url, notion_editado_em: p.editadoEm });
  }
  return pops;
}

const PREFIXO: Record<string, string> = {
  heading_1: '# ', heading_2: '## ', heading_3: '### ', bulleted_list_item: '- ', numbered_list_item: '1. ',
  quote: '> ', callout: '> ', toggle: '',
};

/** Blocos → texto markdown simples. `filhos` traz os blocos aninhados já baixados. */
export function blocosParaTexto(blocos: unknown[], filhos: Map<string, unknown[]> = new Map(), nivel = 0): string {
  const linhas: string[] = [];
  const recuo = '  '.repeat(nivel);
  for (const b of blocos) {
    if (!ehObj(b) || typeof b.type !== 'string') continue;
    const tipo = b.type;
    const corpo = ehObj(b[tipo]) ? (b[tipo] as Obj) : {};
    if (tipo === 'child_page' || tipo === 'child_database') continue; // outras páginas são POPs à parte
    if (tipo === 'divider') { linhas.push('---'); continue; }
    if (tipo === 'table_row') {
      linhas.push(recuo + '| ' + (Array.isArray(corpo.cells) ? corpo.cells.map(textoRico).join(' | ') : '') + ' |');
    } else if (tipo === 'to_do') {
      linhas.push(`${recuo}- [${corpo.checked ? 'x' : ' '}] ${textoRico(corpo.rich_text)}`);
    } else if (tipo === 'code') {
      linhas.push('```', textoRico(corpo.rich_text), '```');
    } else if ('rich_text' in corpo) {
      const t = textoRico(corpo.rich_text);
      if (t.trim()) linhas.push(recuo + (PREFIXO[tipo] ?? '') + t);
    }
    const aninhados = filhos.get(String(b.id));
    if (aninhados?.length) linhas.push(blocosParaTexto(aninhados, filhos, tipo === 'table' ? nivel : nivel + 1));
  }
  return linhas.join('\n');
}

async function listarTudo<T>(
  pagina: (cursor?: string) => Promise<{ results: T[]; has_more: boolean; next_cursor: string | null }>,
): Promise<T[]> {
  const todos: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 200; i++) {
    const r = await pagina(cursor);
    todos.push(...r.results);
    if (!r.has_more || !r.next_cursor) break;
    cursor = r.next_cursor;
  }
  return todos;
}

/** Conteúdo de uma página, com blocos aninhados até 3 níveis. */
export async function baixarConteudo(notion: ClienteNotion, paginaId: string): Promise<string> {
  const filhos = new Map<string, unknown[]>();
  const listar = (id: string) => listarTudo((cursor) => notion.blocks.children.list({ block_id: id, start_cursor: cursor, page_size: 100 }));
  const descer = async (blocos: unknown[], nivel: number) => {
    if (nivel >= 3) return;
    for (const b of blocos) {
      if (!ehObj(b) || b.has_children !== true || b.type === 'child_page' || b.type === 'child_database') continue;
      const sub = await listar(String(b.id));
      filhos.set(String(b.id), sub);
      await descer(sub, nivel + 1);
    }
  };
  const raiz = await listar(paginaId);
  await descer(raiz, 0);
  return blocosParaTexto(raiz, filhos);
}

export interface ResultadoSync { concluido: boolean; pendentes: number; baixados: number; desativados: number; total: number }

/**
 * Uma passada: atualiza a lista de POPs, desativa os que sumiram e baixa o
 * conteúdo dos alterados até `prazoMs`. Chamar de novo até `concluido`.
 */
export async function sincronizarPops(
  admin: SupabaseClient, notion: ClienteNotion, opcoes: { raizId: string; prazoMs: number; agora?: () => number },
): Promise<ResultadoSync> {
  const agora = opcoes.agora ?? Date.now;
  const fim = agora() + opcoes.prazoMs;

  const paginas = (await listarTudo((cursor) => notion.search({ filter: { property: 'object', value: 'page' }, start_cursor: cursor, page_size: 100 })))
    .map(lerPagina).filter((p): p is PaginaNotion => !!p);
  const remotos = montarPops(paginas, opcoes.raizId);
  if (!remotos.length) throw new Error('Nenhum POP encontrado sob a página raiz. Confira NOTION_POPS_PAGE_ID e o compartilhamento com a integração.');

  const { data: locais, error } = await admin.from('qa_pops').select('notion_page_id, baixado_editado_em, ativo');
  if (error) throw new Error(`Falha ao ler qa_pops: ${error.message}`);
  const porId = new Map((locais ?? []).map((l) => [l.notion_page_id as string, l]));

  const agoraIso = new Date().toISOString();
  const { error: erroUpsert } = await admin.from('qa_pops').upsert(
    remotos.map((r) => ({ ...r, ativo: true, sincronizado_em: agoraIso })), { onConflict: 'notion_page_id' });
  if (erroUpsert) throw new Error(`Falha ao gravar qa_pops: ${erroUpsert.message}`);

  const remotoIds = new Set(remotos.map((r) => r.notion_page_id));
  const sumiram = (locais ?? []).filter((l) => l.ativo && !remotoIds.has(l.notion_page_id as string)).map((l) => l.notion_page_id as string);
  if (sumiram.length) await admin.from('qa_pops').update({ ativo: false, sincronizado_em: agoraIso }).in('notion_page_id', sumiram);

  const pendentes = remotos.filter((r) => {
    const baixado = porId.get(r.notion_page_id)?.baixado_editado_em as string | null | undefined;
    return !baixado || new Date(baixado).getTime() < new Date(r.notion_editado_em).getTime();
  });

  let baixados = 0;
  for (const p of pendentes) {
    if (agora() >= fim) break;
    const conteudo = await baixarConteudo(notion, p.notion_page_id);
    const { error: e } = await admin.from('qa_pops')
      .update({ conteudo, baixado_editado_em: p.notion_editado_em, sincronizado_em: new Date().toISOString() })
      .eq('notion_page_id', p.notion_page_id);
    if (e) throw new Error(`Falha ao gravar o POP ${p.titulo}: ${e.message}`);
    baixados++;
  }
  const faltam = pendentes.length - baixados;
  return { concluido: faltam === 0, pendentes: faltam, baixados, desativados: sumiram.length, total: remotos.length };
}
