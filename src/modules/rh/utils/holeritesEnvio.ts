// Regras puras do envio consolidado de holerites (EnviarHoleritesSection).
// O parsing do PDF (CPF, competência, fatias) roda no servidor; aqui só o que a
// tela decide em cima da pré-visualização e do resultado.

import type { HoleriteCpfNaoCasado, HoleritePreview } from '../types';

/** Caminho do PDF consolidado no bucket privado, até a confirmação ou o cancelamento. */
export function montarTempPath(id: string): string {
  return `_tmp/${id}.pdf`;
}

/** Idade a partir da qual um PDF de `_tmp/` é dado como abandonado. */
export const HORAS_TEMPORARIO_ABANDONADO = 24;

/**
 * Os PDFs de `_tmp/` abandonados (aba fechada na conferência, queda da rede), pelo nome que
 * a listagem do Storage devolve. Um envio em andamento tem minutos, nunca um dia (issue 36).
 */
export function temporariosAntigos(
  arquivos: { name: string; created_at: string | null }[],
  agora: Date,
  horas = HORAS_TEMPORARIO_ABANDONADO,
): string[] {
  const limite = agora.getTime() - horas * 60 * 60 * 1000;
  return arquivos
    .filter((a) => a.name.endsWith('.pdf') && a.created_at && new Date(a.created_at).getTime() < limite)
    .map((a) => `_tmp/${a.name}`);
}

/** A competência impressa no bloco ("Ref.:") difere da escolhida pelo RH para
 *  conferência? Compara ano e mês; sem competência escolhida, nada diverge. */
export function competenciaDivergente(competenciaBloco: string, competenciaSelecionada: string): boolean {
  if (!competenciaSelecionada) return false;
  return competenciaBloco.slice(0, 7) !== competenciaSelecionada.slice(0, 7);
}

/** Há casos que o lote não resolve sozinho (bloco sem "Ref.", CPF sem
 *  colaborador, página sem CPF)? Não bloqueiam a confirmação; só avisam. */
export function temProblemas(
  preview: Pick<HoleritePreview, 'blocosSemCompetencia' | 'cpfsNaoCasados' | 'paginasSemCpf'>,
): boolean {
  return preview.blocosSemCompetencia.length > 0 || preview.cpfsNaoCasados.length > 0 || preview.paginasSemCpf.length > 0;
}

/** CPFs sem colaborador que NÃO foram guardados: os sem competência legível.
 *  Os com competência ficam pendentes até o colaborador ser cadastrado. */
export function contarCpfsNaoGuardados(cpfsNaoCasados: readonly HoleriteCpfNaoCasado[]): number {
  return cpfsNaoCasados.filter((c) => !c.competencia).length;
}
