import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTravarRolagem } from '../../hooks/useTravarRolagem';

interface ModalAmploProps {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** Chamado pelo X, pelo clique no fundo e pelo ESC. */
  aoFechar: () => void;
  /** Rodapé fixo (Cancelar/Salvar); o corpo (`children`) é quem rola. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Modal central que ocupa quase a tela inteira: portal → overlay → painel com margem
 * de respiro → header (título/subtítulo + fechar) → corpo → rodapé opcional.
 * Para formulários longos que não cabem num diálogo comum (ex.: cargo com permissões).
 */
export function ModalAmplo({ titulo, subtitulo, aoFechar, footer, children }: ModalAmploProps) {
  // Ref para o listener do ESC não ser recriado a cada render de quem usa.
  const aoFecharRef = useRef(aoFechar);
  aoFecharRef.current = aoFechar;

  // A página por trás não rola enquanto o modal está aberto.
  useTravarRolagem();

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFecharRef.current();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-6">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={aoFechar} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex h-full w-full max-w-7xl animate-scale-in flex-col overflow-hidden rounded-2xl border border-slate-200/50 bg-white/95 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-gray-800/95"
      >
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-4 dark:border-white/10 sm:px-6">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-gray-800 dark:text-slate-100">{titulo}</h2>
            {subtitulo && <p className="truncate text-sm text-gray-500 dark:text-slate-400">{subtitulo}</p>}
          </div>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Fechar"
            className="shrink-0 rounded-full p-1.5 text-gray-400 transition-all duration-200 hover:rotate-90 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {children}

        {footer}
      </div>
    </div>,
    document.body,
  );
}
