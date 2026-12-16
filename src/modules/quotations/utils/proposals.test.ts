import { describe, expect, it } from 'vitest';
import {
  planLegacyItems,
  priceProposal,
  proposalChangeError,
  proposalFieldsRow,
  proposalItemRows,
  renameLegacyItems,
  statusAfterNewProposal,
} from './proposals';

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

const cotacaoItens = [
  { id: 'i1', productName: 'Luva', quantity: 10, unit: 'cx' },
  { id: 'i2', productName: 'Seringa', quantity: 3, unit: 'un' },
];

describe('priceProposal', () => {
  it('copia nome e quantidade do item da cotação e soma os itens com os custos adicionais', () => {
    const result = priceProposal(
      cotacaoItens,
      {
        items: [
          { quotationItemId: 'i1', unitPrice: 2.5, deliveryTime: '5 dias', brand: 'X', notes: 'n' },
          { quotationItemId: 'i2', unitPrice: 10 },
        ],
        additionalCosts: [{ label: 'Frete', value: 15 }, { label: 'Seguro', value: 0.5 }],
      },
      'p1',
      ids(),
    );

    expect(result.items).toEqual([
      {
        id: 'id-1', proposalId: 'p1', quotationItemId: 'i1', productName: 'Luva', quantity: 10,
        unitPrice: 2.5, totalPrice: 25, deliveryTime: '5 dias', brand: 'X', notes: 'n',
      },
      {
        id: 'id-2', proposalId: 'p1', quotationItemId: 'i2', productName: 'Seringa', quantity: 3,
        unitPrice: 10, totalPrice: 30, deliveryTime: undefined, brand: undefined, notes: undefined,
      },
    ]);
    // 25 + 30 + 15 + 0,5
    expect(result.totalAmount).toBe(70.5);
  });

  it('item que não está na cotação entra sem nome e com quantidade 0', () => {
    const result = priceProposal(cotacaoItens, { items: [{ quotationItemId: 'x', unitPrice: 9 }] }, 'p1', ids());

    expect(result.items[0]).toMatchObject({ productName: '', quantity: 0, totalPrice: 0 });
    expect(result.totalAmount).toBe(0);
  });

  it('o prazo da proposta é o maior prazo dos itens; sem número conta 7 dias', () => {
    const result = priceProposal(
      cotacaoItens,
      {
        items: [
          { quotationItemId: 'i1', unitPrice: 1, deliveryTime: '3 dias' },
          { quotationItemId: 'i2', unitPrice: 1, deliveryTime: 'a combinar' },
        ],
      },
      'p1',
      ids(),
    );

    expect(result.maxDeliveryDays).toBe(7);
  });

  it('"0 dias" conta como 0, e sem itens o prazo é 0', () => {
    expect(priceProposal(cotacaoItens, {
      items: [{ quotationItemId: 'i1', unitPrice: 1, deliveryTime: '0 dias' }],
    }, 'p1', ids()).maxDeliveryDays).toBe(0);
    expect(priceProposal(cotacaoItens, { items: [] }, 'p1', ids()).maxDeliveryDays).toBe(0);
  });
});

describe('planLegacyItems', () => {
  const itensDaCotacao = [
    { id: 'q1_legacy_item', productName: 'Reagente', quantity: 0, unit: '', productId: 'prod-9' },
    { id: 'i2', productName: 'Seringa', quantity: 3, unit: 'un' },
  ];

  it('cria uma linha real para cada item sintético e troca o id nos itens da proposta', () => {
    const { items } = priceProposal(itensDaCotacao, {
      items: [
        { quotationItemId: 'q1_legacy_item', unitPrice: 4 },
        { quotationItemId: 'i2', unitPrice: 1 },
      ],
    }, 'p1', ids());

    const plan = planLegacyItems('q1', itensDaCotacao, items, () => 'novo');

    // quantidade 0 vira 1 e unidade vazia vira 'un', como no insert antigo
    expect(plan.rows).toEqual([{
      id: 'novo', quotation_id: 'q1', product_name: 'Reagente', product_id: 'prod-9', quantity: 1, unit: 'un',
    }]);
    expect(plan.items.map(i => i.quotationItemId)).toEqual(['novo', 'i2']);
    expect(renameLegacyItems(itensDaCotacao, plan.idMap).map(i => i.id)).toEqual(['novo', 'i2']);
  });

  it('sem item sintético não cria linha e não muda nada', () => {
    const { items } = priceProposal(itensDaCotacao, { items: [{ quotationItemId: 'i2', unitPrice: 1 }] }, 'p1', ids());

    const plan = planLegacyItems('q1', itensDaCotacao, items, () => 'novo');

    expect(plan.rows).toEqual([]);
    expect(plan.items).toEqual(items);
    expect(renameLegacyItems(itensDaCotacao, plan.idMap)).toEqual(itensDaCotacao);
  });

  it('sem product_id no item sintético, a linha não leva a coluna', () => {
    const semProduto = [{ id: 'q1_legacy_item', productName: 'X', quantity: 2, unit: 'cx' }];
    const { items } = priceProposal(semProduto, { items: [{ quotationItemId: 'q1_legacy_item', unitPrice: 1 }] }, 'p1', ids());

    expect(planLegacyItems('q1', semProduto, items, () => 'novo').rows).toEqual([
      { id: 'novo', quotation_id: 'q1', product_name: 'X', quantity: 2, unit: 'cx' },
    ]);
  });
});

