// Tipos e cores compartilhados pela tela de Usuários e pelos drawers de edição.

export interface ApprovalLevelConfig {
  id: string;
  level: string;
  label: string;
  maxAmount: number;
  description: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
}

export interface UserApprovalLimit {
  userId: string;
  approvalLevel: string;
  customMaxAmount: number | null;
  effectiveMaxAmount: number;
  canApprove: boolean;
}

/** Notificações da tela de Usuários (o `Notification` é renderizado por ela). */
export interface Notificar {
  showSuccess: (titulo: string, mensagem?: string) => void;
  showError: (titulo: string, mensagem?: string) => void;
  showWarning: (titulo: string, mensagem?: string) => void;
}

export const GROUP_COLORS: Record<string, {
  dot: string;
  activePill: string;
  activeText: string;
  groupHeader: string;
  groupBg: string;
}> = {
  'Dashboard':      { dot: 'bg-purple-500',  activePill: 'bg-purple-100 dark:bg-purple-900/40 border-purple-300 dark:border-purple-700',  activeText: 'text-purple-700 dark:text-purple-300',  groupHeader: 'text-purple-600 dark:text-purple-400',  groupBg: 'border-l-2 border-purple-300 dark:border-purple-700 pl-3' },
  'Produtos':       { dot: 'bg-blue-500',    activePill: 'bg-blue-100 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700',      activeText: 'text-blue-700 dark:text-blue-300',      groupHeader: 'text-blue-600 dark:text-blue-400',      groupBg: 'border-l-2 border-blue-300 dark:border-blue-700 pl-3' },
  'Movimentações':  { dot: 'bg-cyan-500',    activePill: 'bg-cyan-100 dark:bg-cyan-900/40 border-cyan-300 dark:border-cyan-700',      activeText: 'text-cyan-700 dark:text-cyan-300',      groupHeader: 'text-cyan-600 dark:text-cyan-400',      groupBg: 'border-l-2 border-cyan-300 dark:border-cyan-700 pl-3' },
  'Solicitações':   { dot: 'bg-emerald-500', activePill: 'bg-emerald-100 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700', activeText: 'text-emerald-700 dark:text-emerald-300', groupHeader: 'text-emerald-600 dark:text-emerald-400', groupBg: 'border-l-2 border-emerald-300 dark:border-emerald-700 pl-3' },
  'Monitoramento':  { dot: 'bg-orange-500',  activePill: 'bg-orange-100 dark:bg-orange-900/40 border-orange-300 dark:border-orange-700',  activeText: 'text-orange-700 dark:text-orange-300',  groupHeader: 'text-orange-600 dark:text-orange-400',  groupBg: 'border-l-2 border-orange-300 dark:border-orange-700 pl-3' },
  'Administração':  { dot: 'bg-rose-500',    activePill: 'bg-rose-100 dark:bg-rose-900/40 border-rose-300 dark:border-rose-700',      activeText: 'text-rose-700 dark:text-rose-300',      groupHeader: 'text-rose-600 dark:text-rose-400',      groupBg: 'border-l-2 border-rose-300 dark:border-rose-700 pl-3' },
  'Tecnologia':     { dot: 'bg-violet-500',  activePill: 'bg-violet-100 dark:bg-violet-900/40 border-violet-300 dark:border-violet-700',  activeText: 'text-violet-700 dark:text-violet-300',  groupHeader: 'text-violet-600 dark:text-violet-400',  groupBg: 'border-l-2 border-violet-300 dark:border-violet-700 pl-3' },
  'Sistemas Externos': { dot: 'bg-slate-500', activePill: 'bg-slate-100 dark:bg-slate-900/40 border-slate-300 dark:border-slate-700', activeText: 'text-slate-700 dark:text-slate-300', groupHeader: 'text-slate-600 dark:text-slate-400', groupBg: 'border-l-2 border-slate-300 dark:border-slate-700 pl-3' },
  'RH':             { dot: 'bg-teal-500',    activePill: 'bg-teal-100 dark:bg-teal-900/40 border-teal-300 dark:border-teal-700',      activeText: 'text-teal-700 dark:text-teal-300',      groupHeader: 'text-teal-600 dark:text-teal-400',      groupBg: 'border-l-2 border-teal-300 dark:border-teal-700 pl-3' },
};
