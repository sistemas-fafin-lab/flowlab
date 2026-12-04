// Anotações do Meet (D53, issue 37). O "Anotações do Gemini" salva o documento no Drive de quem
// organiza e o anexa ao evento da Agenda. A EVA lê os eventos dos últimos 3 dias da agenda da
// conta fixa, exporta o documento (Markdown) e guarda como reunião (origem 'meet'), que segue a
// mesma análise das reuniões do Granola: sugestões para o Kanban e o resumo no grupo.
import type { SupabaseClient } from '@supabase/supabase-js';
import { MAX_TEXTO_NOTAS, MIN_TEXTO_NOTAS, anexoDasNotas, reuniaoTerminada } from '../../../../src/modules/eva/domain/google.js';
import { analisarReuniao, type ResultadoAnalise } from '../analisarReuniao.js';
import type { Dependencias } from '../ia/gerarEstruturado.js';
import { ErroGoogle, type ClienteGoogle } from './cliente.js';
import { listarEventos } from './agenda.js';

/** Quanto tempo depois da reunião a EVA ainda procura as anotações. */
export const DIAS_NOTAS = 3;
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const DUPLICADA = '23505';

/** O documento em Markdown; se o Drive recusar o formato, em texto simples. */
export async function exportarDocumento(g: ClienteGoogle, fileId: string): Promise<string> {
  const url = (tipo: string) => `${DRIVE}/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(tipo)}`;
  try {
    return await g.chamar<string>('drive', url('text/markdown'), { texto: true });
  } catch (e) {
    if (e instanceof ErroGoogle && e.status === 400) return g.chamar<string>('drive', url('text/plain'), { texto: true });
    throw e;
  }
}

export interface ResultadoNotas { eventos: number; novas: number; aguardando: number; semAcesso: string[] }

export async function importarNotasDoMeet(db: SupabaseClient, g: ClienteGoogle, opcoes: { agora?: Date } = {}): Promise<ResultadoNotas> {
  const agora = opcoes.agora ?? new Date();
  const eventos = (await listarEventos(g, { de: new Date(agora.getTime() - DIAS_NOTAS * 86_400_000), ate: agora }))
    .filter((e) => reuniaoTerminada(e, agora.getTime()));
  const r: ResultadoNotas = { eventos: 0, novas: 0, aguardando: 0, semAcesso: [] };
  const comNotas = eventos.map((e) => ({ e, anexo: anexoDasNotas(e) })).filter((x) => x.anexo);
  r.eventos = comNotas.length;
  if (comNotas.length === 0) return r;

  const { data: ja, error } = await db.from('ti_agente_reunioes').select('google_evento_id').in('google_evento_id', comNotas.map((x) => x.e.id));
  if (error) throw new Error(error.message);
  const guardados = new Set((ja ?? []).map((x) => x.google_evento_id as string));

  for (const { e, anexo } of comNotas) {
    if (guardados.has(e.id)) continue;
    let texto: string;
    try {
      texto = (await exportarDocumento(g, anexo!.fileId)).trim();
    } catch (err) {
      // Documento de outra pessoa, sem acesso para a conta fixa: fica de fora, sem travar os outros.
      if (err instanceof ErroGoogle && (err.status === 403 || err.status === 404)) {
        r.semAcesso.push(e.summary?.trim() || e.id);
        continue;
      }
      throw err;
    }
    // Recém-saído do Meet, o documento ainda pode estar sendo escrito.
    if (texto.length < MIN_TEXTO_NOTAS) {
      r.aguardando += 1;
      continue;
    }
    const cortado = texto.length > MAX_TEXTO_NOTAS;
    const { error: eIns } = await db.from('ti_agente_reunioes').insert({
      origem: 'meet',
      google_evento_id: e.id,
      titulo: e.summary?.trim() || 'Reunião sem título',
      realizada_em: e.start?.dateTime ?? e.start?.date ?? agora.toISOString(),
      resumo_markdown: cortado ? `${texto.slice(0, MAX_TEXTO_NOTAS)}\n\n[${anexo!.tipo === 'notas' ? 'anotações' : 'transcrição'} cortada]` : texto,
      web_url: anexo!.url ?? e.htmlLink ?? null,
      fonte_atualizada_em: e.updated ?? agora.toISOString(),
      status: 'pendente',
    });
    if (eIns && eIns.code !== DUPLICADA) throw new Error(eIns.message);
    if (!eIns) r.novas += 1;
  }
  return r;
}

/**
 * Analisa a reunião do Meet pendente mais antiga, uma por volta do relógio (a análise leva até
 * 4,5 min com a reserva). A trava é a própria troca de pendente para analisando.
 */
export async function analisarUmaDoMeet(db: SupabaseClient, ia: Dependencias): Promise<ResultadoAnalise | null> {
  const { data } = await db
    .from('ti_agente_reunioes')
    .select('id')
    .eq('origem', 'meet')
    .eq('status', 'pendente')
    .order('created_at')
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const { data: pego, error } = await db.from('ti_agente_reunioes').update({ status: 'analisando', erro: null }).eq('id', data.id).eq('status', 'pendente').select('id');
  if (error) throw new Error(error.message);
  if (!pego?.length) return null;
  return analisarReuniao(db, ia, data.id as string);
}
