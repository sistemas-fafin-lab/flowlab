import { describe, expect, it } from 'vitest';
import { DEPARTMENTS } from './permissions';
import {
  podeRepetirLabpoints,
  slugSetor,
  sugerirSetorLabpoints,
  type SetorLabpoints,
  type StatusLabpoints,
} from './labpointsUsuario';

// Setores do LabPoints hoje (labpoints/src/lib/supabase.ts, DEPARTMENTS_LIST).
const SETORES_LABPOINTS: SetorLabpoints[] = [
  { slug: 'financeiro', label: 'Financeiro' },
  { slug: 'faturamento', label: 'Faturamento' },
  { slug: 'transporte', label: 'Transporte' },
  { slug: 'qualidade', label: 'Qualidade' },
  { slug: 'ti', label: 'TI' },
  { slug: 'rh', label: 'RH' },
  { slug: 'area_tecnica', label: 'Área Técnica' },
  { slug: 'atendimento', label: 'Atendimento' },
  { slug: 'autorizacao_cadastro', label: 'Autorização e Cadastro' },
  { slug: 'analises_clinicas', label: 'Análises Clínicas' },
  { slug: 'estoque', label: 'Estoque' },
  { slug: 'copa_limpeza', label: 'Copa e Limpeza' },
];

describe('slugSetor', () => {
  it.each([
    ['Área técnica', 'area_tecnica'],
    ['Copa/Limpeza', 'copa_limpeza'],
    ['  Biologia   Molecular ', 'biologia_molecular'],
    ['Equipe Médica', 'equipe_medica'],
    ['TI', 'ti'],
    ['', ''],
    ['///', ''],
  ])('%j → %j', (entrada, esperado) => {
    expect(slugSetor(entrada)).toBe(esperado);
  });
});

describe('sugerirSetorLabpoints', () => {
  it('casa 10 dos 15 setores do Flow com o slug certo do LabPoints', () => {
    const casados = Object.fromEntries(
      DEPARTMENTS.map((d) => [d as string, sugerirSetorLabpoints(d as string, SETORES_LABPOINTS)]).filter(([, s]) => s),
    );
    expect(casados).toEqual({
      Transporte: 'transporte',
      Estoque: 'estoque',
      Financeiro: 'financeiro',
      Faturamento: 'faturamento',
      'Área técnica': 'area_tecnica',
      RH: 'rh',
      TI: 'ti',
      Atendimento: 'atendimento',
      'Copa/Limpeza': 'copa_limpeza',
      Qualidade: 'qualidade',
    });
  });

  it('os setores que não existem no LabPoints ficam sem sugestão (a pessoa escolhe)', () => {
    for (const s of ['Comercial', 'Marketing', 'Diretoria', 'Biologia Molecular', 'Equipe Médica']) {
      expect(sugerirSetorLabpoints(s, SETORES_LABPOINTS)).toBe('');
    }
  });

  it('lista vazia ou setor vazio: sem sugestão', () => {
    expect(sugerirSetorLabpoints('TI', [])).toBe('');
    expect(sugerirSetorLabpoints('', SETORES_LABPOINTS)).toBe('');
  });

  it('também casa pelo rótulo, para um setor criado depois no LabPoints', () => {
    expect(sugerirSetorLabpoints('Comercial', [{ slug: 'vendas_2', label: 'Comercial' }])).toBe('vendas_2');
  });
});

describe('podeRepetirLabpoints', () => {
  it.each<[StatusLabpoints, boolean]>([
    ['indisponivel', true],
    ['incerto', true],
    ['nao_configurado', true],
    ['recusado', true],
    ['setor_invalido', true],
    ['ja_existe', false],
    ['criado', false],
  ])('%s → %s', (status, esperado) => {
    expect(podeRepetirLabpoints({ status, mensagem: '' })).toBe(esperado);
  });
});
