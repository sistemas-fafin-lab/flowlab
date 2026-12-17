import React from 'react';
import { FileText, Plus } from 'lucide-react';
import type { Request } from '../../../../types';
import { ITEMS_PER_PAGE } from './compartilhado';

interface Props {
  /** Todas as que passam pelos filtros; a lista mostra as primeiras displayCount. */
  filteredRequests: Request[];
  displayCount: number;
  onExibirMais: () => void;
  aprovaSolicitacoes: boolean;
  criaSolicitacoes: boolean;
  onNovaSolicitacao: () => void;
  renderCartao: (request: Request, index: number) => React.ReactNode;
}

/** Os cartões, o "Exibir mais", o rodapé e o aviso de lista vazia. */
const ListaDeSolicitacoes: React.FC<Props> = ({
  filteredRequests, displayCount, onExibirMais, aprovaSolicitacoes, criaSolicitacoes, onNovaSolicitacao, renderCartao,
}) => {
  // Paginação incremental (mesmo padrão do Histórico de Alterações)
  const displayedRequests = filteredRequests.slice(0, displayCount);
  const hasMoreItems = filteredRequests.length > displayCount;
  const remainingItems = filteredRequests.length - displayCount;
  const nextBatchSize = Math.min(ITEMS_PER_PAGE, remainingItems);

  return (
    <>
      {/* Requests List */}
      <div className="space-y-4">
        {displayedRequests.map((request, index) => (
          <React.Fragment key={request.id}>{renderCartao(request, index)}</React.Fragment>
        ))}
      </div>

      {/* Botão "Exibir mais" e rodapé */}
      {hasMoreItems && (
        <div className="flex flex-col items-center gap-2 animate-fade-in">
          <button
            onClick={onExibirMais}
            className="px-6 py-2.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium text-sm"
          >
            Exibir mais {nextBatchSize}
          </button>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Exibindo {displayCount} de {filteredRequests.length} • {remainingItems} restante(s)
          </span>
        </div>
      )}

      {/* Rodapé quando todas as solicitações estão sendo exibidas */}
      {!hasMoreItems && displayedRequests.length > 0 && filteredRequests.length > ITEMS_PER_PAGE && (
        <div className="text-center">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Exibindo {displayedRequests.length} de {filteredRequests.length} solicitação(ões)
          </span>
        </div>
      )}

    {filteredRequests.length === 0 && (
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-12 text-center border border-gray-100 dark:border-gray-700 animate-fade-in-up">
        <div className="w-16 h-16 mx-auto bg-gradient-to-br from-gray-100 to-slate-100 dark:from-gray-700 dark:to-slate-700 rounded-2xl flex items-center justify-center mb-4">
          <FileText className="w-8 h-8 text-gray-400 dark:text-gray-500" />
        </div>
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-2">Nenhuma solicitação encontrada</h3>
        <p className="text-gray-500 dark:text-gray-400 mb-6 max-w-md mx-auto">
          {!aprovaSolicitacoes && criaSolicitacoes
            ? 'Crie a primeira solicitação de retirada de materiais.'
            : 'Nenhuma solicitação corresponde aos filtros aplicados.'
          }
        </p>
        {!aprovaSolicitacoes && criaSolicitacoes && (
          <button
            onClick={onNovaSolicitacao}
            className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 transition-all duration-200 font-medium shadow-md shadow-blue-500/25 hover:shadow-lg hover:shadow-blue-500/30 inline-flex items-center"
          >
            <Plus className="w-4 h-4 mr-2" />
            Nova Solicitação
          </button>
        )}
      </div>
    )}
    </>
  );
};

export default ListaDeSolicitacoes;
