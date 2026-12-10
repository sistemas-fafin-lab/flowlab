import React from 'react';
import { Save } from 'lucide-react';

interface RodapeFormularioDrawerProps {
  /** `id` do `<form>` no corpo do drawer: o botão Salvar fica fora dele, no rodapé fixo. */
  formId: string;
  salvando: boolean;
  textoSalvar: string;
  /** Faixa "Há alterações não salvas" no lugar dos botões. */
  confirmandoDescarte: boolean;
  aoCancelar: () => void;
  aoContinuarEditando: () => void;
  aoDescartar: () => void;
}

/** Rodapé fixo dos drawers de Usuários: Cancelar/Salvar, ou a confirmação de descarte. */
export const RodapeFormularioDrawer: React.FC<RodapeFormularioDrawerProps> = ({
  formId, salvando, textoSalvar, confirmandoDescarte, aoCancelar, aoContinuarEditando, aoDescartar,
}) => (
  <div className="border-t border-gray-100 px-4 py-3 dark:border-white/10 sm:px-6">
    {confirmandoDescarte ? (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
        <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Há alterações não salvas.</p>
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={aoContinuarEditando}
            autoFocus
            className="px-4 py-2.5 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium"
          >
            Continuar editando
          </button>
          <button
            type="button"
            onClick={aoDescartar}
            className="px-4 py-2.5 text-white bg-red-500 rounded-xl hover:bg-red-600 transition-all duration-200 font-medium"
          >
            Descartar
          </button>
        </div>
      </div>
    ) : (
      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={aoCancelar}
          disabled={salvando}
          className="px-4 py-2.5 disabled:opacity-50 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium"
        >
          Cancelar
        </button>
        <button
          type="submit"
          form={formId}
          disabled={salvando}
          className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center font-medium shadow-md shadow-blue-500/25"
        >
          {salvando ? (
            <>
              <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></div>
              Salvando...
            </>
          ) : (
            <>
              <Save className="w-4 h-4 mr-2" />
              {textoSalvar}
            </>
          )}
        </button>
      </div>
    )}
  </div>
);

