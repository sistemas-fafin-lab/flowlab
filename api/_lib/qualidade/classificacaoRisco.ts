/**
 * Classificação de risco por IA — a regra que não precisa de IA (design D2).
 *
 * O histórico, a reincidência, a escada e o degrau-base são calculados aqui,
 * de forma determinística; a IA recebe isso pronto, sugere risco, medida e
 * justificativa, e a resposta é validada contra a escada (medida fora dela
 * cai no degrau-base).
 */

export type Risco = 'baixo' | 'medio' | 'alto' | 'critico';
export const RISCOS: readonly Risco[] = ['baixo', 'medio', 'alto', 'critico'];
const ROTULO_RISCO: Record<Risco, string> = { baixo: 'Baixo', medio: 'Médio', alto: 'Alto', critico: 'Crítico' };

export const ehRisco = (v: unknown): v is Risco => typeof v === 'string' && (RISCOS as readonly string[]).includes(v);
const nivel = (r: Risco) => RISCOS.indexOf(r);

export interface OcorrenciaHistorico {
  registro_id: string;
  numero: string;
  data_fato: string | null; // YYYY-MM-DD
  status: string;
  origem: string;
  motivo_id: string | null;
  motivo_nome: string | null;
  descricao: string | null;
  classificacao: string | null;
  medida_nome: string | null;
}

export interface Degrau {
  id: string;
  nome: string;
  ordem: number;
  descricao: string | null;
  reincidencias_a_partir: number;
  risco_minimo: Risco;
}

export interface Reincidencia {
  total: number;
  mesmoMotivo: number;
  /** Mesmo motivo pesa 1, motivo diferente pesa ½ (arredondado para baixo). */
  efetiva: number;
}

