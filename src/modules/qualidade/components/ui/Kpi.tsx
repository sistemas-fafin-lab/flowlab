import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

const CORES_BADGE: Record<'azul' | 'laranja' | 'verde' | 'roxo' | 'vermelho', { badge: string; brilho: string; valor: string }> = {
  azul: { badge: 'bg-gradient-to-br from-blue-400 to-blue-600', brilho: 'shadow-blue-500/30', valor: 'text-blue-600 dark:text-blue-400' },
  laranja: { badge: 'bg-gradient-to-br from-orange-400 to-orange-600', brilho: 'shadow-orange-500/30', valor: 'text-orange-600 dark:text-orange-400' },
  verde: { badge: 'bg-gradient-to-br from-emerald-400 to-emerald-600', brilho: 'shadow-emerald-500/30', valor: 'text-emerald-600 dark:text-emerald-400' },
  roxo: { badge: 'bg-gradient-to-br from-purple-400 to-purple-600', brilho: 'shadow-purple-500/30', valor: 'text-purple-600 dark:text-purple-400' },
  vermelho: { badge: 'bg-gradient-to-br from-red-400 to-red-600', brilho: 'shadow-red-500/30', valor: 'text-red-600 dark:text-red-400' },
};

/** Card de indicador com selo colorido — Painel da Qualidade e Painel de Ocorrências. */
export function Kpi({
  rotulo,
  valor,
  icone: Icone,
  cor = 'azul',
  detalhe,
}: {
  rotulo: string;
  valor: string | number;
  icone: LucideIcon;
  cor?: keyof typeof CORES_BADGE;
  /** Linha curta abaixo do valor (ex.: variação). */
  detalhe?: ReactNode;
}) {
  const paleta = CORES_BADGE[cor];
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-white/5 dark:bg-white/[0.03]">
      <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl shadow-lg ${paleta.badge} ${paleta.brilho}`}>
        <Icone className="h-5 w-5 text-white" aria-hidden />
      </div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">{rotulo}</p>
      <p className={`mt-1 text-2xl font-bold ${paleta.valor}`}>{valor}</p>
      {detalhe && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{detalhe}</div>}
    </div>
  );
}
