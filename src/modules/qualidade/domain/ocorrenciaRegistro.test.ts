import { describe, expect, it } from 'vitest';
import type { Documento, Envolvido, Registro } from '../ocorrenciaRegistros.js';
import { contagemPainel, diasAtraso, hojeSaoPaulo, pendentesDeCiencia, registroFinalAtual, termoDoEnvolvido } from './ocorrenciaRegistro.js';

const envolvido = (id: string, recusa_motivo: string | null = null): Envolvido => ({
  id,
  colaborador_id: id,
  colaborador_nome: id,
  manifestacao: null,
  recusa_motivo,
  recusa_registrada_em: null,
  recusa_origem: recusa_motivo ? 'supervisor' : null,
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

  it('painel conta por setor, risco e mês, sem cancelados', () => {
    const reg = (setor: string | null, classificacao: 'baixo' | 'alto' | null, data_fato: string | null, status = 'com_supervisor') => ({
      status: status as Registro['status'],
      classificacao,
      data_fato,
      criado_em: '2026-12-02T10:00:00Z',
      departamento: setor ? { nome: setor } : null,
    });
    const c = contagemPainel(
      [
        reg('Coleta', 'baixo', '2026-12-01'),
        reg('Coleta', 'alto', '2026-11-20'),
        reg('Cadastro', null, null),
        reg(null, 'baixo', '2026-06-30'),
        reg('Coleta', 'alto', '2026-12-05', 'cancelada'),
      ],
      '2026-12-14',
    );
    expect(c.porSetor).toEqual([
      { rotulo: 'Coleta', valor: 2 },
      { rotulo: 'Cadastro', valor: 1 },
      { rotulo: 'Sem setor', valor: 1 },
    ]);
    expect(c.porRisco).toEqual([
      { rotulo: 'Baixo', valor: 2 },
      { rotulo: 'Alto', valor: 1 },
      { rotulo: 'A definir', valor: 1 },
    ]);
    expect(c.porMes.map((m) => m.mes)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(c.porMes.map((m) => m.valor)).toEqual([0, 0, 0, 0, 1, 2]);
  });
});
