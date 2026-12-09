import { describe, expect, it } from 'vitest';
import {
  dataSerialExcelParaIso,
  normalizarLinhaDaPlanilha,
  prepararImportacaoDeProdutos,
} from './importacaoPlanilha';

describe('dataSerialExcelParaIso', () => {
  it('converte seriais conhecidos do Excel para YYYY-MM-DD', () => {
    expect(dataSerialExcelParaIso(25569)).toBe('1970-01-01');
    expect(dataSerialExcelParaIso(45658)).toBe('2025-01-01');
  });
});

describe('normalizarLinhaDaPlanilha', () => {
  it('remove espaços e minúsculas nas chaves e troca vazio/undefined/NaN por null', () => {
    expect(
      normalizarLinhaDaPlanilha({
        ' Name ': 'Luva',
        'Unit Price': '12,50',
        'Min Stock': '',
        Batch: undefined,
        Extra: Number.NaN,
        Quantity: 0,
      }),
    ).toEqual({
      name: 'Luva',
      unitprice: '12,50',
      minstock: null,
      batch: null,
      extra: null,
      quantity: 0,
    });
  });
});

describe('prepararImportacaoDeProdutos', () => {
  it('recusa planilha quando alguma linha não tem campo obrigatório', () => {
    expect(
      prepararImportacaoDeProdutos(
        [{ Name: 'Luva', Code: 'LUV01', Category: 'general' }],
        [],
      ),
    ).toEqual({ ok: false, motivo: 'campos_obrigatorios' });

    expect(
      prepararImportacaoDeProdutos(
        [{ Name: 'Luva', Code: '', Category: 'general', Quantity: 5 }],
        [],
      ),
    ).toEqual({ ok: false, motivo: 'campos_obrigatorios' });
  });

  it('aceita quantidade zero como campo obrigatório preenchido', () => {
    const res = prepararImportacaoDeProdutos(
      [{ Name: 'Luva', Code: 'LUV01', Category: 'general', Quantity: 0 }],
      [],
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.itens).toHaveLength(1);
      expect(res.itens[0].quantidadeInicial).toBe(0);
      expect(res.itens[0].registro.quantity).toBe(0);
    }
  });

  it('pula códigos que já existem e monta os novos com quantity 0 e quantidadeInicial separada', () => {
    const res = prepararImportacaoDeProdutos(
      [
        {
          ' Name ': 'Produto Existente',
          Code: 'EXIST01',
          Category: 'general',
          Quantity: 10,
        },
        {
          Name: 'Luva Látex',
          Code: 'LUV02',
          Category: 'technical',
          Quantity: '1.250',
          Unit: 'cx',
          Supplier: 'Fornecedor A',
          Batch: 'L123',
          entry_date: 45658,
          expiration_date: '2027-06-30',
          Location: 'Estoque',
          'Min Stock': '50',
          'Unit Price': '12,50',
          invoiceNumber: 'NF-99',
          isWithholding: 'Sim',
          supplier_name: 'Fornecedor A Ltda',
        },
      ],
      ['EXIST01'],
    );

    expect(res).toEqual({
      ok: true,
      itens: [
        {
          quantidadeInicial: 1250,
          registro: {
            name: 'Luva Látex',
            code: 'LUV02',
            category: 'technical',
            quantity: 0,
            unit: 'cx',
            supplier: 'Fornecedor A',
            batch: 'L123',
            entry_date: '2025-01-01',
            expiration_date: '2027-06-30',
            location: 'Estoque',
            min_stock: 50,
            unit_price: 12.5,
            invoicenumber: 'NF-99',
            iswithholding: true,
            supplier_name: 'Fornecedor A Ltda',
          },
        },
      ],
    });
  });

  it('trata isWithholding booleano e texto diferente de sim corretamente', () => {
    const res = prepararImportacaoDeProdutos(
      [
        { Name: 'A', Code: 'A1', Category: 'general', Quantity: 1, isWithholding: true },
        { Name: 'B', Code: 'B1', Category: 'general', Quantity: 1, isWithholding: 'não' },
      ],
      [],
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.itens[0].registro.iswithholding).toBe(true);
      expect(res.itens[1].registro.iswithholding).toBe(false);
    }
  });
});
