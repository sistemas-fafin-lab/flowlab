import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Request } from '../../../../types';
import { requestActions, type RequestViewer } from '../../domain/acoes';

interface Props {
  rejectingRequest: Request;
  viewer: RequestViewer;
  onFechar: () => void;
  /** Rejeita com o motivo; a tela avisa o resultado e fecha o modal se der certo. */
  onRejeitar: (motivo: string) => Promise<void>;
}

/** Rejeição da SC: o motivo é obrigatório. */
const RejeitarScModal: React.FC<Props> = ({ rejectingRequest, viewer, onFechar, onRejeitar }) => {
  const [rejectionComment, setRejectionComment] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);

  const confirmRejectRequest = async () => {
    if (!rejectionComment.trim()) return;
    setIsRejecting(true);
    try {
      await onRejeitar(rejectionComment.trim());
    } finally {
      setIsRejecting(false);
    }
  };

  return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full animate-scale-in">
            <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">Rejeitar {rejectingRequest.id}</h2>
              <button
                onClick={() => onFechar()}
                disabled={isRejecting}
                className="text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 dark:hover:text-gray-200 p-1.5 rounded-full transition-all duration-200 hover:rotate-90"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3">
              {requestActions(rejectingRequest, viewer).decidesWithoutApprover && (
                <p className="text-xs text-orange-600 dark:text-orange-400">
                  Esta SC está sem aprovador no RH. Você vai rejeitar no lugar do aprovador, e isso fica registrado.
                </p>
              )}
              <label htmlFor="rejection-comment" className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                Motivo da rejeição <span className="text-red-500">*</span>
              </label>
              <textarea
                id="rejection-comment"
                value={rejectionComment}
                onChange={(e) => setRejectionComment(e.target.value)}
                rows={4}
                autoFocus
                placeholder="Explique a quem pediu por que a SC foi rejeitada"
                className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500/40 focus:border-red-500 text-sm text-gray-700 dark:text-gray-200"
              />
            </div>
            <div className="px-6 py-4 bg-gray-50 dark:bg-gray-900/40 rounded-b-2xl flex justify-end space-x-3">
              <button
                onClick={() => onFechar()}
                disabled={isRejecting}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmRejectRequest}
                disabled={isRejecting || !rejectionComment.trim()}
                className="px-4 py-2 text-sm font-medium text-white bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 rounded-xl shadow-lg shadow-red-500/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
              >
                {isRejecting && <Loader2 className="w-4 h-4 animate-spin" />}
                Rejeitar
              </button>
            </div>
          </div>
        </div>
  );
};

export default RejeitarScModal;
