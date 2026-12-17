import { describe, expect, it } from 'vitest';
import type { AcAgendamento, AcLaudo } from '../types';
import { LAUDO_STATUS_KEY } from '../types';
import {
  cruzamentoAgendamentosParaLaudo,
  filtrarAgendamentosParaLaudo,
  filtrarEOrdenarLaudos,
  postosDosLaudos,
  progressoExames,
  validarContagemManualLaudo,
  validarExamesTotalOpcional,
  type AgendamentoBaseParaLaudo,
} from './laudos';

const agBase = (override: Partial<AgendamentoBaseParaLaudo> = {}): AgendamentoBaseParaLaudo => ({
  id: 'ag-1',
  paciente_nome: 'Maria Silva',
  local_posto: 'Posto Centro',
  data_hora: '2026-12-10T09:00:00.000Z',
  status: 'coletado',
  ...override,
});

const agFull = (override: Partial<AcAgendamento> = {}): AcAgendamento => ({
  id: 'ag-1',
  labhub_id: 'lh-1',
  paciente_nome: 'Maria Silva',
  paciente_telefone: null,
  posto_id: 'p-1',
  local_posto: 'Posto Centro',
  data_hora: '2026-12-10T09:00:00.000Z',
  status: 'coletado',
  recebido_em: '2026-12-10T08:00:00.000Z',
  updated_at: '2026-12-10T08:00:00.000Z',
  ...override,
});

const laudo = (override: Partial<AcLaudo> = {}): AcLaudo => ({
  id: 'l-1',
  agendamento_id: 'ag-1',
  status: LAUDO_STATUS_KEY.AGUARDA_LIBERACAO,
  exames_concluidos: 1,
  exames_total: 3,
  nota: null,
  criado_por: 'Ana',
  criado_em: '2026-12-10T10:00:00.000Z',
  atualizado_em: '2026-12-10T10:00:00.000Z',
  liberado_em: null,
  ...override,
});

describe('cruzamentoAgendamentosParaLaudo', () => {
  it('exclui agendamentos que já possuem laudo e agrega a contagem de exames', () => {
    const agendamentos = [
      agBase({ id: 'ag-1', paciente_nome: 'Com laudo' }),
      agBase({ id: 'ag-2', paciente_nome: 'Com 3 exames' }),
      agBase({ id: 'ag-3', paciente_nome: 'Sem exames' }),
    ];
    const laudosExistentes = [{ agendamento_id: 'ag-1' }];
    const examesRows = [
      { agendamento_id: 'ag-1' },
      { agendamento_id: 'ag-2' },
      { agendamento_id: 'ag-2' },
      { agendamento_id: 'ag-2' },
    ];

    expect(cruzamentoAgendamentosParaLaudo(agendamentos, laudosExistentes, examesRows)).toEqual([
      { ...agendamentos[1], exames_count: 3 },
      { ...agendamentos[2], exames_count: 0 },
    ]);
  });
});

describe('filtrarAgendamentosParaLaudo', () => {
  const lista = [
    { ...agBase({ id: 'abc-123', paciente_nome: 'Carlos Souza', local_posto: 'Asa Sul' }), exames_count: 2 },
    { ...agBase({ id: 'def-456', paciente_nome: 'Beatriz Lima', local_posto: 'Taguatinga' }), exames_count: 1 },
  ];

  it('filtra por nome, posto ou ID sem distinção de caixa e limita o resultado', () => {
    expect(filtrarAgendamentosParaLaudo(lista, 'carlos').map((a) => a.id)).toEqual(['abc-123']);
    expect(filtrarAgendamentosParaLaudo(lista, 'TAGUATINGA').map((a) => a.id)).toEqual(['def-456']);
    expect(filtrarAgendamentosParaLaudo(lista, '456').map((a) => a.id)).toEqual(['def-456']);
    expect(filtrarAgendamentosParaLaudo(lista, '   ', 1).map((a) => a.id)).toEqual(['abc-123']);
  });
});

describe('progressoExames', () => {
  it('devolve 0 quando o total é zero ou negativo', () => {
    expect(progressoExames(0, 0)).toBe(0);
    expect(progressoExames(2, 0)).toBe(0);
  });

  it('arredonda o percentual para o inteiro mais próximo', () => {
    expect(progressoExames(1, 3)).toBe(33);
    expect(progressoExames(2, 3)).toBe(67);
    expect(progressoExames(4, 4)).toBe(100);
  });
});

