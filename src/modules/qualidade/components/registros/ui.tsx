// Peças comuns das telas de registro de ocorrência: botões, modais (base,
// justificativa, prazo) e a ida e volta ao Autentique para assinar.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { atualizarDoAutentique, meusLinks } from '../../ocorrenciaRegistros.js';
import { EVENTO_OCORRENCIAS_ALTERADAS } from '../../hooks/useContadorMinhasOcorrencias.js';

export const BTN_PRIMARIO =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 px-4 py-2 text-sm font-medium text-white shadow-md shadow-blue-500/25 transition-all hover:from-blue-600 hover:to-blue-700 disabled:opacity-50';
export const BTN_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-all hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:bg-transparent dark:text-slate-300 dark:hover:bg-white/5';
export const BTN_PERIGO =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-all hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10';
export const CAMPO = 'mt-1 w-full glass-field rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200';
export const ROTULO = 'block text-sm font-medium text-slate-700 dark:text-slate-300';

const CHAVES = ['oc-registros', 'oc-minhas-ciencias', 'oc-meus-links'];

async function recarregarTudo(queryClient: ReturnType<typeof useQueryClient>) {
  window.dispatchEvent(new Event(EVENTO_OCORRENCIAS_ALTERADAS)); // contador do menu
  await Promise.all(CHAVES.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
}

/** Recarrega tudo o que as telas de registro leem, depois de uma ação. */
export function useRecarregarRegistros() {
  const queryClient = useQueryClient();
  return () => recarregarTudo(queryClient);
}

export function mensagemErro(e: unknown): string {
  return e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.';
}

export function ModalBase({
  titulo,
  aoFechar,
  rodape,
  largura = 'max-w-lg',
  children,
}: {
  titulo: ReactNode;
  aoFechar: () => void;
  rodape?: ReactNode;
  largura?: string;
  children: ReactNode;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto px-4 py-16" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={aoFechar} />
      <div className={`relative w-full ${largura} rounded-2xl border border-slate-200/50 bg-white text-slate-700 shadow-2xl dark:border-white/10 dark:bg-gray-800 dark:text-slate-300`}>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-white/10">
          <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">{titulo}</h2>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Fechar"
            className="flex h-7 w-7 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">{children}</div>
        {rodape && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-white/10 dark:bg-white/5">
            {rodape}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
      {texto}
    </p>
  );
}

/** Pede um texto obrigatório (motivo de devolução, cancelamento, recusa) e confirma. */
export function ModalTexto({
  titulo,
  explicacao,
  rotulo,
  confirmar,
  perigo,
  aoConfirmar,
  aoFechar,
}: {
  titulo: string;
  explicacao: ReactNode;
  rotulo: string;
  confirmar: string;
  perigo?: boolean;
  aoConfirmar: (texto: string) => Promise<unknown>;
  aoFechar: () => void;
}) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar() {
    setEnviando(true);
    setErro(null);
    try {
      await aoConfirmar(texto.trim());
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setEnviando(false);
    }
  }

  return (
    <ModalBase
      titulo={titulo}
      aoFechar={aoFechar}
      rodape={
        <>
          <button type="button" className={BTN_SECUNDARIO} onClick={aoFechar}>
            Voltar
          </button>
          <button
            type="button"
            className={perigo ? BTN_PERIGO : BTN_PRIMARIO}
            disabled={!texto.trim() || enviando}
            onClick={enviar}
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {confirmar}
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-400">{explicacao}</p>
      <label className={ROTULO}>
        {rotulo}
        <textarea className={CAMPO} rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus />
      </label>
      <Erro texto={erro} />
    </ModalBase>
  );
}

/** Pede uma data (prazo da resolução) e confirma. */
// ─── Autentique ──────────────────────────────────────────────────────────────

/** Links de assinatura da conta logada (documento → link), só documentos em andamento. */
export function useMeusLinks() {
  return useQuery({ queryKey: ['oc-meus-links'], queryFn: meusLinks });
}

// Registro cujo documento foi aberto no Autentique: ao voltar à aba, relê.
let aguardandoAssinatura: string | null = null;

/**
 * Abre o Autentique numa aba nova. A aba abre antes do await (gerar o
 * documento leva alguns segundos) para o navegador não bloquear o pop-up.
 */
export async function abrirNoAutentique(registroId: string, obterLink: () => Promise<{ link: string | null }> | { link: string | null }) {
  const aba = window.open('about:blank', '_blank');
  try {
    const { link } = await obterLink();
    if (!link) throw new Error('O Autentique não devolveu o link. Use o link que chegou por e-mail.');
    aguardandoAssinatura = registroId;
    if (aba) {
      aba.opener = null;
      aba.location.href = link;
    } else {
      window.location.assign(link);
    }
  } catch (e) {
    aba?.close();
    throw e;
  }
}

/** Ao voltar do Autentique, relê o documento (o webhook pode atrasar) e recarrega as telas. */
export function useRecarregarAoVoltar() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const aoVoltar = async () => {
      if (document.visibilityState !== 'visible' || !aguardandoAssinatura) return;
      const id = aguardandoAssinatura;
      aguardandoAssinatura = null;
      await atualizarDoAutentique(id).catch(() => undefined);
      await recarregarTudo(queryClient);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [queryClient]);
}
