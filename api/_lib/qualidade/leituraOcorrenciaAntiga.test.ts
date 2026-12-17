import { describe, expect, it } from 'vitest';
import { casarColaborador, lerExtracao, type ColaboradorRh } from './leituraOcorrenciaAntiga.js';

const HISTO = 'dep-histo';
const colaboradores: ColaboradorRh[] = [
  { id: 'c1', nome: 'Sophia Martins Rocha', departamento_id: HISTO, status: 'ativo' },
  { id: 'c2', nome: 'Sophia Alves', departamento_id: 'dep-atend', status: 'desligado' },
  { id: 'c3', nome: 'Cristina Souza', departamento_id: HISTO, status: 'ativo' },
];

describe('casarColaborador', () => {
  it('primeiro nome: prefere o departamento da ocorrência e lista os outros', () => {
    const r = casarColaborador('Sophia', colaboradores, HISTO);
    expect(r.colaborador_id).toBe('c1');
    expect(r.candidatos.map((c) => c.id)).toEqual(['c1', 'c2']);
  });
  it('sem departamento e empate: não escolhe sozinho', () => {
    const r = casarColaborador('Sophia', colaboradores.map((c) => ({ ...c, status: 'ativo' })), null);
    expect(r.colaborador_id).toBeNull();
  });
  it('nome inexistente: sem candidatos', () => {
    expect(casarColaborador('Eduarda', colaboradores, HISTO)).toEqual({ nome: 'Eduarda', candidatos: [], colaborador_id: null });
  });
  it('ignora acentos e caixa', () => {
    expect(casarColaborador('CRISTÍNA', colaboradores, null).colaborador_id).toBe('c3');
  });
});

describe('lerExtracao', () => {
  const listas = {
    motivos: [{ id: 'm1', nome: 'FALHA DE IDENTIFICAÇÃO' }],
    departamentos: [{ id: HISTO, nome: 'Histologia' }],
    colaboradores,
  };

  it('documento no modelo padrão (troca de lâminas)', () => {
    const resposta = JSON.stringify({
      titulo: 'TROCA DE LÂMINAS ENTRE PACIENTES DURANTE O PROCESSAMENTO HISTOLÓGICO',
      data_fato: '2026-08-25', registrado_originalmente_por: 'Eduarda Fabri',
      requisicoes: ['0103003144006', '0103003145003'], motivo_id: 'm1', departamento_id: HISTO,
      descricao: 'TROCA DE LÂMINAS... Durante a realização dos novos cortes...', providencias_imediatas: null,
      analise: 'Falha sequencial de identificação', impactos: 'Retrabalho. Tempo dedicado: 1 hora.',
      classificacao: 'critico', justificativa: 'Troca de materiais entre duas pacientes.',
      medida_epoca: 'Advertência', envolvidos: ['Sophia', 'Cristina', 'Sophia'], assinado: true,
    });
    const r = lerExtracao(resposta, listas)!;
    expect(r.requisicoes).toEqual(['0103003144006', '0103003145003']);
    expect(r.classificacao).toBe('critico');
    expect(r.medida_epoca).toBe('Advertência');
    expect(r.envolvidos.map((e) => e.colaborador_id)).toEqual(['c1', 'c3']);
    expect(r.assinado).toBe(true);
  });

  it('ids fora das listas, data inválida e risco desconhecido viram null', () => {
    const r = lerExtracao(JSON.stringify({ data_fato: '25/08/2026', motivo_id: 'x', departamento_id: 'y', classificacao: 'grave', envolvidos: [], requisicoes: [] }), listas)!;
    expect([r.data_fato, r.motivo_id, r.departamento_id, r.classificacao]).toEqual([null, null, null, null]);
    expect(r.assinado).toBe(false);
  });

  it('JSON inválido: null', () => {
    expect(lerExtracao('oops', listas)).toBeNull();
  });
});
