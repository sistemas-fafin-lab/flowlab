import { describe, expect, it } from 'vitest';
import type { Request } from '../../../types';
import { listaParaPlanilha, relatorioCsv } from './exportacao';

const solicitacao = (r: Partial<Request> = {}): Request => ({
  id: 'REQ1',
  type: 'SM',
  items: [
    { id: 'i1', productId: 'p1', productName: 'Luva', quantity: 2, category: 'general' },
    { id: 'i2', productId: 'p2', productName: 'Papel', quantity: 1, category: 'general' },
  ],
  reason: 'Reposição',
  requestedBy: 'Ana',
  requestDate: '2026-12-10',
  status: 'approved',
  priority: 'urgent',
  department: 'Faturamento',
  approvedBy: 'Bruno',
  approvalDate: '2026-12-11',
  supplierName: 'Fornecedor X',
  ...r,
});

describe('relatorioCsv', () => {
  it('uma linha por solicitação, com os produtos juntos e os rótulos em português', () => {
    expect(relatorioCsv([solicitacao()])).toBe([
      'id,produtos,prioridade,solicitante,departamento,status,data_solicitacao,aprovado_por,data_aprovacao,fornecedor',
      'REQ1,Luva (2); Papel (1),Urgente,Ana,Faturamento,Aprovado,2026-12-10,Bruno,2026-12-11,Fornecedor X',
    ].join('\n'));
  });

  it('o que falta sai como N/A', () => {
    const linha = relatorioCsv([solicitacao({ department: undefined, approvedBy: undefined, approvalDate: undefined, supplierName: undefined })])
      .split('\n')[1];
    expect(linha).toBe('REQ1,Luva (2); Papel (1),Urgente,Ana,N/A,Aprovado,2026-12-10,N/A,N/A,N/A');
  });

  it('sem solicitações, sai vazio', () => {
    expect(relatorioCsv([])).toBe('');
  });
});

describe('listaParaPlanilha', () => {
  it('cabeçalho e uma linha por item, separados por tabulação, com as datas em dd/mm/aaaa', () => {
    expect(listaParaPlanilha([solicitacao()]).split('\n')).toEqual([
      'ID\tTipo\tStatus\tPrioridade\tData da solicitação\tSolicitante\tDepartamento\tProduto\tQuantidade\tFornecedor\tAprovado por\tData da aprovação\tMotivo',
      'REQ1\tSM\tAprovado\tUrgente\t10/12/2026\tAna\tFaturamento\tLuva\t2\tFornecedor X\tBruno\t11/12/2026\tReposição',
      'REQ1\tSM\tAprovado\tUrgente\t10/12/2026\tAna\tFaturamento\tPapel\t1\tFornecedor X\tBruno\t11/12/2026\tReposição',
    ]);
  });

  it('solicitação sem item sai numa linha só, sem produto', () => {
    const [, linha] = listaParaPlanilha([solicitacao({ items: [], approvedBy: undefined, approvalDate: undefined })]).split('\n');
    expect(linha).toBe('REQ1\tSM\tAprovado\tUrgente\t10/12/2026\tAna\tFaturamento\t\t\tFornecedor X\t\t\tReposição');
  });

  it('tira as marcas de negrito e itálico e troca tabulação e quebra de linha por espaço', () => {
    const [, linha] = listaParaPlanilha([solicitacao({ items: [], reason: '**Urgente:**\tfalta\n*luva*' })]).split('\n');
    expect(linha.split('\t').pop()).toBe('Urgente: falta luva');
  });
});
