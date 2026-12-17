import { describe, expect, it } from 'vitest';
import { conteudoRegistroFinal, conteudoTermo, desenharPdf, type DadosRegistroFinal, type DadosTermo } from './pdfOcorrencia.js';

const termo: DadosTermo = {
  registro_id: 'r1',
  envolvido_id: 'e1',
  numero: 'OC-2026-0001',
  data_fato: '2026-12-09',
  motivo_nome: 'Convênio cadastrado como particular',
  descricao: 'Convênio como Particular.',
  orientacao: 'Conferir carteirinha.',
  supervisor_nome: 'Ana Paula Mendes',
  colaborador_nome: 'Fernanda Alves',
  manifestacao: null,
  signatarios: [
    { papel: 'colaborador', user_profile_id: 'u1', nome: 'Fernanda Alves', email: 'fernanda@lab.test' },
    { papel: 'supervisor', user_profile_id: 'u2', nome: 'Ana Paula Mendes', email: 'ana@lab.test' },
  ],
};

const final: DadosRegistroFinal = {
  registro: {
    id: 'r1', numero: 'OC-2026-0001', data_fato: '2026-12-09', unidade: null, motivo_nome: 'Convênio', cod_requisicao: null,
    departamento_nome: 'Cadastro', descricao: 'Desc.', providencias_imediatas: null, impactos: 'Glosa.', classificacao: 'medio',
    justificativa_classificacao: 'Já ocorreu.', criado_por_nome: 'Marina', supervisor_nome: 'Ana', analise_supervisor: 'Cadastro antigo.',
    conversa_realizada: true, orientacao: 'Conferir.', precisa_treinamento: false, resolucao_supervisor: 'Revisei.',
    acoes_tomadas: ['Treinamento'], prazo_supervisor_em: '2026-12-16',
  },
  envolvidos: [
    { nome: 'Fernanda', manifestacao: 'Concordo.', recusa_motivo: null, recusa_origem: null, ciencia_em: '2026-12-14T13:00:00Z', classificacao: 'medio', medida_nome: 'Advertência escrita' },
    { nome: 'Bruno', manifestacao: null, recusa_motivo: 'Não concordo.', recusa_origem: 'autentique', ciencia_em: null },
  ],
  eventos: [{ acao: 'enviado_supervisor', autor_nome: 'Marina', ocorrido_em: '2026-12-11T12:00:00Z', justificativa: null }],
  signatarios: [
    { papel: 'supervisor', user_profile_id: 'u2', nome: 'Ana', email: 'ana@lab.test' },
    { papel: 'qualidade', user_profile_id: 'u3', nome: 'Marina', email: 'marina@lab.test' },
    { papel: 'diretoria', user_profile_id: 'u4', nome: 'Helena', email: 'helena@lab.test' },
  ],
};

const texto = (c: { secoes: { titulo: string; linhas: string[] }[] }) => c.secoes.flatMap((s) => [s.titulo, ...s.linhas]).join('\n');

describe('PDFs da ocorrência', () => {
  it('termo leva só o colaborador, sem análise nem classificação', () => {
    const t = texto(conteudoTermo(termo));
    expect(t).toContain('Fernanda Alves');
    expect(t).toContain('Conferir carteirinha.');
    expect(t).toContain('Sem manifestação.');
    expect(t).not.toMatch(/Classificação|Análise/);
  });

  it('termo mostra só a medida do próprio colaborador', () => {
    const t = texto(conteudoTermo({ ...termo, classificacao: 'alto', medida_nome: 'Advertência escrita' }));
    expect(t).toContain('Classificação: Alto');
    expect(t).toContain('Medida aplicada: Advertência escrita');
    expect(t).not.toContain('Bruno');
  });

  it('registro final segue as seções do POP-QL-01 e mostra recusa e ciência', () => {
    const c = conteudoRegistroFinal(final);
    expect(c.secoes.map((s) => s.titulo.replace(/ \(.*\)$/, ''))).toEqual([
      '1. Identificação', '2. Descrição', '3. Impactos', '4. Classificação e justificativa', '5. Tratativa do supervisor',
      '6. Ciência dos envolvidos', '7. Resolução', '8. Ações tomadas', '9. Linha do tempo', 'Assinaturas',
    ]);
    const t = texto(c);
    expect(t).toContain('Bruno: recusa (no Autentique) — Não concordo.');
    expect(t).toContain('Classificação: Médio');
    expect(t).toContain('Fernanda: Médio · medida: Advertência escrita');
    expect(t).toContain('Bruno: — · medida: nenhuma');
    expect(t).toContain('Enviado ao supervisor · Marina');
  });

  it('desenha um PDF', () => {
    const pdf = desenharPdf(conteudoRegistroFinal(final));
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});
