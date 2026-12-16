// O que a tela, os filtros, a lista e o formulário da gestão de Solicitações usam em comum.

import type { Request } from '../../../../types';
import { motivoParaRecusarAnexo } from '../../domain/anexos';

/** Quantas solicitações a lista mostra de cada vez ("Exibir mais"). */
export const ITEMS_PER_PAGE = 25;

export const COR_DO_TIPO: Record<Request['type'], string> = {
  'SC': 'bg-purple-100 dark:bg-purple-900/50 text-purple-800 dark:text-purple-200 border border-purple-200 dark:border-purple-700',
  'SM': 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-700'
};

export const COR_DO_STATUS: Record<Request['status'], string> = {
  'pending': 'bg-yellow-100 dark:bg-yellow-900/50 text-yellow-800 dark:text-yellow-200 border border-yellow-200 dark:border-yellow-700',
  'approved': 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-200 border border-green-200 dark:border-green-700',
  'rejected': 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-700',
  'completed': 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-700'
};

export const COR_DA_PRIORIDADE: Record<Request['priority'], string> = {
  'standard': 'bg-gray-100 dark:bg-gray-700/50 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-600',
  'priority': 'bg-orange-100 dark:bg-orange-900/50 text-orange-800 dark:text-orange-200 border border-orange-200 dark:border-orange-700',
  'urgent': 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-700'
};

/** Os anexos aceitos (regra em motivoParaRecusarAnexo); avisa cada arquivo recusado e devolve os outros. */
export function validarAnexos(files: File[], showError: (title: string, message?: string) => void): File[] {
  return files.filter(file => {
    const recusa = motivoParaRecusarAnexo(file);
    if (recusa) showError(recusa.titulo, recusa.mensagem);
    return !recusa;
  });
}
