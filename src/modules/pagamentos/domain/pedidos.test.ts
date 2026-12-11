import { describe, expect, it } from 'vitest';
import { mapPaymentRequestRow, montarPatchStatusPagamento, type LinhaPedido } from './pedidos';

const AGORA = '2026-12-11T10:00:00.000Z';

const linha: LinhaPedido = {
  id: 'p1',
  codigo: 'PED-11/12/2026-001',
  codigo_compacto: '111226001',
  tipo_solicitacao: 'PAGAMENTO',
  documento_numero: 'NF 10',
  fornecedor: 'ACME',
  cpf_cnpj: '00.000.000/0001-00',
  valor_total: 150.5,
  forma_pagamento: 'PIX',
  dados_pagamento: 'chave',
  descricao_detalhada: 'Compra',
  solicitado_por: 'Ana',
  solicitante_id: 'u1',
  autorizado_por: 'Carla',
  autorizado_por_id: 'u2',
  autorizado_em: '2026-12-10T11:00:00.000Z',
  rejeitado_por: null,
  data_pagamento: '2026-12-15',
  email_usuario: 'ana@exemplo.com',
  department: 'Financeiro',
  status: 'pending',
  pdf_url: null,
  attachment_url: null,
  attachment_name: null,
  attachments: [{ url: 'https://x/a.pdf', name: 'a.pdf' }],
  created_at: '2026-12-10T09:00:00.000Z',
  updated_at: '2026-12-10T11:00:00.000Z',
  approved_by: null,
  approval_date: null,
  rejection_reason: null,
};

describe('mapPaymentRequestRow', () => {
  it('converte a linha de payment_requests', () => {
    expect(mapPaymentRequestRow(linha)).toEqual({
      id: 'p1',
      codigo: 'PED-11/12/2026-001',
      codigoCompacto: '111226001',
      tipoSolicitacao: 'PAGAMENTO',
      documentoNumero: 'NF 10',
      fornecedor: 'ACME',
      cpfCnpj: '00.000.000/0001-00',
      valorTotal: 150.5,
      formaPagamento: 'PIX',
      dadosPagamento: 'chave',
      descricaoDetalhada: 'Compra',
      solicitadoPor: 'Ana',
      solicitanteId: 'u1',
      autorizadoPor: 'Carla',
      autorizadoPorId: 'u2',
      autorizadoEm: '2026-12-10T11:00:00.000Z',
      rejeitadoPor: undefined,
      dataPagamento: '2026-12-15',
      emailUsuario: 'ana@exemplo.com',
      department: 'Financeiro',
      status: 'pending',
      pdfUrl: null,
      attachmentUrl: null,
      attachmentName: null,
      attachments: [{ url: 'https://x/a.pdf', name: 'a.pdf' }],
      createdAt: '2026-12-10T09:00:00.000Z',
      updatedAt: '2026-12-10T11:00:00.000Z',
      approvedBy: null,
      approvalDate: null,
      rejectionReason: null,
    });
  });

  it('ids e datas da autorização ausentes viram undefined (pedidos anteriores a 20/10)', () => {
    const pedido = mapPaymentRequestRow({
      ...linha,
      solicitante_id: null,
      autorizado_por_id: null,
      autorizado_em: null,
    });
    expect(pedido.solicitanteId).toBeUndefined();
    expect(pedido.autorizadoPorId).toBeUndefined();
    expect(pedido.autorizadoEm).toBeUndefined();
  });

  it('pedido antigo, só com attachment_url, vira lista de um anexo', () => {
    const pedido = mapPaymentRequestRow({
      ...linha,
      attachments: [],
      attachment_url: 'https://x/antigo.pdf',
      attachment_name: 'antigo.pdf',
    });
    expect(pedido.attachments).toEqual([{ url: 'https://x/antigo.pdf', name: 'antigo.pdf' }]);
  });

  it('anexo antigo sem nome fica com nome vazio', () => {
    const pedido = mapPaymentRequestRow({ ...linha, attachments: null, attachment_url: 'https://x/b.pdf', attachment_name: null });
    expect(pedido.attachments).toEqual([{ url: 'https://x/b.pdf', name: '' }]);
  });

  it('a lista nova vence o campo antigo', () => {
    const pedido = mapPaymentRequestRow({ ...linha, attachment_url: 'https://x/antigo.pdf' });
    expect(pedido.attachments).toEqual([{ url: 'https://x/a.pdf', name: 'a.pdf' }]);
  });

  it('sem anexo nenhum devolve lista vazia', () => {
    expect(mapPaymentRequestRow({ ...linha, attachments: null }).attachments).toEqual([]);
  });
});

describe('montarPatchStatusPagamento', () => {
  it('sem dados grava só o status e updated_at', () => {
    expect(montarPatchStatusPagamento('paid', {}, AGORA)).toEqual({
      status: 'paid',
      updated_at: AGORA,
    });
  });

  it('aprovação grava quem aprovou e quando', () => {
    expect(montarPatchStatusPagamento('approved', { approvedBy: 'Dani' }, AGORA)).toEqual({
      status: 'approved',
      updated_at: AGORA,
      approved_by: 'Dani',
      approval_date: AGORA,
    });
  });

  it('rejeição grava o motivo e quem rejeitou', () => {
    expect(
      montarPatchStatusPagamento('rejected', { rejectionReason: 'Sem nota', rejeitadoPor: 'Dani' }, AGORA),
    ).toEqual({
      status: 'rejected',
      updated_at: AGORA,
      rejection_reason: 'Sem nota',
      rejeitado_por: 'Dani',
    });
  });
});
