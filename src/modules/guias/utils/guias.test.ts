import { describe, expect, it } from 'vitest';
import type { EventoGuia, Guia } from '../types';
import { atalhosDeData, diaLab, formatarDataHora, intervaloDeDias, resumoDias } from './datas';
import { ROTULO_TAREFA, avaliarEnvio, ehCodRequisicao, lerBipe, motivoTransicaoInvalida, semAcento, setorDoUsuario } from './dominio';
import { colunasDaVisao, gerarCsv, nomeArquivo, tabelaGuias, tabelaHistorico } from './exportacao';
import { agruparPorEnvio, casaBusca, contarPorAba, FILTROS_VAZIOS, filtrarSemAba, NAO_CONFERIDAS, nomeConvenio, opcoes, placarPorSetor, precisamDeAtencao } from './filtros';
import { montarMensagemTarefa, montarObsConclusao } from './mensagemTarefa';

function guia(p: Partial<Guia> = {}): Guia {
  return {
    id: 'g1',
    cod_requisicao: '0010000000001',
    paciente_nome: 'João da Silva',
    id_fonte_pagadora: 1025,
    fonte_pagadora_nome: 'FONTE X',
    id_convenio: 7,
    convenio_nome: 'Unimed',
    admitida_em: '2026-12-07T13:00:00Z',
    admitida_por_login: 'maria.s',
    admitida_por_nome: 'Maria',
    origem: 'admissao',
    status: 'aguardando',
    motivo: null,
    conferida_em: null,
    conferida_por_nome: null,
    tarefa_cod_aplis: null,
    tarefa_situacao: 'nenhuma',
    clinica_nome: 'CLAFS',
    setor: 'admissao',
    envio_id: null,
    enviada_em: null,
    enviada_por_nome: null,
    data_referencia: '2026-12-07T13:00:00Z',
    created_at: '2026-12-07T13:00:00Z',
    ...p,
  };
}

describe('datas (relógio de Brasília)', () => {
  it('formata no fuso do laboratório', () => {
    expect(formatarDataHora('2026-12-07T02:30:00Z')).toBe('06/12/2026 23:30');
    expect(formatarDataHora(null)).toBe('');
    expect(formatarDataHora('lixo')).toBe('');
  });

  it('dias contam no relógio de Brasília, não UTC', () => {
    expect(diaLab(0, new Date('2026-12-07T02:00:00Z'))).toBe('2026-12-06');
    expect(diaLab(-6, new Date('2026-12-07T15:00:00Z'))).toBe('2026-12-01');
    const { inicio, fim } = intervaloDeDias('2026-12-06', '2026-12-06');
    expect(inicio?.toISOString()).toBe('2026-12-06T03:00:00.000Z');
    expect(fim?.toISOString()).toBe('2026-12-07T03:00:00.000Z');
    expect(intervaloDeDias('', '')).toEqual({ inicio: null, fim: null });
  });

  it('atalhos e resumo do filtro de data', () => {
    const atalhos = atalhosDeData(new Date('2026-12-03T15:00:00Z'));
    expect(atalhos.map((a) => a.rotulo)).toEqual(['Qualquer data', 'Hoje', 'Ontem', 'Últimos 7 dias', 'Este mês']);
    expect(atalhos[4]).toEqual({ rotulo: 'Este mês', de: '2026-12-01', ate: '2026-12-03' });
    expect(resumoDias('', '')).toBe('Qualquer data');
    expect(resumoDias('2026-12-03', '2026-12-03')).toBe('Em 03/12');
    expect(resumoDias('2026-12-01', '2026-12-03')).toBe('De 01/12 a 03/12');
  });
});

