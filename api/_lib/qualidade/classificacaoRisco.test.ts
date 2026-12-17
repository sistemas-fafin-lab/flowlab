import { describe, expect, it } from 'vitest';
import {
  contarReincidencia, degrauBase, escolherEscada, historicoNaJanela, lerSugestao, montarPedidoClassificacao,
  subtrairMeses, type Degrau, type OcorrenciaHistorico,
} from './classificacaoRisco.js';

const oc = (p: Partial<OcorrenciaHistorico>): OcorrenciaHistorico => ({
  registro_id: 'r', numero: 'OC-2026-0001', data_fato: '2026-08-01', status: 'concluida', origem: 'flowlab',
  motivo_id: 'm1', motivo_nome: 'FALHA DE IDENTIFICAÇÃO', descricao: 'x', classificacao: 'alto', medida_nome: null, ...p,
});

const escada: Degrau[] = [
  { id: 'd1', nome: 'Orientação verbal', ordem: 1, descricao: null, reincidencias_a_partir: 0, risco_minimo: 'baixo' },
  { id: 'd2', nome: 'Advertência escrita', ordem: 2, descricao: null, reincidencias_a_partir: 1, risco_minimo: 'medio' },
  { id: 'd3', nome: 'Suspensão', ordem: 3, descricao: null, reincidencias_a_partir: 2, risco_minimo: 'alto' },
];

describe('subtrairMeses', () => {
  it('ajusta o fim do mês', () => {
    expect(subtrairMeses('2026-12-16', 12)).toBe('2025-12-16');
    expect(subtrairMeses('2026-03-31', 1)).toBe('2026-02-28');
  });
});

describe('historicoNaJanela', () => {
  const hist = [
    oc({ registro_id: 'a', data_fato: '2026-08-01' }),
    oc({ registro_id: 'b', data_fato: '2025-10-01' }), // 14 meses antes
    oc({ registro_id: 'c', status: 'cancelada' }),
    oc({ registro_id: 'd', status: 'rascunho' }),
    oc({ registro_id: 'atual' }),
    oc({ registro_id: 'e', data_fato: '2026-11-01', origem: 'importada' }),
  ];
  it('fica com a janela, sem canceladas, rascunhos nem o próprio registro, mais recente primeiro', () => {
    const r = historicoNaJanela(hist, { hoje: '2026-12-16', janelaMeses: 12, registroAtualId: 'atual' });
    expect(r.map((h) => h.registro_id)).toEqual(['e', 'a']);
  });
});

describe('contarReincidencia', () => {
  it('mesmo motivo pesa 1 e outro motivo pesa ½', () => {
    const h = [oc({ motivo_id: 'm1' }), oc({ motivo_id: 'm2' }), oc({ motivo_id: 'm3' }), oc({ motivo_id: 'm4' })];
    expect(contarReincidencia(h, 'm1')).toEqual({ total: 4, mesmoMotivo: 1, efetiva: 2 });
  });
});

describe('escolherEscada', () => {
  it('prefere a do colaborador e cai na da ocorrência', () => {
    expect(escolherEscada(escada, []).origem).toBe('colaborador');
    expect(escolherEscada([], escada).origem).toBe('ocorrencia');
    expect(escolherEscada([], []).degraus).toEqual([]);
  });
});

describe('degrauBase', () => {
  it('maior degrau atingido pela reincidência e pelo risco', () => {
    expect(degrauBase(escada, 0, 'critico')?.id).toBe('d1');
    expect(degrauBase(escada, 1, 'medio')?.id).toBe('d2');
    expect(degrauBase(escada, 5, 'medio')?.id).toBe('d2'); // suspensão pede risco alto
    expect(degrauBase(escada, 5, 'critico')?.id).toBe('d3');
  });
});

describe('lerSugestao', () => {
  it('aceita medida da escada', () => {
    expect(lerSugestao('{"risco":"alto","medida_id":"d2","justificativa":"ok"}', escada, 1))
      .toEqual({ risco: 'alto', medida_id: 'd2', justificativa: 'ok', medida_corrigida: false });
  });
  it('troca id inventado pelo degrau-base', () => {
    expect(lerSugestao('{"risco":"critico","medida_id":"xx","justificativa":"ok"}', escada, 2))
      .toMatchObject({ medida_id: 'd3', medida_corrigida: true });
  });
  it('sem escada, sem medida', () => {
    expect(lerSugestao('{"risco":"baixo","medida_id":"d1","justificativa":"ok"}', [], 0)?.medida_id).toBeNull();
  });
  it('recusa resposta sem risco válido ou sem justificativa', () => {
    expect(lerSugestao('{"risco":"grave","medida_id":null,"justificativa":"x"}', escada, 0)).toBeNull();
    expect(lerSugestao('{"risco":"baixo","medida_id":null,"justificativa":" "}', escada, 0)).toBeNull();
    expect(lerSugestao('não é json', escada, 0)).toBeNull();
  });
});

describe('montarPedidoClassificacao', () => {
  it('inclui reincidência, escada e POPs, com o de critérios primeiro e sem repetir', () => {
    const criterios = { notion_page_id: 'p0', titulo: 'Gestão de Ocorrências', pasta: 'Gestão da Qualidade', conteudo: 'Crítico: troca de amostra', notion_editado_em: null };
    const { conteudo, popsUsados } = montarPedidoClassificacao({
      motivoNome: 'FALHA DE IDENTIFICAÇÃO', setorOcorrencia: 'Histologia', setorColaborador: 'Histologia',
      descricao: 'Troca de lâminas', colaboradorNome: 'Sophia', historico: [oc({})],
      reincidencia: { total: 1, mesmoMotivo: 1, efetiva: 1 }, janelaMeses: 12, degraus: escada,
      popCriterios: criterios,
      pops: [criterios, { notion_page_id: 'p1', titulo: 'Inclusão e Corte', pasta: 'Histologia', conteudo: 'Conferir bloco', notion_editado_em: null }],
    });
    expect(conteudo).toContain('reincidência efetiva 1');
    expect(conteudo).toContain('id d2 · degrau 2 · Advertência escrita');
    expect(conteudo.indexOf('POP de critérios')).toBeLessThan(conteudo.indexOf('POP do setor'));
    expect(popsUsados.map((p) => p.notion_page_id)).toEqual(['p0', 'p1']);
  });
});
