// Classificação por envolvido (openspec qualidade-medidas-disciplinares-ia):
// regras puras usadas pela etapa Classificação do registro. As mesmas regras
// valem no banco (qa_oc_derivar_classificacao, qa_oc_diverge_da_ia).

export type Risco = 'baixo' | 'medio' | 'alto' | 'critico';
const ORDEM: Risco[] = ['baixo', 'medio', 'alto', 'critico'];

/** Gravada em qa_ocorrencia_envolvidos.ia_sugestao, ao lado do valor final. */
export interface SugestaoIa {
  risco: Risco;
  medida_id: string | null;
  medida_nome: string | null;
  justificativa: string;
  modelo: string;
  escada_origem: 'colaborador' | 'ocorrencia' | null;
  reincidencia: { total: number; mesmoMotivo: number; efetiva: number };
  historico_ids: string[];
  pops_usados: { id: string; titulo: string; editado_em: string | null }[];
  gerado_em: string;
  /** Motivo e setor quando a sugestão foi pedida: mudou um deles, ela está desatualizada. */
  contexto?: { motivo_id: string; departamento_id: string };
}

export interface ClassificacaoEnvolvido {
  colaborador_id: string;
  classificacao: Risco | '';
  medida_id: string;
  justificativa: string;
  ia_sugestao: SugestaoIa | null;
  ia_divergencia_justificativa: string;
}

export const vazia = (colaborador_id: string): ClassificacaoEnvolvido => ({
  colaborador_id, classificacao: '', medida_id: '', justificativa: '', ia_sugestao: null, ia_divergencia_justificativa: '',
});

/** Maior risco entre os envolvidos; nenhum classificado: ''. */
export function maiorRisco(envolvidos: Pick<ClassificacaoEnvolvido, 'classificacao'>[]): Risco | '' {
  return envolvidos.reduce<Risco | ''>(
    (maior, e) => (e.classificacao && (!maior || ORDEM.indexOf(e.classificacao) > ORDEM.indexOf(maior)) ? e.classificacao : maior),
    '',
  );
}

/** Risco ou medida final diferem do sugerido (sem sugestão, não diverge). */
export function divergeDaIa(e: ClassificacaoEnvolvido): boolean {
  if (!e.ia_sugestao) return false;
  return e.classificacao !== e.ia_sugestao.risco || (e.medida_id || null) !== (e.ia_sugestao.medida_id || null);
}

export function sugestaoDesatualizada(s: SugestaoIa | null, motivoId: string, departamentoId: string): boolean {
  return !!s?.contexto && (s.contexto.motivo_id !== motivoId || s.contexto.departamento_id !== departamentoId);
}

/** Aplica a sugestão aos campos finais (o usuário edita depois). */
export function aplicarSugestao(e: ClassificacaoEnvolvido, s: SugestaoIa): ClassificacaoEnvolvido {
  return { ...e, classificacao: s.risco, medida_id: s.medida_id ?? '', justificativa: s.justificativa, ia_sugestao: s, ia_divergencia_justificativa: '' };
}

/** O que falta para enviar, por envolvido (mesmas regras de qa_oc_enviar_supervisor). */
export function pendencia(e: ClassificacaoEnvolvido): string | null {
  if (!e.classificacao) return 'falta a classificação';
  if (!e.justificativa.trim()) return 'falta a justificativa';
  if (divergeDaIa(e) && !e.ia_divergencia_justificativa.trim()) return 'explique por que diverge da IA';
  return null;
}