describe('domínio', () => {
  it('nº da requisição tem exatamente 13 dígitos', () => {
    expect(ehCodRequisicao(' 0010000000001 ')).toBe(true);
    expect(ehCodRequisicao('001000000000')).toBe(false);
    expect(ehCodRequisicao('00100000000012')).toBe(false);
    expect(ehCodRequisicao('001000000000a')).toBe(false);
  });

  it('busca ignora acento e caixa', () => {
    expect(semAcento('  JOÃO Conceição ')).toBe('joao conceicao');
  });

  it('com tarefa aberta no apLIS a guia só sai para Recebido', () => {
    expect(motivoTransicaoInvalida('devolvido', 'nao_recebido', 'criada')).toMatch(/só sai/);
    expect(motivoTransicaoInvalida('devolvido', 'recebido', 'criada')).toBeNull();
    expect(motivoTransicaoInvalida('devolvido', 'nao_recebido', 'falhou')).toBeNull();
    expect(motivoTransicaoInvalida('recebido', 'recebido', 'nenhuma')).toMatch(/já está/);
  });

  it('Recebido só é desmarcado pelo supervisor do Faturamento', () => {
    expect(motivoTransicaoInvalida('recebido', 'aguardando', 'nenhuma')).toMatch(/supervisor/);
    expect(motivoTransicaoInvalida('recebido', 'devolvido', 'nenhuma')).toMatch(/supervisor/);
    expect(motivoTransicaoInvalida('recebido', 'aguardando', 'nenhuma', true)).toBeNull();
    expect(motivoTransicaoInvalida('aguardando', 'recebido', 'nenhuma')).toBeNull();
  });

  it('bipe: 13 dígitos com ou sem separadores é código; letra é busca', () => {
    expect(lerBipe(' 0200063117008\r')).toEqual({ tipo: 'codigo', cod: '0200063117008' });
    expect(lerBipe('*0200063117008*')).toEqual({ tipo: 'codigo', cod: '0200063117008' });
    expect(lerBipe('200063117008')).toEqual({ tipo: 'digitos', digitos: '200063117008' });
    // leitor que descarta o zero inicial: só no Enter vira código
    expect(lerBipe('200063117008', true)).toEqual({ tipo: 'codigo', cod: '0200063117008' });
    expect(lerBipe('20006311700', true)).toEqual({ tipo: 'digitos', digitos: '20006311700' });
    expect(lerBipe('João')).toEqual({ tipo: 'texto' });
    expect(lerBipe('')).toEqual({ tipo: 'texto' });
  });

  it('setor do usuário: apLIS manda, cargo do FlowLab desempata', () => {
    expect(setorDoUsuario([2], 'Atendimento')).toBe('admissao');
    expect(setorDoUsuario([24, 5], null)).toBe('atendimento');
    expect(setorDoUsuario([2, 24], 'Atendimento - Recepção')).toBe('atendimento');
    expect(setorDoUsuario([], 'Admissão')).toBe('admissao');
    expect(setorDoUsuario([5], 'Faturamento')).toBeNull();
  });

  it('envio do Atendimento: nova, reenvio ou recusa', () => {
    const base = { status: 'aguardando' as const, setor: null, envio_id: null, enviada_por_nome: null };
    expect(avaliarEnvio(null)).toEqual({ ok: true, reenvio: false });
    expect(avaliarEnvio(base)).toEqual({ ok: true, reenvio: false });
    expect(avaliarEnvio({ ...base, setor: 'admissao' })).toMatchObject({ ok: false });
    expect(avaliarEnvio({ ...base, status: 'recebido' })).toMatchObject({ ok: false });
    expect(avaliarEnvio({ ...base, setor: 'atendimento', envio_id: 'e1', enviada_por_nome: 'Camila' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/Camila/) });
    expect(avaliarEnvio({ ...base, status: 'devolvido', setor: 'atendimento', envio_id: 'e1' })).toEqual({ ok: true, reenvio: true });
  });
});

describe('filtros', () => {
  const filtros = FILTROS_VAZIOS;

  it('filtra por clínica, quem enviou, quem recebeu e setor', () => {
    const lista = [
      guia({ id: 'a', clinica_nome: 'Ecomed' }),
      guia({ id: 'b', enviada_por_nome: 'Camila', setor: 'atendimento', envio_id: 'e1' }),
      guia({ id: 'c', status: 'recebido', conferida_por_nome: 'Raquel', setor: null }),
    ];
    const ids = (f: Partial<typeof filtros>) => filtrarSemAba(lista, { ...filtros, ...f }).map((g) => g.id);
    expect(ids({ clinica: 'Ecomed' })).toEqual(['a']);
    expect(ids({ enviadoPor: 'Camila' })).toEqual(['b']);
    expect(ids({ enviadoPor: 'Maria' })).toEqual(['a', 'c']);
    expect(ids({ recebidoPor: 'Raquel' })).toEqual(['c']);
    expect(ids({ recebidoPor: NAO_CONFERIDAS })).toEqual(['a', 'b']);
    expect(ids({ setor: 'sem' })).toEqual(['c']);
    expect(ids({ setor: 'atendimento' })).toEqual(['b']);
  });

  it('busca por dígitos casa o nº; texto casa o paciente sem acento', () => {
    expect(casaBusca(guia(), '00001')).toBe(true);
    expect(casaBusca(guia(), 'joao')).toBe(true);
    expect(casaBusca(guia(), 'maria')).toBe(false);
  });

  it('"Só as que eu admiti" compara o login sem caixa', () => {
    const lista = [guia({ id: 'a' }), guia({ id: 'b', admitida_por_login: 'outro' })];
    expect(filtrarSemAba(lista, { ...filtros, soDoLogin: 'MARIA.S' }).map((g) => g.id)).toEqual(['a']);
  });

  it('convênio cai na fonte pagadora quando falta', () => {
    expect(nomeConvenio({ convenio_nome: null, fonte_pagadora_nome: 'FONTE X' })).toBe('FONTE X');
    expect(nomeConvenio({ convenio_nome: ' ', fonte_pagadora_nome: null })).toBe('Sem convênio');
    expect(opcoes([guia({ convenio_nome: 'Unimed' }), guia({ convenio_nome: 'Amil' }), guia()], nomeConvenio)).toEqual(['Amil', 'Unimed']);
  });

  it('contadores por aba, por setor e precisam de atenção', () => {
    const lista = [guia({ status: 'aguardando' }), guia({ status: 'devolvido', setor: 'atendimento' }), guia({ status: 'nao_recebido', setor: null })];
    expect(contarPorAba(lista)).toEqual({ todas: 3, aguardando: 1, recebido: 0, nao_recebido: 1, devolvido: 1 });
    const p = placarPorSetor([...lista, guia({ status: 'recebido' })]);
    expect(p.todos).toMatchObject({ enviadas: 4, recebidas: 1 });
    expect(p.admissao).toMatchObject({ enviadas: 2, recebidas: 1, aguardando: 1 });
    expect(p.atendimento).toMatchObject({ enviadas: 1, devolvidas: 1 });
    expect(p.sem).toMatchObject({ enviadas: 1, naoRecebidas: 1 });
    expect(precisamDeAtencao(lista)).toHaveLength(2);
  });

  it('agrupa por envio bipado e, sem envio, por quem admitiu e dia', () => {
    const grupos = agruparPorEnvio([
      guia({ id: 'a', cod_requisicao: '0000000000002' }),
      guia({ id: 'b', cod_requisicao: '0000000000001' }),
      guia({ id: 'c', envio_id: 'e1', setor: 'atendimento', enviada_por_nome: 'Camila', enviada_em: '2026-12-08T12:10:00Z', data_referencia: '2026-12-08T12:10:00Z' }),
      guia({ id: 'd', data_referencia: '2026-12-06T13:00:00Z' }),
    ]);
    expect(grupos.map((g) => g.titulo)).toEqual(['Envio de Camila', 'Aprovadas na admissão por Maria', 'Aprovadas na admissão por Maria']);
    expect(grupos[0]).toMatchObject({ bipado: true, setor: 'atendimento', quando: '08/12/2026 09:10' });
    expect(grupos[1].guias.map((g) => g.id)).toEqual(['b', 'a']);
  });
});

