import React from 'react';
import { AlertCircle, AlertTriangle, Check, Loader2 } from 'lucide-react';
import type { EstadoDestino, TomDestino } from '../utils/acessosUsuario';

// Selo e texto de apoio de cada sistema (Flow, apLIS, LabPoints) no modal Novo Usuário: o resultado da busca
// "esta pessoa já existe?". Só apresentação; quem decide o que dizer é utils/acessosUsuario.ts.

const CLASSE_SELO: Record<TomDestino, string> = {
  consultando: 'bg-slate-100 text-slate-600 dark:bg-gray-700 dark:text-gray-300',
  livre: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  existe: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  aviso: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  incerto: 'bg-slate-100 text-slate-600 dark:bg-gray-700 dark:text-gray-300',
};

const ICONE: Record<TomDestino, React.ReactNode> = {
  consultando: <Loader2 className="w-3 h-3 animate-spin" />,
  livre: <Check className="w-3 h-3" />,
  existe: <AlertTriangle className="w-3 h-3" />,
  aviso: <AlertTriangle className="w-3 h-3" />,
  incerto: <AlertCircle className="w-3 h-3" />,
};

export const SeloSistema: React.FC<{ estado: EstadoDestino | null | undefined }> = ({ estado }) => {
  if (!estado) return null;
  return (
    <span
      className={`inline-flex flex-shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${CLASSE_SELO[estado.tom]}`}
      aria-live="polite"
    >
      {ICONE[estado.tom]}
      {estado.selo}
    </span>
  );
};

export const DetalheSistema: React.FC<{ estado: EstadoDestino | null | undefined }> = ({ estado }) => {
  if (!estado?.detalhe) return null;
  const alerta = estado.tom === 'existe' || estado.tom === 'aviso';
  return (
    <p className={`mt-1.5 text-xs ${alerta ? 'text-amber-800 dark:text-amber-200' : 'text-slate-500 dark:text-gray-400'}`}>
      {estado.detalhe}
    </p>
  );
};
