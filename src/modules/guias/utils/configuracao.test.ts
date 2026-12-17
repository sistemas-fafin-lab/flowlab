import { describe, expect, it } from 'vitest';
import {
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
