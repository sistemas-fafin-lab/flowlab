import { describe, expect, it } from 'vitest';
import type { EventoGuia, Guia } from '../types';
import { formatarDataHora, intervaloDoPeriodo, mesesAnteriores, rotuloPeriodo } from './datas';
import { ROTULO_TAREFA, ehCodRequisicao, motivoTransicaoInvalida, semAcento } from './dominio';
import { colunasDaVisao, gerarCsv, nomeArquivo, tabelaGuias, tabelaHistorico } from './exportacao';
import { casaBusca, contarPorAba, conveniosDaLista, filtrarSemAba, nomeConvenio, precisamDeAtencao } from './filtros';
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

  it('"hoje" começa à meia-noite de Brasília, não UTC', () => {
    const { inicio, fim } = intervaloDoPeriodo('hoje', new Date('2026-12-07T02:00:00Z'));
    expect(inicio.toISOString()).toBe('2026-12-06T03:00:00.000Z');
    expect(fim.toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });

  it('7 dias inclui hoje e os 6 anteriores', () => {
    const { inicio, fim } = intervaloDoPeriodo('7dias', new Date('2026-12-07T15:00:00Z'));
    expect(inicio.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(fim.toISOString()).toBe('2026-12-08T03:00:00.000Z');
  });

  it('mês específico e virada de ano', () => {
    const { inicio, fim } = intervaloDoPeriodo('mes:2026-12');
    expect(inicio.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(fim.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(() => intervaloDoPeriodo('mes:xx' as never)).toThrow();
  });

  it('meses anteriores, do mais recente ao mais antigo', () => {
    const meses = mesesAnteriores(2, new Date('2026-01-15T12:00:00Z'));
    expect(meses).toEqual([
      { valor: 'mes:2025-12', rotulo: 'dezembro/2025' },
      { valor: 'mes:2025-11', rotulo: 'novembro/2025' },
    ]);
    expect(rotuloPeriodo('mes:2026-03')).toBe('março/2026');
    expect(rotuloPeriodo('7dias')).toBe('Últimos 7 dias');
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
});

describe('filtros', () => {
  const intervalo = intervaloDoPeriodo('hoje', new Date('2026-12-07T15:00:00Z'));
  const filtros = { busca: '', convenio: '', intervalo, soDoLogin: null };

  it('pendências ficam sempre visíveis; o período só limita Recebido', () => {
    const antiga = '2026-10-01T12:00:00Z';
    const lista = [
      guia({ id: 'a', status: 'aguardando', data_referencia: antiga }),
      guia({ id: 'b', status: 'devolvido', data_referencia: antiga }),
      guia({ id: 'c', status: 'recebido', data_referencia: antiga }),
      guia({ id: 'd', status: 'recebido' }),
    ];
    expect(filtrarSemAba(lista, filtros).map((g) => g.id)).toEqual(['a', 'b', 'd']);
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
    expect(conveniosDaLista([guia({ convenio_nome: 'Unimed' }), guia({ convenio_nome: 'Amil' }), guia()])).toEqual(['Amil', 'Unimed']);
  });

  it('contadores por aba e precisam de atenção', () => {
    const lista = [guia({ status: 'aguardando' }), guia({ status: 'devolvido' }), guia({ status: 'nao_recebido' })];
    expect(contarPorAba(lista)).toEqual({ todas: 3, aguardando: 1, recebido: 0, nao_recebido: 1, devolvido: 1 });
    expect(precisamDeAtencao(lista)).toHaveLength(2);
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
    expect(colunasDaVisao('recebimento').map((c) => c.titulo).slice(0, 5)).toEqual(['Requisição', 'Paciente', 'Data de envio', 'Convênio', 'Status']);
    expect(colunasDaVisao('consulta').map((c) => c.titulo).slice(0, 5)).toEqual(['Requisição', 'Paciente', 'Convênio', 'Admitida', 'Status no Faturamento']);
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