describe('texto da tarefa no apLIS', () => {
  it('monta o texto com os dados da guia', () => {
    const texto = montarMensagemTarefa({
      status: 'devolvido',
      codRequisicao: '0010000000001',
      paciente: 'João',
      convenio: null,
      motivo: '  Falta assinatura ',
      admitidaPor: 'Maria',
      admitidaEm: '2026-12-07T13:00:00Z',
      conferidaPor: null,
      conferidaEm: null,
    });
    expect(texto.split('\n')).toEqual([
      'Guia devolvida',
      'Req. 0010000000001 · João · convênio não informado',
      'Motivo: Falta assinatura',
      'Admitida por Maria em 07/12/2026 10:00',
      'Conferida por não informado',
    ]);
  });

  it('observação de conclusão', () => {
    expect(montarObsConclusao('2026-12-07T13:00:00Z', 'Ana')).toBe('Guia recebida no Faturamento em 07/12/2026 10:00 por Ana');
  });
});

describe('exportação', () => {
  it('colunas seguem a ordem de cada tela', () => {
    expect(colunasDaVisao('recebimento').map((c) => c.titulo).slice(0, 5)).toEqual(['Requisição', 'Paciente', 'Data de envio', 'Convênio', 'Clínica']);
    expect(colunasDaVisao('consulta').map((c) => c.titulo).slice(0, 5)).toEqual(['Requisição', 'Paciente', 'Convênio', 'Clínica', 'Setor']);
  });

  it('exporta só as guias passadas (já filtradas)', () => {
    const tabela = tabelaGuias([guia({ status: 'devolvido', motivo: 'x', tarefa_situacao: 'criada', tarefa_cod_aplis: '123' })], colunasDaVisao('recebimento'));
    expect(tabela).toHaveLength(2);
    expect(tabela[1]).toContain('Devolvido');
    expect(tabela[1]).toContain(`${ROTULO_TAREFA.criada} 123`);
  });

  it('histórico ordena por requisição e data e rotula a tarefa', () => {
    const ev = (p: Partial<EventoGuia>): EventoGuia => ({
      id: 1, guia_id: 'g1', tipo: 'status', status_anterior: null, status_novo: null, motivo: null, usuario_nome: null, dados: null, criado_em: '2026-12-07T13:00:00Z', ...p,
    });
    const tabela = tabelaHistorico(
      [ev({ tipo: 'tarefa_criada', dados: { cod_tarefa: '99' }, criado_em: '2026-12-07T14:00:00Z' }), ev({ status_anterior: 'aguardando', status_novo: 'devolvido' })],
      new Map([['g1', '0010000000001']]),
    );
    expect(tabela[1][3]).toBe('Mudança de status');
    expect(tabela[1][5]).toBe('Devolvido');
    expect(tabela[2][7]).toBe('Tarefa criada no apLIS 99');
  });

  it('CSV com BOM, ";" e aspas', () => {
    const csv = gerarCsv([['a', 'b;c'], ['d"e', 'f\ng']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('a;"b;c"\r\n"d""e";"f\ng"');
  });

  it('nome do arquivo usa a data de Brasília', () => {
    expect(nomeArquivo('consulta', 'csv', new Date('2026-12-07T02:00:00Z'))).toBe('situacao-guias-2026-12-06.csv');
  });
});
