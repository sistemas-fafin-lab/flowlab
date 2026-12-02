import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { decodificarTextoCsv, lerPlanilhaImportada } from './leituraPlanilha';

const CSV = 'TUSS;Nome do Exame; Valor \r\n40301060;Ácido ascórbico (vitamina C);R$ 25,12\r\n40301150;AMÔNIA;R$ 8,38\r\n';

const linhas = (wb: XLSX.WorkBook) =>
  XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });

const utf8 = (texto: string) => new TextEncoder().encode(texto);

// Windows-1252 coincide com Latin-1 nas letras acentuadas do português.
const windows1252 = (texto: string) => Uint8Array.from(texto, (c) => c.charCodeAt(0));

describe('lerPlanilhaImportada', () => {
  it('CSV em UTF-8 sem BOM mantém os acentos (antes virava "Ãcido")', () => {
    const l = linhas(lerPlanilhaImportada(utf8(CSV)));
    expect(l[1][1]).toBe('Ácido ascórbico (vitamina C)');
    expect(l[2][1]).toBe('AMÔNIA');
  });

  it('CSV em UTF-8 com BOM não deixa o BOM no primeiro cabeçalho', () => {
    const l = linhas(lerPlanilhaImportada(utf8('﻿' + CSV)));
    expect(l[0][0]).toBe('TUSS');
    expect(l[1][1]).toBe('Ácido ascórbico (vitamina C)');
  });

  it('CSV em Windows-1252 (Excel pt-BR) mantém os acentos', () => {
    const l = linhas(lerPlanilhaImportada(windows1252(CSV)));
    expect(l[1][1]).toBe('Ácido ascórbico (vitamina C)');
    expect(l[2][1]).toBe('AMÔNIA');
  });

  it('separa as colunas por ponto e vírgula e mantém o valor como texto pt-BR', () => {
    const l = linhas(lerPlanilhaImportada(utf8(CSV)));
    expect(l[1]).toEqual(['40301060', 'Ácido ascórbico (vitamina C)', 'R$ 25,12']);
  });

  it('valor pt-BR de CSV fica como texto, sem virar número americano (21,29 virava 2129)', () => {
    const l = linhas(lerPlanilhaImportada(utf8('TUSS;Valor\r\n1;21,29\r\n2;1.234,56\r\n3;01/12/2026\r\n')));
    expect(l.slice(1).map((r) => r[1])).toEqual(['21,29', '1.234,56', '01/12/2026']);
  });

  it('.xlsx continua sendo lido como planilha binária', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['TUSS', 'Nome do Exame'], ['1', 'Cálcio iônico']]), 'P');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    expect(linhas(lerPlanilhaImportada(bytes))[1][1]).toBe('Cálcio iônico');
  });
});

describe('decodificarTextoCsv', () => {
  it('cai para Windows-1252 quando os bytes não são UTF-8 válido', () => {
    expect(decodificarTextoCsv(windows1252('Cálcio'))).toBe('Cálcio');
  });
});
