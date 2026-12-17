/**
 * Gemini da Qualidade: classificação de risco e leitura de ocorrências antigas
 * (design D9). Chamada direta com saída JSON estruturada, File API e Batch API.
 * Molde: api/_lib/ti-agente/ia/gemini.ts.
 */
import { GoogleGenAI, JobState, type BatchJob, type InlinedRequest, type Part } from '@google/genai';
import { limparJson } from '../ti-agente/ia/tipos.js';

export const MODELO_QUALIDADE_PADRAO = 'gemini-3.8-flash';

export const modeloQualidade = (env: Record<string, string | undefined> = process.env) =>
  env.QUALIDADE_GEMINI_MODEL?.trim() || MODELO_QUALIDADE_PADRAO;

export class ErroIa extends Error {
  constructor(mensagem: string, readonly tempoEsgotado = false) { super(mensagem); this.name = 'ErroIa'; }
}

let cliente: GoogleGenAI | null = null;
export function clienteGemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new ErroIa('GEMINI_API_KEY não configurada.');
  cliente ??= new GoogleGenAI({ apiKey });
  return cliente;
}

export interface PedidoJson { instrucoes: string; partes: Part[]; schema: object }

/** Config comum à chamada direta e ao batch: mesma instrução, mesmo schema. */
const configJson = (p: PedidoJson) => ({
  systemInstruction: p.instrucoes,
  responseMimeType: 'application/json',
  responseJsonSchema: p.schema,
  temperature: 0.2,
});

/** Uma chamada com tempo limite; devolve o texto JSON (sem cercas). */
export async function gerarJson(p: PedidoJson, tempoLimiteMs: number): Promise<string> {
  const sinal = AbortSignal.timeout(tempoLimiteMs);
  try {
    const resposta = await clienteGemini().models.generateContent({
      model: modeloQualidade(),
      contents: [{ role: 'user', parts: p.partes }],
      config: { ...configJson(p), abortSignal: sinal },
    });
    const motivo = resposta.candidates?.[0]?.finishReason;
    if (motivo === 'MAX_TOKENS') throw new ErroIa('A resposta da IA veio cortada.');
    if (motivo === 'SAFETY' || motivo === 'PROHIBITED_CONTENT') throw new ErroIa('A IA recusou o conteúdo.');
    return limparJson(resposta.text ?? '');
  } catch (e) {
    if (sinal.aborted) throw new ErroIa('A IA não respondeu a tempo.', true);
    throw e;
  }
}

/** Sobe um arquivo à File API e espera ficar ACTIVE (PDF e imagem costumam ser imediatos). */
export async function subirArquivo(dados: Buffer, mimeType: string, nome: string, prazoMs = 30_000): Promise<string> {
  const ia = clienteGemini();
  let f = await ia.files.upload({ file: new Blob([new Uint8Array(dados)], { type: mimeType }), config: { mimeType, displayName: nome } });
  const fim = Date.now() + prazoMs;
  while (f.state === 'PROCESSING' && Date.now() < fim) {
    await new Promise((r) => setTimeout(r, 1500));
    f = await ia.files.get({ name: f.name! });
  }
  if (f.state !== 'ACTIVE' || !f.uri) throw new ErroIa(`O arquivo ${nome} não ficou pronto na IA (${f.state ?? 'sem estado'}).`);
  return f.uri;
}

export const pedidoEmLote = (p: PedidoJson, chave: string): InlinedRequest => ({
  model: modeloQualidade(),
  contents: [{ role: 'user', parts: p.partes }],
  config: configJson(p),
  metadata: { chave },
});

export async function criarLote(pedidos: InlinedRequest[], nome: string): Promise<string> {
  const job = await clienteGemini().batches.create({ model: modeloQualidade(), src: pedidos, config: { displayName: nome } });
  if (!job.name) throw new ErroIa('A IA não devolveu o identificador do lote.');
  return job.name;
}

export const consultarLote = (nome: string): Promise<BatchJob> => clienteGemini().batches.get({ name: nome });

export const LOTE_SUCESSO = new Set<string>([JobState.JOB_STATE_SUCCEEDED, JobState.JOB_STATE_PARTIALLY_SUCCEEDED]);
export const LOTE_FALHA = new Set<string>([JobState.JOB_STATE_FAILED, JobState.JOB_STATE_CANCELLED, JobState.JOB_STATE_EXPIRED]);

/** Respostas do lote por chave (metadata), ou pela ordem quando a chave não volta. */
export function respostasDoLote(job: BatchJob, chavesEmOrdem: string[]): Map<string, { texto: string | null; erro: string | null }> {
  const saida = new Map<string, { texto: string | null; erro: string | null }>();
  (job.dest?.inlinedResponses ?? []).forEach((r, i) => {
    const chave = r.metadata?.chave ?? chavesEmOrdem[i];
    if (!chave) return;
    const texto = r.response?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    saida.set(chave, r.error || !texto ? { texto: null, erro: r.error?.message ?? 'Sem resposta da IA.' } : { texto: limparJson(texto), erro: null });
  });
  return saida;
}
