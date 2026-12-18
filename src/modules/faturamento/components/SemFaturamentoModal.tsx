import React, { useEffect, useState } from 'react';
import { Ban, Loader2, X } from 'lucide-react';
import { marcarSemFaturamento } from '../hooks/useCalendarioEnvios';
import { formatData } from '../utils/formato';

// Encerra um Agendamento de envio como "não houve faturamento" (Calendário de envios):
// o convênio está no calendário caso haja conta, mas no período não houve. O motivo é
// obrigatório. Sai dos Atrasados; se o apLIS mostrar um lote depois, vira enviado
// sozinho. Gate canManageCalendarioEnvios no pai.

const MAX_MOTIVO = 500;

const CAMPO =
  'w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm bg-white/70 text-slate-800 dark:bg-gray-800/80 dark:border-gray-700 dark:text-gray-100';

interface Props {
  agendamentoId: string;
  convenio: string;
  dataPrevista: string;
  onFechar: () => void;
  onMarcado: () => void;
}

const SemFaturamentoModal: React.FC<Props> = ({ agendamentoId, convenio, dataPrevista, onFechar, onMarcado }) => {
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const fecharNoEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !salvando) onFechar(); };
    window.addEventListener('keydown', fecharNoEsc);
    return () => window.removeEventListener('keydown', fecharNoEsc);
  }, [onFechar, salvando]);

  const motivoLimpo = motivo.trim();

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await marcarSemFaturamento(agendamentoId, motivoLimpo);
      onMarcado();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível marcar sem faturamento.');
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
      <div
        className="bg-white dark:bg-gray-800 text-slate-700 dark:text-slate-300 rounded-2xl shadow-2xl max-w-md w-full animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sem-faturamento-titulo"
      >
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
          <div>
            <h2 id="sem-faturamento-titulo" className="text-lg font-semibold text-gray-800 dark:text-gray-100">Não houve faturamento</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">{convenio} · previsto para {formatData(dataPrevista)}</p>
          </div>
          <button
            onClick={onFechar}
            disabled={salvando}
            aria-label="Fechar"
            className="text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 p-1.5 rounded-full transition-all duration-200 hover:rotate-90"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-6 py-5 space-y-2">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            O agendamento fica no calendário como "Sem faturamento" e sai dos atrasados. Se o apLIS mostrar um lote
            desse convênio no período, ele passa a enviado sozinho.
          </p>
          <label className="block text-sm font-medium text-slate-700 dark:text-gray-300">
            Motivo <span className="text-red-600 dark:text-red-400">*</span>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={MAX_MOTIVO}
              rows={3}
              autoFocus
              placeholder="Ex.: nenhum atendimento do convênio no período"
              className={`mt-1 ${CAMPO}`}
            />
          </label>
          <p className="text-xs text-right text-slate-500 dark:text-slate-400">{motivo.length}/{MAX_MOTIVO}</p>
          {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
        </div>
        <div className="px-6 py-4 bg-gray-50 dark:bg-gray-900/50 rounded-b-2xl flex justify-end gap-3">
          <button
            onClick={onFechar}
            disabled={salvando}
            className="px-5 py-2.5 text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-gray-300 font-medium dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-700"
          >
            Cancelar
          </button>
          <button
            onClick={() => void salvar()}
            disabled={salvando || !motivoLimpo}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-gray-700 text-white font-medium rounded-xl shadow-md hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-gray-600 dark:hover:bg-gray-500"
          >
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
};

export default SemFaturamentoModal;
