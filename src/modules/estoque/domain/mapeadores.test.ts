import { describe, expect, it } from 'vitest';
import {
  colunasEpi,
  extrairCaminhoAnexo,
  mapMovementRow,
  mapProductRow,
  mapQuotationRows,
  mapRequestRow,
  mapSupplierRow,
  mapSupplierRows,
} from './mapeadores';

describe('mapProductRow', () => {
  it('converte a linha de products e calcula o valor total pela quantidade e preço', () => {
    const produto = mapProductRow({
      id: 'p1', name: 'Luva', code: 'L1', category: 'general', quantity: 4, unit: 'cx',
      supplier: 'ACME', batch: 'B1', entry_date: '2026-01-01', expiration_date: '2027-01-01',
      location: 'A1', min_stock: 2, status: 'active', unit_price: 12.5, invoicenumber: 'NF9',
      iswithholding: true, supplier_id: 's1', supplier_name: 'ACME Ltda',
      is_epi: true, epi_identificacao_tipo: 'CA', epi_identificacao_numero: '123',
      epi_identificacao_validade: '2027-05-01',
    });

    expect(produto).toEqual({
      id: 'p1', name: 'Luva', code: 'L1', category: 'general', quantity: 4, unit: 'cx',
      supplier: 'ACME', batch: 'B1', entryDate: '2026-01-01', expirationDate: '2027-01-01',
      location: 'A1', minStock: 2, status: 'active', unitPrice: 12.5, totalValue: 50,
      invoiceNumber: 'NF9', isWithholding: true, supplierId: 's1', supplierName: 'ACME Ltda',
      isEpi: true, epiTipo: 'CA', epiNumero: '123', epiValidade: '2027-05-01',
    });
  });

  it('sem preço, nota, retenção ou fornecedor usa os padrões vazios', () => {
    const produto = mapProductRow({
      id: 'p2', name: 'X', code: 'X', category: 'technical', quantity: 3, unit: 'un',
      supplier: '', batch: '', entry_date: '', expiration_date: '', location: '', min_stock: 0,
      status: 'active', unit_price: null, invoicenumber: null, iswithholding: null,
      supplier_id: null, supplier_name: null,
    });

    expect(produto).toMatchObject({
      unitPrice: 0, totalValue: 0, invoiceNumber: '', isWithholding: false, supplierId: '', supplierName: '',
      isEpi: false, epiTipo: '',
    });
  });
});

describe('mapMovementRow', () => {
  it('converte a linha e troca local nulo por undefined', () => {
    expect(mapMovementRow({
      id: 'm1', product_id: 'p1', product_name: 'Luva', type: 'transfer', reason: 'internal-transfer',
      quantity: 3, date: '2026-06-01', request_id: 'r1', authorized_by: 'Ana', notes: 'n',
      from_location_id: 'l1', to_location_id: null, unit_price: 2,
    })).toEqual({
      id: 'm1', productId: 'p1', productName: 'Luva', type: 'transfer', reason: 'internal-transfer',
      quantity: 3, date: '2026-06-01', requestId: 'r1', authorizedBy: 'Ana', notes: 'n',
      fromLocationId: 'l1', toLocationId: undefined, unitPrice: 2, totalValue: 6,
    });
  });

  it('sem preço o valor total é 0', () => {
    const m = mapMovementRow({
      id: 'm2', product_id: 'p', product_name: 'p', type: 'in', reason: 'purchase', quantity: 5,
      date: '2026-06-01', unit_price: null,
    });
    expect(m).toMatchObject({ unitPrice: 0, totalValue: 0 });
  });
});

describe('mapRequestRow', () => {
  const linha = {
    id: 'r1', type: 'SM', items: null, reason: 'Falta', requested_by: 'Ana',
    requested_by_user_id: undefined, request_date: '2026-06-01', status: 'pending', priority: null,
    approved_by: null, approval_date: null, notes: null, department: 'TI', supplier_id: null,
    supplier_name: null, received_by: null, attachment_url: null, attachment_name: null,
    attachments: null, approver_id: undefined, decided_without_approver: null,
    rejection_comment: undefined, approver: { name: 'Bia' },
  };

  it('preenche os padrões, o nome do aprovador e se tem assinatura', () => {
    const r = mapRequestRow(linha, new Set(['r1']));
    expect(r).toMatchObject({
      items: [], priority: 'standard', requestedByUserId: null, approverId: null,
      approverName: 'Bia', decidedWithoutApprover: false, rejectionComment: null,
      hasReceiverSignature: true, attachments: [],
    });
    expect(mapRequestRow({ ...linha, approver: null }, new Set()).approverName).toBeNull();
    expect(mapRequestRow(linha, new Set()).hasReceiverSignature).toBe(false);
  });

  it('usa a lista de anexos quando houver', () => {
    const anexos = [{ url: 'https://x/a.pdf', name: 'a.pdf' }];
    const r = mapRequestRow({ ...linha, attachments: anexos, attachment_url: 'https://x/velho.pdf' }, new Set());
    expect(r.attachments).toEqual(anexos);
  });

  it('sem lista de anexos cai no anexo único legado (attachment_url)', () => {
    const r = mapRequestRow({ ...linha, attachments: [], attachment_url: 'https://x/velho.pdf', attachment_name: null }, new Set());
    expect(r.attachments).toEqual([{ url: 'https://x/velho.pdf', name: '' }]);
    expect(r.attachmentUrl).toBe('https://x/velho.pdf');
  });
});

