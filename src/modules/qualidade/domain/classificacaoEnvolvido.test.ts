import { describe, expect, it } from 'vitest';
import { aplicarSugestao, divergeDaIa, maiorRisco, pendencia, sugestaoDesatualizada, vazia, type SugestaoIa } from './classificacaoEnvolvido';

const sugestao: SugestaoIa = {
  risco: 'alto', medida_id: 'd2', medida_nome: 'Advertência escrita', justificativa: 'Reincidente.', modelo: 'm',
  escada_origem: 'colaborador', reincidencia: { total: 1, mesmoMotivo: 1, efetiva: 1 }, historico_ids: [], pops_usados: [],
  gerado_em: '2026-12-16T12:00:00Z', contexto: { motivo_id: 'm1', departamento_id: 'd' },
};

describe('classificação por envolvido', () => {
  it('maior risco', () => {
    expect(maiorRisco([{ classificacao: 'alto' }, { classificacao: 'critico' }, { classificacao: '' }])).toBe('critico');
    expect(maiorRisco([{ classificacao: '' }])).toBe('');
  });

  it('aceitar a sugestão não diverge; mudar risco ou medida diverge', () => {
    const e = aplicarSugestao(vazia('c1'), sugestao);
    expect(divergeDaIa(e)).toBe(false);
    expect(divergeDaIa({ ...e, classificacao: 'medio' })).toBe(true);
    expect(divergeDaIa({ ...e, medida_id: '' })).toBe(true);
    expect(divergeDaIa(vazia('c1'))).toBe(false);
  });

  it('pendência para enviar', () => {
    const e = aplicarSugestao(vazia('c1'), sugestao);
    expect(pendencia(vazia('c1'))).toBe('falta a classificação');
    expect(pendencia(e)).toBeNull();
    expect(pendencia({ ...e, classificacao: 'medio' })).toBe('explique por que diverge da IA');
    expect(pendencia({ ...e, classificacao: 'medio', ia_divergencia_justificativa: 'Primeira vez no setor.' })).toBeNull();
  });

  it('sugestão desatualizada quando motivo ou setor mudam', () => {
    expect(sugestaoDesatualizada(sugestao, 'm1', 'd')).toBe(false);
    expect(sugestaoDesatualizada(sugestao, 'm2', 'd')).toBe(true);
    expect(sugestaoDesatualizada(null, 'm2', 'd')).toBe(false);
  });
});
