// Exportação da lista filtrada da gestão de Solicitações: o CSV do botão Relatório e o
// texto do botão Copiar, para colar numa planilha. Tirado da tela sem mudança.

import type { Request } from '../../../types';
import { formatDate } from '../../quotations/utils/formatDate';
import { ROTULO_DA_PRIORIDADE, ROTULO_DO_STATUS } from './rotulos';

/**
 * Uma linha por solicitação, com os produtos juntos. Os valores não são escapados: uma
 * vírgula num valor desloca as colunas, como sempre foi.
 */
export function relatorioCsv(requests: Request[]): string {
  const linhas = requests.map(request => ({
    id: request.id,
    produtos: request.items.map(item => `${item.productName} (${item.quantity})`).join('; '),
    prioridade: ROTULO_DA_PRIORIDADE[request.priority],
    solicitante: request.requestedBy,
    departamento: request.department || 'N/A',
    status: ROTULO_DO_STATUS[request.status],
    data_solicitacao: request.requestDate,
    aprovado_por: request.approvedBy || 'N/A',
    data_aprovacao: request.approvalDate || 'N/A',
    fornecedor: request.supplierName || 'N/A',
  }));
  return [
    Object.keys(linhas[0] || {}).join(','),
    ...linhas.map(linha => Object.values(linha).join(',')),
  ].join('\n');
}

/** Separado por tabulação, uma linha por item (a solicitação sem item sai numa linha só). */
export function listaParaPlanilha(requests: Request[]): string {
  const celula = (valor?: string | number | null) => String(valor ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const data = (valor?: string) => (valor ? formatDate(valor) : '');

  const cabecalho = [
    'ID', 'Tipo', 'Status', 'Prioridade', 'Data da solicitação', 'Solicitante',
    'Departamento', 'Produto', 'Quantidade', 'Fornecedor', 'Aprovado por',
    'Data da aprovação', 'Motivo',
  ];
  const linhas = requests.flatMap(request => {
    const itens = request.items.length > 0 ? request.items : [null];
    return itens.map(item => [
      request.id,
      request.type,
      ROTULO_DO_STATUS[request.status],
      ROTULO_DA_PRIORIDADE[request.priority],
      data(request.requestDate),
      request.requestedBy,
      request.department,
      item?.productName,
      item?.quantity,
      request.supplierName,
      request.approvedBy,
      data(request.approvalDate),
      request.reason.replace(/\*+/g, ''), // tira as marcas de negrito/itálico do editor
    ].map(celula).join('\t'));
  });
  return [cabecalho.join('\t'), ...linhas].join('\n');
}