describe('statusAfterNewProposal', () => {
  const cotacao = (status: 'draft' | 'sent_to_suppliers' | 'waiting_responses', propostas: number, convidados: number) => ({
    status,
    proposals: Array.from({ length: propostas }, () => ({})),
    invitedSuppliers: Array.from({ length: convidados }, () => ({})),
  });

  it('enviada aos fornecedores passa a aguardar respostas', () => {
    expect(statusAfterNewProposal(cotacao('sent_to_suppliers', 0, 3))).toBe('waiting_responses');
  });

  it('quando todos os convidados responderam, vai para análise', () => {
    expect(statusAfterNewProposal(cotacao('waiting_responses', 1, 2))).toBe('under_review');
    expect(statusAfterNewProposal(cotacao('sent_to_suppliers', 2, 3))).toBe('under_review');
  });

  it('rascunho sem convidados (fluxo manual) vai para análise já na primeira proposta', () => {
    expect(statusAfterNewProposal(cotacao('draft', 0, 0))).toBe('under_review');
  });

  it('faltando resposta, o status fica como está', () => {
    expect(statusAfterNewProposal(cotacao('waiting_responses', 0, 2))).toBe('waiting_responses');
    expect(statusAfterNewProposal(cotacao('draft', 0, 2))).toBe('draft');
  });
});

describe('proposalChangeError', () => {
  const cotacao = (status: 'draft' | 'waiting_responses' | 'under_review', selectedProposalId?: string) => ({
    status,
    selectedProposalId,
    proposals: [{ id: 'p1' }, { id: 'p2' }],
  });

  it('em rascunho, enviada ou aguardando respostas, pode editar e excluir', () => {
    expect(proposalChangeError(cotacao('draft'), 'p1', 'edit')).toBeNull();
    expect(proposalChangeError(cotacao('waiting_responses'), 'p1', 'delete')).toBeNull();
  });

  it('proposta que não está na cotação', () => {
    expect(proposalChangeError(cotacao('draft'), 'x', 'edit')).toBe('Proposta não encontrada');
    expect(proposalChangeError(cotacao('under_review'), 'x', 'delete')).toBe('Proposta não encontrada');
  });

  it('em análise não edita nem exclui', () => {
    expect(proposalChangeError(cotacao('under_review'), 'p1', 'edit')).toBe('Não é possível editar proposta neste status');
    expect(proposalChangeError(cotacao('under_review'), 'p1', 'delete')).toBe('Não é possível excluir proposta neste status');
  });

  it('não exclui a proposta selecionada, mas pode editá-la', () => {
    expect(proposalChangeError(cotacao('draft', 'p1'), 'p1', 'delete')).toBe('Não é possível excluir a proposta selecionada');
    expect(proposalChangeError(cotacao('draft', 'p1'), 'p1', 'edit')).toBeNull();
    expect(proposalChangeError(cotacao('draft', 'p1'), 'p2', 'delete')).toBeNull();
  });
});

describe('linhas do banco', () => {
  it('itens da proposta: prazo em dias e observação vazia como null', () => {
    const { items } = priceProposal(cotacaoItens, {
      items: [
        { quotationItemId: 'i1', unitPrice: 2, deliveryTime: '4 dias', notes: '' },
        { quotationItemId: 'i2', unitPrice: 5, notes: 'urgente' },
      ],
    }, 'p1', ids());

    expect(proposalItemRows('p1', items)).toEqual([
      { id: 'id-1', proposal_id: 'p1', quotation_item_id: 'i1', unit_price: 2, total_price: 20, delivery_days: 4, notes: null },
      { id: 'id-2', proposal_id: 'p1', quotation_item_id: 'i2', unit_price: 5, total_price: 15, delivery_days: 7, notes: 'urgente' },
    ]);
  });

  it('campos da proposta: opcionais vazios como null e custos adicionais como lista', () => {
    expect(proposalFieldsRow({ notes: '', validUntil: '' }, 100, 5)).toEqual({
      total_amount: 100,
      additional_costs: [],
      average_delivery_days: 5,
      notes: null,
      valid_until: null,
      payment_method: null,
      boleto_due_days: null,
    });
    expect(proposalFieldsRow({
      notes: 'obs',
      validUntil: '2026-12-31',
      paymentMethod: 'boleto',
      boletoDueDays: 0,
      additionalCosts: [{ label: 'Frete', value: 10 }],
    }, 110, 5)).toMatchObject({
      additional_costs: [{ label: 'Frete', value: 10 }],
      notes: 'obs',
      valid_until: '2026-12-31',
      payment_method: 'boleto',
      boleto_due_days: 0,
    });
  });
});
