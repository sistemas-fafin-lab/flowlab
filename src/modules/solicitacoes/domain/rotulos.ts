// Rótulos de tipo, status e prioridade da solicitação, usados na tela e na exportação.

import type { Request } from '../../../types';

export const ROTULO_DO_TIPO: Record<Request['type'], string> = {
  SC: 'Solicitação de Compra',
  SM: 'Solicitação de Material',
};

export const ROTULO_DO_STATUS: Record<Request['status'], string> = {
  pending: 'Pendente',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
  completed: 'Concluído',
};

export const ROTULO_DA_PRIORIDADE: Record<Request['priority'], string> = {
  standard: 'Padrão',
  priority: 'Prioritário',
  urgent: 'Urgente',
};