/** Subtrai meses de uma data YYYY-MM-DD (dia 31 → último dia do mês de destino). */
export function subtrairMeses(dataIso: string, meses: number): string {
  const [a, m, d] = dataIso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 - meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/**
 * Ocorrências que contam como histórico: dentro da janela, que não sejam o
 * próprio registro, nem canceladas, nem rascunho (ainda não é ocorrência).
 */
export function historicoNaJanela(
  historico: OcorrenciaHistorico[],
  opcoes: { hoje: string; janelaMeses: number; registroAtualId?: string | null },
): OcorrenciaHistorico[] {
  const inicio = subtrairMeses(opcoes.hoje, opcoes.janelaMeses);
  return historico
    .filter((h) => h.registro_id !== opcoes.registroAtualId)
    .filter((h) => h.status !== 'cancelada' && h.status !== 'rascunho')
    .filter((h) => !!h.data_fato && h.data_fato >= inicio && h.data_fato <= opcoes.hoje)
    .sort((a, b) => (a.data_fato! < b.data_fato! ? 1 : -1));
}

export function contarReincidencia(historico: OcorrenciaHistorico[], motivoId: string | null): Reincidencia {
  const mesmoMotivo = motivoId ? historico.filter((h) => h.motivo_id === motivoId).length : 0;
  const outros = historico.length - mesmoMotivo;
  return { total: historico.length, mesmoMotivo, efetiva: mesmoMotivo + Math.floor(outros / 2) };
}

/** A escada do departamento do colaborador; sem degraus, a do departamento da ocorrência. */
export function escolherEscada(
  doColaborador: Degrau[],
  daOcorrencia: Degrau[],
): { degraus: Degrau[]; origem: 'colaborador' | 'ocorrencia' | null } {
  const ordenar = (d: Degrau[]) => [...d].sort((a, b) => a.ordem - b.ordem);
  if (doColaborador.length) return { degraus: ordenar(doColaborador), origem: 'colaborador' };
  if (daOcorrencia.length) return { degraus: ordenar(daOcorrencia), origem: 'ocorrencia' };
  return { degraus: [], origem: null };
}

/**
 * Maior degrau cujas reincidências mínimas a pessoa já atingiu e cujo risco
 * mínimo cabe no risco da ocorrência. Nenhum cabe: null (sem medida).
 */
export function degrauBase(degraus: Degrau[], reincidenciaEfetiva: number, risco: Risco): Degrau | null {
  const cabem = degraus.filter((d) => d.reincidencias_a_partir <= reincidenciaEfetiva && nivel(d.risco_minimo) <= nivel(risco));
  return cabem.sort((a, b) => b.ordem - a.ordem)[0] ?? null;
}

export interface Pop {
  notion_page_id: string;
  titulo: string;
  pasta: string;
  conteudo: string | null;
  notion_editado_em: string | null;
}

/** Teto de texto de POP por chamada; acima disso corta e avisa. */
export const LIMITE_TEXTO_POPS = 200_000;

export interface EntradaClassificacao {
  motivoNome: string | null;
  setorOcorrencia: string | null;
  setorColaborador: string | null;
  descricao: string | null;
  colaboradorNome: string;
  historico: OcorrenciaHistorico[];
  reincidencia: Reincidencia;
  janelaMeses: number;
  degraus: Degrau[];
  popCriterios: Pop | null;
  pops: Pop[];
}

export const SCHEMA_SUGESTAO = {
  type: 'object',
  properties: {
    risco: { type: 'string', enum: [...RISCOS] },
    medida_id: { type: ['string', 'null'], description: 'id de um degrau da escada, ou null se nenhuma medida se aplica' },
    justificativa: { type: 'string' },
  },
  required: ['risco', 'medida_id', 'justificativa'],
} as const;

export const INSTRUCOES_CLASSIFICACAO = [
  'Você é a analista da Gestão da Qualidade de um laboratório de análises clínicas e anatomia patológica.',
  'Classifique o risco de UM colaborador envolvido numa ocorrência e sugira a medida disciplinar.',
  'Regras:',
  '- O risco (baixo, medio, alto, critico) segue o POP de critérios de risco, quando fornecido, e os POPs do setor.',
  '- A medida sai SEMPRE da escada fornecida (use o id do degrau). A régua: o maior degrau cujas "reincidências a partir de" já foram atingidas pela reincidência efetiva e cujo risco mínimo cabe no risco classificado. Só desvie disso com motivo claro e diga qual.',
  '- Sem escada fornecida, medida_id = null.',
  '- A justificativa, em português, em 2 a 5 frases: cite o enquadramento no POP (nome do POP), a reincidência (total e no mesmo motivo, na janela) e por que a medida.',
  'Responda só o JSON pedido.',
].join('\n');

/** Texto do pedido à IA. Devolve também quais POPs entraram (para a auditoria). */
export function montarPedidoClassificacao(e: EntradaClassificacao): { conteudo: string; popsUsados: Pop[]; popsCortados: boolean } {
  const linhas: string[] = [];
  linhas.push('## Ocorrência atual');
  linhas.push(`Motivo: ${e.motivoNome ?? '—'}`);
  linhas.push(`Setor da ocorrência: ${e.setorOcorrencia ?? '—'}`);
  linhas.push(`Colaborador: ${e.colaboradorNome} (setor: ${e.setorColaborador ?? '—'})`);
  linhas.push(`Descrição: ${e.descricao?.trim() || '—'}`);

  linhas.push('', `## Histórico do colaborador (últimos ${e.janelaMeses} meses)`);
  linhas.push(`Reincidência: ${e.reincidencia.total} ocorrência(s), ${e.reincidencia.mesmoMotivo} com o mesmo motivo; reincidência efetiva ${e.reincidencia.efetiva} (mesmo motivo pesa 1, outro motivo pesa ½).`);
  for (const h of e.historico) {
    linhas.push(`- ${h.data_fato} · ${h.numero}${h.origem === 'importada' ? ' (importada)' : ''} · ${h.motivo_nome ?? '—'} · risco ${h.classificacao ? ROTULO_RISCO[h.classificacao as Risco] ?? h.classificacao : '—'} · medida ${h.medida_nome ?? '—'}: ${(h.descricao ?? '').slice(0, 400)}`);
  }
  if (!e.historico.length) linhas.push('- Nenhuma ocorrência na janela.');

  linhas.push('', '## Escada de medidas do setor');
  if (!e.degraus.length) linhas.push('Sem escada cadastrada: medida_id = null.');
  for (const d of e.degraus) {
    linhas.push(`- id ${d.id} · degrau ${d.ordem} · ${d.nome} · a partir de ${d.reincidencias_a_partir} reincidência(s) · risco mínimo ${ROTULO_RISCO[d.risco_minimo]}${d.descricao ? ` · ${d.descricao}` : ''}`);
  }

  const popsUsados: Pop[] = [];
  let restante = LIMITE_TEXTO_POPS;
  let popsCortados = false;
  const anexarPop = (p: Pop, rotulo: string) => {
    const texto = (p.conteudo ?? '').trim();
    if (!texto) return;
    if (restante <= 0) { popsCortados = true; return; }
    const trecho = texto.slice(0, restante);
    if (trecho.length < texto.length) popsCortados = true;
    restante -= trecho.length;
    popsUsados.push(p);
    linhas.push('', `## ${rotulo}: ${p.titulo} (${p.pasta})`, trecho);
  };
  if (e.popCriterios) anexarPop(e.popCriterios, 'POP de critérios de risco');
  for (const p of e.pops) if (p.notion_page_id !== e.popCriterios?.notion_page_id) anexarPop(p, 'POP do setor');

  return { conteudo: linhas.join('\n'), popsUsados, popsCortados };
}

export interface Sugestao {
  risco: Risco;
  medida_id: string | null;
  justificativa: string;
  /** true quando a medida da IA estava fora da escada e foi trocada pelo degrau-base. */
  medida_corrigida: boolean;
}

/** Valida a resposta da IA. Risco ou justificativa inválidos: null (falha). */
export function lerSugestao(texto: string, degraus: Degrau[], reincidenciaEfetiva: number): Sugestao | null {
  let bruto: unknown;
  try { bruto = JSON.parse(texto); } catch { return null; }
  if (!bruto || typeof bruto !== 'object') return null;
  const r = bruto as Record<string, unknown>;
  const justificativa = typeof r.justificativa === 'string' ? r.justificativa.trim() : '';
  if (!ehRisco(r.risco) || !justificativa) return null;

  if (!degraus.length) return { risco: r.risco, medida_id: null, justificativa, medida_corrigida: false };
  const valida = typeof r.medida_id === 'string' && degraus.some((d) => d.id === r.medida_id);
  if (valida) return { risco: r.risco, medida_id: r.medida_id as string, justificativa, medida_corrigida: false };
  // null explícito é aceito (a IA entendeu que nenhuma medida se aplica); id inventado cai no degrau-base.
  if (r.medida_id === null) return { risco: r.risco, medida_id: null, justificativa, medida_corrigida: false };
  return { risco: r.risco, medida_id: degrauBase(degraus, reincidenciaEfetiva, r.risco)?.id ?? null, justificativa, medida_corrigida: true };
}
