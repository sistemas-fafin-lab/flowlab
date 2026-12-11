import { describe, expect, it } from 'vitest';
import { competenciaDivergente, contarCpfsNaoGuardados, montarTempPath, temProblemas } from './holeritesEnvio';
import type { HoleritePreview } from '../types';

describe('montarTempPath', () => {
  it('guarda o PDF consolidado em _tmp/ com o id gerado', () => {
    expect(montarTempPath('3f2a')).toBe('_tmp/3f2a.pdf');
  });
});

describe('competenciaDivergente', () => {
  it('compara só ano e mês da competência impressa com a selecionada', () => {
    expect(competenciaDivergente('2026-11-01', '2026-11-15')).toBe(false);
    expect(competenciaDivergente('2026-10-01', '2026-11-01')).toBe(true);
  });

  it('sem competência selecionada nada é divergente', () => {
    expect(competenciaDivergente('2026-10-01', '')).toBe(false);
  });
});

const previewLimpo: HoleritePreview = {
  totalPaginas: 4,
  blocosIdentificados: [
    { colaboradorId: 'c1', colaboradorNome: 'Ana', competencia: '2026-11-01', paginaInicio: 1, paginaFim: 2, jaExiste: false },
  ],
  blocosSemCompetencia: [],
  cpfsNaoCasados: [],
  paginasSemCpf: [],
};

describe('temProblemas', () => {
  it('pré-visualização só com blocos identificados não tem problema', () => {
    expect(temProblemas(previewLimpo)).toBe(false);
  });

  it('acusa bloco sem competência, CPF sem colaborador ou página sem CPF', () => {
    expect(
      temProblemas({
        ...previewLimpo,
        blocosSemCompetencia: [{ colaboradorId: 'c2', colaboradorNome: 'Bia', paginaInicio: 3, paginaFim: 3 }],
      }),
    ).toBe(true);
    expect(
      temProblemas({
        ...previewLimpo,
        cpfsNaoCasados: [{ cpf: '12345678909', competencia: '2026-11-01', paginaInicio: 3, paginaFim: 4 }],
      }),
    ).toBe(true);
    expect(temProblemas({ ...previewLimpo, paginasSemCpf: [{ numero: 4 }] })).toBe(true);
  });
});

describe('contarCpfsNaoGuardados', () => {
  it('conta só os CPFs sem colaborador e sem "Ref." legível — os com competência ficam guardados', () => {
    expect(
      contarCpfsNaoGuardados([
        { cpf: '1', competencia: null, paginaInicio: 1, paginaFim: 1 },
        { cpf: '2', competencia: '2026-11-01', paginaInicio: 2, paginaFim: 2 },
        { cpf: '3', competencia: null, paginaInicio: 3, paginaFim: 3 },
      ]),
    ).toBe(2);
    expect(contarCpfsNaoGuardados([])).toBe(0);
  });
});
