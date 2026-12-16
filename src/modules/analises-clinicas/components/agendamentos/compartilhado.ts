import {
  Inbox,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  type LucideIcon,
} from 'lucide-react';
import type { AcAgendamentoStatus, TipoDocumento } from '../../types';

// O que a lista de Agendamentos e os modais dela usam em comum: classes de input,
// datas da lista, configuração de status e os documentos anexados.

// Classe compartilhada de input (foco azul, cor do módulo de agendamentos).
export const inputCls =
  'w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500';

// Input com borda vermelha (inválido) ou verde (válido) em tempo real.
export const fieldCls = (erro = false, valid = false) =>
  `w-full px-3 py-2 rounded-lg border ${erro ? 'border-red-500 dark:border-red-500 focus:ring-red-500' : valid ? 'border-emerald-500 dark:border-emerald-500 focus:ring-emerald-500' : 'border-gray-200 dark:border-gray-600 focus:ring-blue-500'} bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2`;

export const fmtHora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const fmtData = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

export const iniciais = (nome: string) =>
  nome
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

// ─── Configuração de status ─────────────────────────────────────────────────────
interface StatusCfg {
  label: string;
  icon: LucideIcon;
  chip: string; // classes do chip (badge)
  dot: string; // cor do ponto pulsante
  avatar: string; // gradiente do avatar
}

const STATUS: Record<string, StatusCfg> = {
  recebido: {
    label: 'Recebido',
    icon: Inbox,
    chip: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-300 dark:border-blue-800/60',
    dot: 'bg-blue-500',
    avatar: 'from-blue-500 to-indigo-600',
  },
  em_coleta: {
    label: 'Em coleta',
    icon: ClipboardCheck,
    chip: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/60',
    dot: 'bg-amber-500',
    avatar: 'from-amber-400 to-orange-500',
  },
  bloqueado: {
    label: 'Bloqueado',
    icon: AlertTriangle,
    chip: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-300 dark:border-rose-800/60',
    dot: 'bg-rose-500',
    avatar: 'from-rose-400 to-red-600',
  },
  coletado: {
    label: 'Coletado',
    icon: CheckCircle2,
    chip: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800/60',
    dot: 'bg-emerald-500',
    avatar: 'from-emerald-400 to-green-600',
  },
  cancelado: {
    label: 'Cancelado',
    icon: XCircle,
    chip: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700',
    dot: 'bg-gray-400',
    avatar: 'from-gray-400 to-gray-500',
  },
};

// Opções do seletor de status (derivadas do mapa acima).
export const STATUS_OPCOES = Object.entries(STATUS).map(([value, cfg]) => ({ value, label: cfg.label }));

export const statusCfg = (status: AcAgendamentoStatus): StatusCfg =>
  STATUS[status] ?? {
    label: status,
    icon: Inbox,
    chip: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700',
    dot: 'bg-gray-400',
    avatar: 'from-gray-400 to-gray-500',
  };

// ─── Documentos anexados na criação (upload opcional) ───────────────────────────
export type DocStatus = 'pendente' | 'enviando' | 'ok' | 'erro';
export interface DocItem {
  id: string;
  file: File;
  tipo: TipoDocumento;
  status: DocStatus;
  erro?: string;
}
// Rótulos amigáveis dos tipos (o value espelha o CHECK de documentos.tipo no LAB-HUB).
export const TIPO_DOC_OPCOES: { value: TipoDocumento; label: string }[] = [
  { value: 'identidade', label: 'Identidade' },
  { value: 'carteirinha', label: 'Carteirinha / Guia' },
  { value: 'pedido_medico', label: 'Pedido médico' },
  { value: 'outro', label: 'Outro' },
];
// Mesmos formatos que o LAB-HUB aceita (lib/fileType.ts) e teto do bucket.
export const DOC_MIMES_ACEITOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
