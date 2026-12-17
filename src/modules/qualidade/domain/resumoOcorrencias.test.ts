import { describe, expect, it } from 'vitest';
import { anosDisponiveis, resumoPeriodo, type RegistroResumo } from './resumoOcorrencias.js';

let n = 0;
const reg = (
  data_fato: string | null,
  o: { classificacao?: RegistroResumo['classificacao']; setor?: string; motivo?: string; status?: RegistroResumo['status']; envolvidos?: [string, string | null][] } = {},
): RegistroResumo => ({
  id: `r${++n}`,
  numero: `OC-${n}`,
  status: o.status ?? 'concluida',
  classificacao: o.classificacao ?? null,
  data_fato,
  criado_em: '2026-12-16T10:00:00Z', // importados: criados hoje, fato antigo
  motivo_nome: o.motivo ?? null,
  departamento: o.setor ? { nome: o.setor } : null,
  envolvidos: (o.envolvidos ?? []).map(([id, medida]) => ({ colaborador_id: id, colaborador_nome: id.toUpperCase(), medida_nome: medida })),
});

const base = [
  reg('2025-03-10', { classificacao: 'baixo', motivo: 'Troca de lâminas', setor: 'Histologia', envolvidos: [['ana', null]] }),
  reg('2026-01-05', { classificacao: 'alto', motivo: 'Troca de lâminas', setor: 'Histologia', envolvidos: [['ana', 'Advertência'], ['bia', null]] }),
  reg('2026-02-10', { classificacao: 'critico', motivo: 'Cadastro', setor: 'Recepção', envolvidos: [['ana', 'Suspensão']] }),
  reg('2026-02-20', { classificacao: 'baixo', motivo: 'Cadastro', setor: 'Recepção', envolvidos: [['caio', null]] }),
  reg('2026-02-25', { classificacao: 'alto', status: 'cancelada', envolvidos: [['caio', null]] }),
  reg(null, { status: 'rascunho' }), // sem data: cai na criação (dez/2026)
];

describe('resumoPeriodo', () => {
  it('ano todo pela data do fato, sem canceladas', () => {
    const r = resumoPeriodo(base, 2026, null);
    expect(r.total).toBe(4);
    expect(r.meses.map((m) => m.total)).toEqual([1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(r.meses[1]).toMatchObject({ altoCritico: 1, comMedida: 1, envolvidos: 2 });
    expect(r.anterior).toEqual({ rotulo: '2025', total: 1 });
    expect(r.anoAnterior).toBeNull();
    expect(r.pctAltoCritico).toBe(67); // 2 de 3 classificados
    expect(r.porMotivo).toEqual([
      { rotulo: 'Cadastro', valor: 2 },
      { rotulo: 'Sem motivo', valor: 1 },
      { rotulo: 'Troca de lâminas', valor: 1 },
    ]);
    expect(r.porMedida).toEqual([
      { rotulo: 'Sem medida', valor: 2 },
      { rotulo: 'Advertência', valor: 1 },
      { rotulo: 'Suspensão', valor: 1 },
    ]);
  });

  it('reincidente é quem aparece em 2+ registros no período', () => {
    const r = resumoPeriodo(base, 2026, null);
    expect(r.envolvidos).toBe(3);
    expect(r.reincidentes.map((c) => [c.colaborador_id, c.registros.length])).toEqual([['ana', 2]]);
    expect(resumoPeriodo(base, 2026, 2).reincidentes).toEqual([]);
  });

  it('mês: compara com o anterior e com o mesmo mês do ano passado só quando há dados', () => {
    const fev = resumoPeriodo(base, 2026, 2);
    expect(fev.total).toBe(2);
    expect(fev.anterior).toEqual({ rotulo: 'jan/2026', total: 1 });
    // Dados só desde mar/2025: fev/2025 não tem cobertura; mar/2025 tem.
    expect(fev.anoAnterior).toBeNull();
    expect(resumoPeriodo(base, 2026, 3).anoAnterior).toEqual({ rotulo: 'mar/2025', total: 1 });
    expect(resumoPeriodo(base.slice(1), 2026, 1).anterior).toBeNull();
  });

  it('motivos além do top viram "Outros"', () => {
    const muitos = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((m) => reg('2026-05-01', { motivo: m }));
    const r = resumoPeriodo(muitos, 2026, null, 5);
    expect(r.porMotivo).toHaveLength(6);
    expect(r.porMotivo[5]).toEqual({ rotulo: 'Outros', valor: 2 });
  });

  it('anos disponíveis incluem o atual', () => {
    expect(anosDisponiveis(base, 2026)).toEqual([2026, 2025]);
  });
});
