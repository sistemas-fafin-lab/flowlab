import { describe, expect, it } from 'vitest';
import type { Documento, Envolvido, Registro } from '../ocorrenciaRegistros.js';
import { diasAtraso, hojeSaoPaulo, pendentesDeCiencia, registroFinalAtual, termoDoEnvolvido } from './ocorrenciaRegistro.js';

const envolvido = (id: string, recusa_motivo: string | null = null): Envolvido => ({
  id,
  colaborador_id: id,
  colaborador_nome: id,
  manifestacao: null,
  recusa_motivo,
  recusa_registrada_em: null,
  recusa_origem: recusa_motivo ? 'supervisor' : null,
  classificacao: null,
  medida_id: null,
  medida_nome: null,
  justificativa: null,
  ia_sugestao: null,
  ia_divergencia_justificativa: null,
});

let seq = 0;
const doc = (tipo: Documento['tipo'], status: Documento['status'], envolvido_id: string | null, versao = 1): Documento => ({
  id: `d${++seq}`,
  tipo,
  envolvido_id,
  versao,
  status,
  signatarios: [],
  caminho_pdf_assinado: null,
  cancelamento_pendente: false,
  criado_em: `2026-12-1${seq % 10}T12:00:00Z`,
});

describe('registro de ocorrência', () => {
  it('um só prazo vale do envio até a resolução concluída', () => {
    expect(diasAtraso({ status: 'com_supervisor', prazo_supervisor_em: '2026-12-16' }, '2026-12-16')).toBe(0);
    expect(diasAtraso({ status: 'com_supervisor', prazo_supervisor_em: '2026-12-16' }, '2026-12-18')).toBe(2);
    expect(diasAtraso({ status: 'com_colaborador', prazo_supervisor_em: '2026-12-16' }, '2026-12-18')).toBe(2);
    expect(diasAtraso({ status: 'aguardando_resolucao', prazo_supervisor_em: '2026-12-16' }, '2026-12-18')).toBe(2);
    expect(diasAtraso({ status: 'validacao_final', prazo_supervisor_em: '2026-12-16' }, '2026-12-18')).toBe(0);
    expect(diasAtraso({ status: 'com_supervisor', prazo_supervisor_em: null }, '2026-12-18')).toBe(0);
  });

  it('pendentes de ciência: sem termo assinado nem recusa; termo cancelado ou recusado não conta', () => {
    const r = {
      envolvidos: [envolvido('a'), envolvido('b'), envolvido('c', 'Recusou'), envolvido('d'), envolvido('e')],
      documentos: [
        doc('termo_ciencia', 'assinado', 'a'),
        doc('termo_ciencia', 'em_andamento', 'b'),
        doc('termo_ciencia', 'cancelado', 'd'),
        doc('termo_ciencia', 'recusado', 'e'),
      ],
    };
    expect(pendentesDeCiencia(r).map((e) => e.id)).toEqual(['b', 'd', 'e']);
    expect(termoDoEnvolvido(r, 'e')).toBeUndefined();
  });

  it('Registro final atual ignora o cancelado e o de versão anterior', () => {
    const cancelado = doc('registro_final', 'cancelado', null, 1);
    const antigo = doc('registro_final', 'recusado', null, 1);
    const atual = doc('registro_final', 'em_andamento', null, 2);
    expect(registroFinalAtual({ versao: 2, documentos: [cancelado, antigo, atual] })).toBe(atual);
    expect(registroFinalAtual({ versao: 2, documentos: [cancelado, antigo] })).toBeUndefined();
  });

  it('hoje é a data de São Paulo, não a de UTC', () => {
    expect(hojeSaoPaulo(new Date('2026-12-12T01:30:00Z'))).toBe('2026-12-11');
  });

});