describe('postosDosLaudos', () => {
  it('extrai postos distintos usando posto_id com fallback para local_posto', () => {
    const laudos = [
      laudo({ id: 'l-1', agendamento_id: 'ag-1' }),
      laudo({ id: 'l-2', agendamento_id: 'ag-2' }),
      laudo({ id: 'l-3', agendamento_id: 'ag-3' }),
    ];
    const agendamentos = [
      agFull({ id: 'ag-1', posto_id: 'p-1', local_posto: 'Centro' }),
      agFull({ id: 'ag-2', posto_id: 'p-1', local_posto: 'Centro' }),
      agFull({ id: 'ag-3', posto_id: null, local_posto: 'Avulso' }),
    ];

    expect(postosDosLaudos(laudos, agendamentos)).toEqual([
      { id: 'p-1', nome: 'Centro' },
      { id: 'Avulso', nome: 'Avulso' },
    ]);
  });
});

describe('filtrarEOrdenarLaudos', () => {
  const ags = [
    agFull({ id: 'ag-1', posto_id: 'p-1', local_posto: 'Centro', paciente_nome: 'Érica Alves' }),
    agFull({ id: 'ag-2', posto_id: 'p-1', local_posto: 'Centro', paciente_nome: 'Amanda Costa' }),
    agFull({ id: 'ag-3', posto_id: 'p-2', local_posto: 'Norte', paciente_nome: 'Eduardo Dias' }),
  ];
  const ls = [
    laudo({ id: 'l-1', agendamento_id: 'ag-1', nota: 'urgente' }),
    laudo({ id: 'l-2', agendamento_id: 'ag-2', nota: null }),
    laudo({ id: 'l-3', agendamento_id: 'ag-3', nota: 'conferido' }),
  ];

  it('ordena alfabeticamente em pt-BR ignorando acento e caixa', () => {
    const res = filtrarEOrdenarLaudos(ls, ags, { postoSel: '', busca: '' });
    expect(res.map((l) => l.id)).toEqual(['l-2', 'l-3', 'l-1']);
  });

  it('filtra por posto selecionado', () => {
    const res = filtrarEOrdenarLaudos(ls, ags, { postoSel: 'p-2', busca: '' });
    expect(res.map((l) => l.id)).toEqual(['l-3']);
  });

  it('filtra por busca em nome do paciente, posto, id do agendamento ou nota', () => {
    expect(filtrarEOrdenarLaudos(ls, ags, { postoSel: '', busca: 'urgente' }).map((l) => l.id)).toEqual(['l-1']);
    expect(filtrarEOrdenarLaudos(ls, ags, { postoSel: '', busca: 'norte' }).map((l) => l.id)).toEqual(['l-3']);
    expect(filtrarEOrdenarLaudos(ls, ags, { postoSel: '', busca: 'ag-2' }).map((l) => l.id)).toEqual(['l-2']);
  });
});

describe('validarContagemManualLaudo', () => {
  it('aceita contagens válidas inclusive iguais e zero', () => {
    expect(validarContagemManualLaudo('0', '0')).toEqual({ ok: true, concluidos: 0, total: 0 });
    expect(validarContagemManualLaudo('2', '5')).toEqual({ ok: true, concluidos: 2, total: 5 });
    expect(validarContagemManualLaudo('3', '3')).toEqual({ ok: true, concluidos: 3, total: 3 });
  });

  it.each([
    ['abc', '5', 'Informe um número válido de exames concluídos.'],
    ['-1', '5', 'Informe um número válido de exames concluídos.'],
    ['2', 'xyz', 'Informe um número válido de exames total.'],
    ['2', '-1', 'Informe um número válido de exames total.'],
    ['4', '3', 'Exames concluídos não pode ser maior que o total.'],
  ])('recusa (%s, %s)', (concl, total, erro) => {
    expect(validarContagemManualLaudo(concl, total)).toEqual({ ok: false, erro });
  });
});

describe('validarExamesTotalOpcional', () => {
  it('devolve undefined quando em branco', () => {
    expect(validarExamesTotalOpcional('   ')).toEqual({ ok: true, total: undefined });
  });

  it('aceita zero e positivos', () => {
    expect(validarExamesTotalOpcional('0')).toEqual({ ok: true, total: 0 });
    expect(validarExamesTotalOpcional('4')).toEqual({ ok: true, total: 4 });
  });

  it('recusa negativo ou não numérico', () => {
    expect(validarExamesTotalOpcional('-2')).toEqual({
      ok: false,
      erro: 'Informe um número válido para exames total.',
    });
    expect(validarExamesTotalOpcional('abc')).toEqual({
      ok: false,
      erro: 'Informe um número válido para exames total.',
    });
  });
});
