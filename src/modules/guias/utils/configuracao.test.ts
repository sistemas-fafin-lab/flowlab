import { describe, expect, it } from 'vitest';
import {
  formatarResumoImportacao,
  intervaloImportacao,
  periodoPadraoImportacao,
  proximaOrdemMotivo,
  resolverSugestoesMotivo,
  validarFonteExcluida,
} from './configuracao';

describe('validarFonteExcluida', () => {
  it('aceita código inteiro positivo e nome preenchido, removendo espaços das pontas', () => {
    expect(validarFonteExcluida(' 1025 ', '  NEXUS  ')).toEqual({
      ok: true,
      fonte: { id_fonte_pagadora: 1025, nome: 'NEXUS' },
    });
  });

  it('recusa código vazio, zero, negativo, decimal ou não numérico e nome em branco', () => {
    const casos: [string, string][] = [
      ['', 'NEXUS'],
      ['   ', 'NEXUS'],
      ['0', 'NEXUS'],
      ['-7', 'NEXUS'],
      ['12.5', 'NEXUS'],
      ['abc', 'NEXUS'],
      ['1025', ''],
      ['1025', '   '],
    ];

    for (const [id, nome] of casos) {
      expect(validarFonteExcluida(id, nome)).toEqual({
        ok: false,
        erro: 'Informe o código da fonte pagadora no apLIS e o nome.',
      });
    }
  });
});

describe('proximaOrdemMotivo', () => {
  it('começa em 10 quando ainda não há motivos cadastrados', () => {
    expect(proximaOrdemMotivo([])).toBe(10);
  });

  it('soma 10 sobre a maior ordem existente', () => {
    expect(proximaOrdemMotivo([{ ordem: 10 }, { ordem: 25 }])).toBe(35);
    expect(proximaOrdemMotivo([{ ordem: 40 }, { ordem: 10 }])).toBe(50);
  });
});

describe('resolverSugestoesMotivo', () => {
  it('usa os motivos ativos vindos do banco quando há pelo menos um', () => {
    expect(resolverSugestoesMotivo(['Falta carimbo', 'Guia rasurada'])).toEqual([
      'Falta carimbo',
      'Guia rasurada',
    ]);
  });

  it('cai nos 8 motivos padrão quando a lista vem vazia, nula ou indefinida', () => {
    const esperadas = [
      'Falta senha de autorização',
      'Falta assinatura do paciente',
      'Pedido médico divergente',
      'Pedido médico sem carimbo e/ou assinatura',
      'Guia sem assinatura',
      'Biópsia com código errado',
      'Guia não veio no malote',
      'Veio só a cópia da guia',
    ];
    expect(resolverSugestoesMotivo([])).toEqual(esperadas);
    expect(resolverSugestoesMotivo(null)).toEqual(esperadas);
    expect(resolverSugestoesMotivo(undefined)).toEqual(esperadas);
  });
});

describe('importação manual (datas e resumo)', () => {
  it('calcula o período padrão de 7 dias no relógio de Brasília (não UTC)', () => {
    // 02:00 UTC de 07/12 ainda é 23:00 de 06/12 em Brasília.
    expect(periodoPadraoImportacao(new Date('2026-12-07T02:00:00Z'))).toEqual({
      desde: '2026-11-29',
      ate: '2026-12-06',
    });
  });

  it('converte De/Até em dias inteiros de Brasília e devolve null para datas vazias ou invertidas', () => {
    expect(intervaloImportacao('2026-12-06', '2026-12-06')).toEqual({
      desdeIso: '2026-12-06T03:00:00.000Z',
      ateIso: '2026-12-07T03:00:00.000Z',
    });
    expect(intervaloImportacao('2026-12-01', '2026-12-07')).toEqual({
      desdeIso: '2026-12-01T03:00:00.000Z',
      ateIso: '2026-12-08T03:00:00.000Z',
    });
    expect(intervaloImportacao('', '2026-12-07')).toBeNull();
    expect(intervaloImportacao('2026-12-01', '')).toBeNull();
    expect(intervaloImportacao('invalida', '2026-12-07')).toBeNull();
    expect(intervaloImportacao('2026-12-08', '2026-12-07')).toBeNull();
  });

  it('formata o resumo da importação para sucesso, erro com mensagem e outros status', () => {
    expect(
      formatarResumoImportacao([
        { fonte: 'admissao', status: 'ok', lidas: 42, importadas: 7 },
        { fonte: 'aplis', status: 'ok', lidas: 10, importadas: 3 },
      ]),
    ).toBe('Sistema de Admissão: 42 lidas, 7 novas na fila · Backup do apLIS: 10 lidas, 3 novas na fila');

    expect(
      formatarResumoImportacao([
        { fonte: 'admissao', status: 'erro', lidas: 0, importadas: 0, erro: 'Tempo esgotado' },
        { fonte: 'aplis', status: 'nao_configurado', lidas: 0, importadas: 0 },
      ]),
    ).toBe('Sistema de Admissão: Tempo esgotado · Backup do apLIS: nao_configurado');
  });
});
