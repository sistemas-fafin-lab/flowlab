import type { Classificacao, Documento, PapelAssinatura, Registro, StatusDocumento, StatusRegistro } from '../ocorrenciaRegistros.js';
import type { Tom } from '../components/ui/tons.js';

export { EVENTO_ROTULO, formatarData, formatarDataHora } from './ocorrenciaTexto.js';

export const STATUS_REGISTRO: Record<StatusRegistro, { rotulo: string; tom: Tom }> = {
  rascunho: { rotulo: 'Rascunho', tom: 'slate' },
  com_supervisor: { rotulo: 'Com o supervisor', tom: 'blue' },
  com_colaborador: { rotulo: 'Aguardando ciência', tom: 'indigo' },
  aguardando_resolucao: { rotulo: 'Aguardando resolução', tom: 'blue' },
  validacao_final: { rotulo: 'Registro final', tom: 'amber' },
  concluida: { rotulo: 'Concluída', tom: 'emerald' },
  cancelada: { rotulo: 'Cancelada', tom: 'apagado' },
};

export const CLASSIFICACOES: { valor: Classificacao; rotulo: string; tom: Tom }[] = [
  { valor: 'baixo', rotulo: 'Baixo', tom: 'emerald' },
  { valor: 'medio', rotulo: 'Médio', tom: 'amber' },
  { valor: 'alto', rotulo: 'Alto', tom: 'red' },
  { valor: 'critico', rotulo: 'Crítico', tom: 'rose' },
];

export const ACOES_TOMADAS = ['Orientação à equipe', 'Revisão de procedimento', 'Treinamento', 'Outra'];

export const PAPEL_ROTULO: Record<PapelAssinatura, string> = {
  colaborador: 'Colaborador',
  supervisor: 'Supervisor',
  qualidade: 'Qualidade',
  diretoria: 'Diretoria administrativa',
};

export const DOCUMENTO_STATUS: Record<StatusDocumento, { rotulo: string; tom: Tom }> = {
  em_andamento: { rotulo: 'Em assinatura', tom: 'amber' },
  assinado: { rotulo: 'Assinado', tom: 'emerald' },
  recusado: { rotulo: 'Recusado', tom: 'red' },
  cancelado: { rotulo: 'Cancelado', tom: 'apagado' },
};

/** Data de hoje em São Paulo, `YYYY-MM-DD`. */
export function hojeSaoPaulo(agora = new Date()): string {
  return agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

/**
 * Dias de atraso (0 = no prazo). Um só prazo, contado do envio ao supervisor,
 * cobre tratativa, assinaturas do termo e resolução. Atraso é marcador, não status.
 */
export function diasAtraso(r: Pick<Registro, 'status' | 'prazo_supervisor_em'>, hoje: string): number {
  if (!['com_supervisor', 'com_colaborador', 'aguardando_resolucao'].includes(r.status) || !r.prazo_supervisor_em || r.prazo_supervisor_em >= hoje)
    return 0;
  return diasEntre(r.prazo_supervisor_em, hoje);
}

const ultimo = <T>(lista: T[]): T | undefined => lista[lista.length - 1];

export const signatario = (d: Pick<Documento, 'signatarios'>, papel: PapelAssinatura) => d.signatarios.find((s) => s.papel === papel);
export const assinou = (d: Pick<Documento, 'signatarios'>, papel: PapelAssinatura) => !!signatario(d, papel)?.assinado_em;

/**
 * O termo que vale para o envolvido: em andamento ou assinado. Recusado pelo
 * colaborador vira recusa no envolvido; recusado pelo supervisor deixa gerar outro.
 */
export function termoDoEnvolvido(r: Pick<Registro, 'documentos'>, envolvidoId: string): Documento | undefined {
  return ultimo(
    r.documentos.filter((d) => d.tipo === 'termo_ciencia' && d.envolvido_id === envolvidoId && ['em_andamento', 'assinado'].includes(d.status)),
  );
}

/** O Registro final da versão atual, se não foi cancelado. */
export function registroFinalAtual(r: Pick<Registro, 'documentos' | 'versao'>): Documento | undefined {
  return ultimo(r.documentos.filter((d) => d.tipo === 'registro_final' && d.versao === r.versao && d.status !== 'cancelado'));
}

/** Envolvidos que ainda não têm termo assinado nem recusa registrada. */
export function pendentesDeCiencia(r: Pick<Registro, 'envolvidos' | 'documentos'>) {
  return r.envolvidos.filter((e) => !e.recusa_motivo && termoDoEnvolvido(r, e.id)?.status !== 'assinado');
}

export interface ContagemPainel {
  porSetor: { rotulo: string; valor: number }[];
  porRisco: { rotulo: string; valor: number }[];
  /** Últimos `meses` meses até o de `hoje`, `YYYY-MM`, inclusive os vazios. */
  porMes: { mes: string; valor: number }[];
}

/** Contagens do Painel de Ocorrências. Cancelados ficam de fora; o mês é o do fato (ou o do cadastro, sem data do fato). */
export function contagemPainel(
  registros: Pick<Registro, 'status' | 'classificacao' | 'data_fato' | 'criado_em' | 'departamento'>[],
  hoje: string,
  meses = 6,
): ContagemPainel {
  const validos = registros.filter((r) => r.status !== 'cancelada');

  const setores = new Map<string, number>();
  for (const r of validos) {
    const nome = r.departamento?.nome ?? 'Sem setor';
    setores.set(nome, (setores.get(nome) ?? 0) + 1);
  }
  const porSetor = [...setores].map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo));

  const porRisco = [
    ...CLASSIFICACOES.map((c) => ({ rotulo: c.rotulo, valor: validos.filter((r) => r.classificacao === c.valor).length })),
    { rotulo: 'A definir', valor: validos.filter((r) => !r.classificacao).length },
  ].filter((d) => d.valor > 0);

  const [ano, mes] = hoje.split('-').map(Number);
  const porMes = Array.from({ length: meses }, (_, i) => {
    const d = new Date(Date.UTC(ano, mes - 1 - (meses - 1 - i), 1));
    const chave = d.toISOString().slice(0, 7);
    return { mes: chave, valor: validos.filter((r) => (r.data_fato ?? r.criado_em).slice(0, 7) === chave).length };
  });

  return { porSetor, porRisco, porMes };
}
