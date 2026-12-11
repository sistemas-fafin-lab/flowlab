// Regras puras do envio consolidado de holerites (EnviarHoleritesSection).
// O parsing do PDF (CPF, competência, fatias) roda no servidor; aqui só o que a
// tela decide em cima da pré-visualização e do resultado.

import type { HoleriteCpfNaoCasado, HoleritePreview } from '../types';

/** Caminho do PDF consolidado no bucket privado, até a confirmação ou o cancelamento. */
export function montarTempPath(id: string): string {
  return `_tmp/${id}.pdf`;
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
