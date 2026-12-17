/**
 * Importação de ocorrências antigas — prompt, schema e leitura da resposta da
 * IA, e o casamento dos nomes citados com os colaboradores do RH.
 * O mesmo prompt e o mesmo parser servem à leitura imediata e ao batch (D4).
 */
import { ehRisco, type Risco } from './classificacaoRisco.js';

export interface Opcao { id: string; nome: string }
export interface ColaboradorRh { id: string; nome: string; departamento_id: string | null; status: string }

export const SCHEMA_EXTRACAO = {
  type: 'object',
  properties: {
    titulo: { type: ['string', 'null'] },
    data_fato: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    registrado_originalmente_por: { type: ['string', 'null'] },
    requisicoes: { type: 'array', items: { type: 'string' } },
    motivo_id: { type: ['string', 'null'], description: 'id do motivo da lista, o mais próximo' },
    departamento_id: { type: ['string', 'null'], description: 'id do setor da lista onde o erro ocorreu' },
    descricao: { type: ['string', 'null'] },
    providencias_imediatas: { type: ['string', 'null'] },
    analise: { type: ['string', 'null'] },
    impactos: { type: ['string', 'null'] },
    classificacao: { type: ['string', 'null'], enum: ['baixo', 'medio', 'alto', 'critico', null] },
    justificativa: { type: ['string', 'null'] },
    medida_epoca: { type: ['string', 'null'], description: 'medida disciplinar aplicada, como está no documento' },
    envolvidos: { type: 'array', items: { type: 'string' }, description: 'nomes dos colaboradores que cometeram a falha' },
    assinado: { type: 'boolean', description: 'true se há assinaturas manuscritas ou digitais nas linhas de assinatura' },
  },
  required: ['data_fato', 'requisicoes', 'descricao', 'envolvidos', 'assinado'],
} as const;

export function instrucoesExtracao(motivos: Opcao[], departamentos: Opcao[]): string {
  return [
    'Você transcreve registros antigos de ocorrência (não conformidade) de um laboratório para o sistema FlowLab.',
    'O documento costuma ter: título; I. Cabeçalho (data, responsável pelo registro); II. Requisições; III. Descrição;',
    'IV. Análise (origem do erro); V. Impactos; VI. Classificação de risco e justificativa; VII. Medida disciplinar;',
    'VIII. Envolvidos para correção / tempo dedicado; IX. Assinaturas. Nem todo documento segue o modelo.',
    'Regras:',
    '- Transcreva fielmente, sem resumir. Mantenha nomes como estão.',
    '- descricao: comece pelo título em maiúsculas, depois o texto da seção III. Providências tomadas na hora vão em providencias_imediatas.',
    '- impactos: a seção V, e ao fim o tempo dedicado da seção VIII.',
    '- analise: a seção IV.',
    '- requisicoes: só os números.',
    '- envolvidos: só quem cometeu a falha (não quem registrou, a patologista que detectou nem a diretoria).',
    '- classificacao: baixo, medio, alto ou critico, ou null se o documento não classifica.',
    '- assinado: true só se as linhas de assinatura estão preenchidas.',
    '- Campos ausentes: null.',
    '',
    'Motivos (use o id do mais próximo do problema):',
    ...motivos.map((m) => `${m.id} · ${m.nome}`),
    '',
    'Setores (use o id do setor onde o erro ocorreu):',
    ...departamentos.map((d) => `${d.id} · ${d.nome}`),
  ].join('\n');
}

export interface EnvolvidoExtraido {
  nome: string;
  candidatos: { id: string; nome: string; score: number }[];
  colaborador_id: string | null;
}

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

const textoOuNulo = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Lê a resposta da IA; ids fora das listas viram null. JSON inválido: null. */
export function lerExtracao(
  texto: string,
  listas: { motivos: Opcao[]; departamentos: Opcao[]; colaboradores: ColaboradorRh[] },
): Extracao | null {
  let bruto: unknown;
  try { bruto = JSON.parse(texto); } catch { return null; }
  if (!bruto || typeof bruto !== 'object') return null;
  const r = bruto as Record<string, unknown>;

  const data = textoOuNulo(r.data_fato);
  const motivoId = textoOuNulo(r.motivo_id);
  const departamentoId = textoOuNulo(r.departamento_id);
  const departamento = listas.departamentos.some((d) => d.id === departamentoId) ? departamentoId : null;
  const nomes = Array.isArray(r.envolvidos) ? r.envolvidos.map(textoOuNulo).filter((n): n is string => !!n) : [];

  return {
    titulo: textoOuNulo(r.titulo),
    data_fato: data && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null,
    registrado_originalmente_por: textoOuNulo(r.registrado_originalmente_por),
    requisicoes: Array.isArray(r.requisicoes) ? r.requisicoes.map(textoOuNulo).filter((q): q is string => !!q) : [],
    motivo_id: listas.motivos.some((m) => m.id === motivoId) ? motivoId : null,
    departamento_id: departamento,
    descricao: textoOuNulo(r.descricao),
    providencias_imediatas: textoOuNulo(r.providencias_imediatas),
    analise: textoOuNulo(r.analise),
    impactos: textoOuNulo(r.impactos),
    classificacao: ehRisco(r.classificacao) ? r.classificacao : null,
    justificativa: textoOuNulo(r.justificativa),
    medida_epoca: textoOuNulo(r.medida_epoca),
    envolvidos: [...new Set(nomes)].map((nome) => casarColaborador(nome, listas.colaboradores, departamento)),
    assinado: r.assinado === true,
  };
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const tokens = (s: string) => normalizar(s).split(/[^a-z]+/).filter((t) => t.length >= 2 && !['da', 'de', 'do', 'das', 'dos', 'e'].includes(t));

/**
 * Sugere o colaborador do RH mais parecido com o nome citado (incluindo
 * desligados). Score = fração dos tokens citados presentes no nome; o
 * departamento da ocorrência e o status ativo desempatam. Só escolhe com
 * score ≥ 0.5 e sem empate no topo; o revisor confirma sempre.
 */
export function casarColaborador(nome: string, colaboradores: ColaboradorRh[], departamentoId: string | null): EnvolvidoExtraido {
  const citados = tokens(nome);
  const pontuados = colaboradores
    .map((c) => {
      const doNome = tokens(c.nome);
      const acertos = citados.filter((t) => doNome.includes(t)).length;
      const base = citados.length ? acertos / citados.length : 0;
      const bonus = (c.departamento_id && c.departamento_id === departamentoId ? 0.2 : 0) + (c.status === 'ativo' ? 0.05 : 0);
      return { id: c.id, nome: c.nome, base, score: Math.round((base + bonus) * 100) / 100 };
    })
    .filter((c) => c.base > 0)
    .sort((a, b) => b.score - a.score || a.nome.localeCompare(b.nome));

  const candidatos = pontuados.slice(0, 5).map(({ id, nome: n, score }) => ({ id, nome: n, score }));
  const [primeiro, segundo] = pontuados;
  const escolhido = primeiro && primeiro.base >= 0.5 && (!segundo || segundo.score < primeiro.score) ? primeiro.id : null;
  return { nome, candidatos, colaborador_id: escolhido };
}