describe('mapSupplierRow / mapSupplierRows', () => {
  const linha = {
    id: 's1', name: 'ACME', cnpj: '1', email: 'a@x', phone: '9', address: 'Rua',
    contactperson: undefined, contact_person: 'Caio', products: ['luva'], status: 'active' as const,
    created_at: 'c', updated_at: 'u',
  };

  it('converte a linha, aceitando o contato na coluna antiga ou na nova', () => {
    expect(mapSupplierRow(linha)).toEqual({
      id: 's1', name: 'ACME', cnpj: '1', email: 'a@x', phone: '9', address: 'Rua',
      contactPerson: 'Caio', products: ['luva'], status: 'active', createdAt: 'c', updatedAt: 'u',
    });
    expect(mapSupplierRow({ ...linha, contactperson: 'Antigo' }).contactPerson).toBe('Antigo');
  });

  it('remove fornecedores repetidos pelo id, mantendo o primeiro e a ordem', () => {
    const lista = mapSupplierRows([
      linha,
      { ...linha, id: 's2', name: 'Beta' },
      { ...linha, name: 'ACME repetida' },
    ]);
    expect(lista.map(s => [s.id, s.name])).toEqual([['s1', 'ACME'], ['s2', 'Beta']]);
  });
});

describe('mapQuotationRows', () => {
  it('junta a cada cotação os seus itens', () => {
    const cotacao = (id: string) => ({
      id, request_id: 'r', product_id: 'p', product_name: 'Luva', requested_quantity: 10,
      status: 'open', selected_supplier_id: null, selected_price: null,
      selected_delivery_time: null, created_by: 'Sistema', created_at: 'c', updated_at: 'u',
    });
    const item = (id: string, quotation_id: string) => ({
      id, quotation_id, supplier_id: 's', supplier_name: 'S', unit_price: 1, total_price: 10,
      delivery_time: 5, notes: null, status: 'pending', submitted_at: null, created_at: 'c',
    });

    const cotacoes = mapQuotationRows([cotacao('q1'), cotacao('q2')], [item('i1', 'q1'), item('i2', 'q1'), item('i3', 'q9')]);

    expect(cotacoes.map(q => [q.id, q.items.map(i => i.id)])).toEqual([['q1', ['i1', 'i2']], ['q2', []]]);
    expect(cotacoes[0]).toMatchObject({ requestId: 'r', productName: 'Luva', requestedQuantity: 10, createdBy: 'Sistema' });
    expect(cotacoes[0].items[0]).toEqual({
      id: 'i1', quotationId: 'q1', supplierId: 's', supplierName: 'S', unitPrice: 1, totalPrice: 10,
      deliveryTime: 5, notes: null, status: 'pending', submittedAt: null, createdAt: 'c',
    });
  });
});

describe('colunasEpi', () => {
  it('só leva os campos informados, e texto vazio vira NULL', () => {
    expect(colunasEpi({ isEpi: true, epiTipo: '', epiNumero: '42' })).toEqual({
      is_epi: true, epi_identificacao_tipo: null, epi_identificacao_numero: '42',
    });
    expect(colunasEpi({})).toEqual({});
  });
});

describe('extrairCaminhoAnexo', () => {
  it('tira o caminho do arquivo no bucket a partir da URL pública, decodificado', () => {
    expect(extrairCaminhoAnexo(
      'https://proj.supabase.co/storage/v1/object/public/request-attachments/123_ab%20c.pdf',
    )).toBe('123_ab c.pdf');
  });

  it('URL de outro lugar não tem caminho', () => {
    expect(extrairCaminhoAnexo('https://exemplo.com/arquivo.pdf')).toBeNull();
  });
});
