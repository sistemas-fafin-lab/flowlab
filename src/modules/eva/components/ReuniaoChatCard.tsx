import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Loader2, Video } from 'lucide-react';
import { juntarNomes, primeiroNome } from '../domain/pessoas';
import { evaService } from '../services/evaService';
import type { ReuniaoEva } from '../types';

interface Props { r: ReuniaoEva }

type Estado =
  | { fase: 'aberto'; erro?: string }
  | { fase: 'criando' }
  | { fase: 'criada'; link: string | null; agenda: string | null; quando: string }
  | { fase: 'descartada' };

const nomes = (xs: string[]) => juntarNomes(xs.map((n) => primeiroNome(n) || n));

/**
 * D55: a reunião com Meet que a EVA preparou no chat. Nada é criado antes de "Criar reunião": aí o
 * servidor confere de novo, cria o evento na agenda da conta fixa da TI e manda o convite a quem tem
 * e-mail do Google na aba Membros.
 */
export const ReuniaoChatCard: React.FC<Props> = ({ r }) => {
  const [estado, setEstado] = useState<Estado>({ fase: 'aberto' });
  const [copiado, setCopiado] = useState(false);
  const aberto = estado.fase === 'aberto' || estado.fase === 'criando';
  const criando = estado.fase === 'criando';

  const criar = async () => {
    setEstado({ fase: 'criando' });
    try {
      const f = await evaService.criarReuniao(r);
      setEstado({ fase: 'criada', link: f.link, agenda: f.agenda, quando: f.quando });
    } catch (e) {
      setEstado({ fase: 'aberto', erro: e instanceof Error ? e.message : 'Não consegui criar a reunião.' });
    }
  };

  const copiar = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch { /* sem área de transferência: o link continua visível */ }
  };

  return (
    <div className={`mt-1 rounded-2xl border px-3.5 py-3 text-[12px] ${estado.fase === 'descartada' ? 'opacity-60 border-slate-200 dark:border-slate-700' : 'border-sky-200/80 dark:border-sky-500/30 bg-sky-50/40 dark:bg-sky-500/[.06]'}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
        <Video className="w-3.5 h-3.5" />
        Reunião com Meet
      </p>

      <p className="mt-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 [overflow-wrap:anywhere]">{r.titulo || 'Reunião'}</p>
      {(estado.fase === 'criada' ? estado.quando : r.quando) && (
        <p className="text-[12px] text-slate-600 dark:text-slate-300 tabular-nums">{estado.fase === 'criada' ? estado.quando : r.quando}</p>
      )}

      {r.bloqueio ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5 mt-px flex-shrink-0" />
          {r.bloqueio}
        </p>
      ) : (
        aberto && (
          <ul className="mt-1.5 flex flex-col gap-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <li>{r.com && r.com.length > 0 ? `Convite para ${nomes(r.com)}.` : 'Sem convidados da equipe.'}</li>
            {r.sem && r.sem.length > 0 && (
              <li className="text-amber-700 dark:text-amber-400">
                Sem e-mail do Google na aba Membros, {r.sem.length === 1 ? 'fica' : 'ficam'} sem convite: {nomes(r.sem)}.
              </li>
            )}
            {r.quemSemEmail && <li>Você não tem e-mail do Google na aba Membros: o link aparece aqui depois de criar.</li>}
            {r.conta && <li>Fica na agenda da TI ({r.conta}), com o Meet.</li>}
          </ul>
        )
      )}

      {estado.fase === 'aberto' && estado.erro && <p className="mt-2 text-[11px] text-red-600 dark:text-red-400">{estado.erro}</p>}

      {aberto && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {!r.bloqueio && (
            <button
              type="button"
              onClick={() => void criar()}
              disabled={criando}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 text-white text-[12px] font-semibold shadow-md shadow-sky-500/25 active:scale-[.98] transition disabled:opacity-60"
            >
              {criando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Criar reunião
            </button>
          )}
          <button
            type="button"
            onClick={() => setEstado({ fase: 'descartada' })}
            disabled={criando}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[12px] font-medium text-slate-600 dark:text-slate-300 transition disabled:opacity-60"
          >
            Descartar
          </button>
        </div>
      )}

      {estado.fase === 'criada' && (
        <div className="mt-2.5 flex flex-col gap-1.5">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" /> Reunião criada. Quem tem e-mail do Google recebe o convite.
          </p>
          {estado.link ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href={estado.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-500/30 bg-white dark:bg-slate-900 text-[12px] font-semibold text-sky-700 dark:text-sky-300 hover:border-sky-400 transition-colors [overflow-wrap:anywhere]"
              >
                <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" /> {estado.link.replace(/^https?:\/\//, '')}
              </a>
              <button
                type="button"
                onClick={() => void copiar(estado.link!)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[12px] font-medium text-slate-600 dark:text-slate-300 transition"
              >
                <Copy className="w-3.5 h-3.5" /> {copiado ? 'Copiado' : 'Copiar link'}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">O link do Meet está no evento da agenda da TI.</p>
          )}
        </div>
      )}
      {estado.fase === 'descartada' && <p className="mt-2 text-[11px] text-slate-500">Descartada. Nada foi criado.</p>}
    </div>
  );
};
