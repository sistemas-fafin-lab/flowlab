import { Bot, Mail } from 'lucide-react';

/** Valor de it_requests.origem para os chamados abertos pela integração do LAB-BRAIN. Mesmo valor em api/_lib/labBrainChamados.ts. */
export const ORIGEM_LAB_BRAIN = 'lab-brain';
/** Chamados que vieram de um e-mail para a conta da TI (EVA, D54). Mesmo valor em api/_lib/ti-agente/google/gmail.ts. */
export const ORIGEM_EMAIL = 'email';

interface Props {
  origem?: string | null;
}

/**
 * Selo de origem do chamado. "via LAB-BRAIN": o texto foi escrito por um agente, e não pela
 * pessoa. "por e-mail": a EVA abriu a partir de um e-mail para a conta da TI, e a conversa com
 * quem pediu continua no Gmail. Chamados abertos pela tela (origem nula) não têm selo.
 */
export default function OrigemChamadoBadge({ origem }: Props) {
  if (origem === ORIGEM_EMAIL) {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full
          bg-sky-50 text-sky-700 ring-1 ring-sky-200
          dark:bg-sky-900/30 dark:text-sky-300 dark:ring-sky-700/60"
        title="Chamado aberto pela EVA a partir de um e-mail para a conta da TI. Responda a quem pediu pelo Gmail da TI."
      >
        <Mail className="w-3 h-3" aria-hidden="true" />
        por e-mail
      </span>
    );
  }
  if (origem !== ORIGEM_LAB_BRAIN) return null;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full
        bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200
        dark:bg-indigo-900/30 dark:text-indigo-300 dark:ring-indigo-700/60"
      title="Chamado aberto pelo LAB-BRAIN em nome do solicitante. O texto foi escrito pelo agente."
    >
      <Bot className="w-3 h-3" aria-hidden="true" />
      via LAB-BRAIN
    </span>
  );
}
