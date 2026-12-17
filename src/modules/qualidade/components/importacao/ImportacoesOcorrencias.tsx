// Aba Importações de Ocorrências: envio de ocorrências antigas (PDF, imagem,
// DOCX), leitura pela IA e a fila de revisão (openspec
// qualidade-medidas-disciplinares-ia). Até 15 arquivos a leitura é na hora;
// acima, o lote vai à Batch API e a aba consulta a cada minuto enquanto aberta.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Loader2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ACCEPT, consultarLotes, continuarEnvio, criarLote, descartarLote, envioIncompleto, LIMITE_IMEDIATO, listarLotes, motivoDaFalha,
  processarLote, statusVisivel, validarArquivos,
  type EnvioDoLote, type ItemImportacao, type Lote, type StatusItem, type StatusLote,
} from '../../importacaoOcorrencias.js';
import { formatarDataHora } from '../../domain/ocorrenciaRegistro.js';
import { Skeleton } from '../ui/Skeleton.js';
import { ErrorState } from '../ui/ErrorState.js';
import { Pilula, TEXTO_FRACO, TOM, type Tom } from '../ui/tons.js';
import { BTN_PRIMARIO, BTN_SECUNDARIO, Erro, mensagemErro, ModalBase } from '../registros/ui.js';
import { RevisaoImportacaoDrawer } from './RevisaoImportacaoDrawer.js';

const STATUS_LOTE: Record<StatusLote, { rotulo: string; tom: Tom }> = {
  enviado: { rotulo: 'Enviando', tom: 'slate' },
  processando: { rotulo: 'IA lendo os arquivos', tom: 'blue' },
  pronto: { rotulo: 'Pronto para revisão', tom: 'amber' },
  concluido: { rotulo: 'Concluído', tom: 'emerald' },
  erro: { rotulo: 'Erro', tom: 'red' },
};

const STATUS_ITEM: Record<StatusItem, { rotulo: string; tom: Tom }> = {
  pendente: { rotulo: 'Aguardando leitura', tom: 'slate' },
  lido: { rotulo: 'Revisar', tom: 'amber' },
  erro: { rotulo: 'Erro na leitura', tom: 'red' },
  confirmado: { rotulo: 'Confirmado', tom: 'emerald' },
  descartado: { rotulo: 'Descartado', tom: 'apagado' },
};

/** Arrastar e soltar arquivos. dragenter/dragleave disparam a cada filho: o contador evita o destaque piscando. */
function useSoltarArquivos(ativo: boolean, aoSoltar: (arquivos: File[]) => void) {
  const [arrastando, setArrastando] = useState(false);
  const profundidade = useRef(0);
  const temArquivo = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  return {
    arrastando: ativo && arrastando,
    alvo: {
      onDragEnter: (e: DragEvent) => {
        if (!ativo || !temArquivo(e)) return;
        e.preventDefault();
        profundidade.current += 1;
        setArrastando(true);
      },
      // Sem preventDefault no dragover/drop o navegador abre o arquivo na aba:
      // inativo também cancela, só que recusando a cópia (o modal fica dentro desta árvore).
      onDragOver: (e: DragEvent) => {
        if (!temArquivo(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = ativo ? 'copy' : 'none';
        if (ativo) e.stopPropagation(); // a aba (inativa por trás do modal) não troca para 'none'
      },
      onDragLeave: (e: DragEvent) => {
        if (!ativo || !temArquivo(e)) return;
        profundidade.current = Math.max(0, profundidade.current - 1);
        if (!profundidade.current) setArrastando(false);
      },
      onDrop: (e: DragEvent) => {
        if (!temArquivo(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!ativo) return;
        profundidade.current = 0;
        setArrastando(false);
        if (e.dataTransfer.files.length) aoSoltar(Array.from(e.dataTransfer.files));
      },
    },
  };
}

const chave = (f: File) => `${f.name}:${f.size}`;

const textoDoProgresso = (n: number, total: number, etapa: 'lendo' | 'preparando' | 'enviando') =>
  etapa === 'lendo' ? `IA lendo ${n} de ${total}…` : etapa === 'preparando' ? `Preparando ${n} de ${total} para a IA…` : 'Enviando o lote à IA…';

/** Depois do envio: o que foi, o que ficou de fora e por quê, arquivo por arquivo. */
function ResumoEnvio({ enviados, jaImportados, falhas }: Omit<EnvioDoLote, 'lote'> & { enviados: number }) {
  return (
    <div className="space-y-3 text-sm">
      {enviados > 0 && (
        <p className={`flex items-start gap-1.5 ${TOM.emerald.texto}`}>
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
          {enviados} arquivo(s) enviados à IA. Acompanhe o lote na lista.
        </p>
      )}
      {falhas.length > 0 && (
        <div className={`rounded-lg border px-3 py-2 ${TOM.red.pilula}`}>
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
            {falhas.length === 1
              ? `Somente o arquivo "${falhas[0].nome}" não foi importado.`
              : `Somente estes ${falhas.length} arquivos não foram importados:`}
          </p>
          {falhas.length === 1 ? (
            <p className="mt-1 pl-5">Motivo: {falhas[0].motivo}. Envie esse arquivo de novo sozinho.</p>
          ) : (
            <ul className="mt-1 max-h-32 list-disc space-y-0.5 overflow-y-auto pl-9">
              {falhas.map((f, i) => <li key={`${f.nome}-${i}`}><strong>{f.nome}</strong>: {f.motivo}</li>)}
            </ul>
          )}
        </div>
      )}
      {jaImportados.length > 0 && (
        <details className={TEXTO_FRACO}>
          <summary className="cursor-pointer">{jaImportados.length} arquivo(s) já tinham sido importados e ficaram de fora</summary>
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5">
            {jaImportados.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function ModalEnvio({ iniciais, aoFechar, aoConcluir }: { iniciais: File[]; aoFechar: () => void; aoConcluir: (fechar: boolean) => void }) {
  const [arquivos, setArquivos] = useState<File[]>(() => validarArquivos(iniciais).aceitos);
  const [recusados, setRecusados] = useState<string[]>(() => validarArquivos(iniciais).recusados);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<(Omit<EnvioDoLote, 'lote'> & { enviados: number }) | null>(null);
  const emLote = arquivos.length > LIMITE_IMEDIATO;

  // Acrescenta à lista (sem repetir); arquivos recusados só geram aviso.
  function adicionar(novos: File[]) {
    const { aceitos, recusados: r } = validarArquivos(novos);
    setArquivos((atuais) => [...atuais, ...aceitos.filter((a) => !atuais.some((x) => chave(x) === chave(a)))]);
    setRecusados(r);
  }
  const soltar = useSoltarArquivos(!progresso, adicionar);

  async function enviar() {
    setErro(null);
    setResultado(null);
    let enviado = false;
    try {
      setProgresso(`Conferindo ${arquivos.length} arquivo(s)…`);
      const { lote, jaImportados, falhas } = await criarLote(arquivos, (n) => setProgresso(`Enviando ${n} de ${arquivos.length}…`));
      enviado = !!lote;
      setArquivos([]);
      if (lote) await processarLote(lote, (n, etapa) => setProgresso(textoDoProgresso(n, lote.itens.length, etapa)));
      setProgresso(null);
      // Com arquivo de fora, o modal fica aberto para ler; sem, fecha.
      if (jaImportados.length || falhas.length) {
        setResultado({ enviados: lote?.itens.length ?? 0, jaImportados, falhas });
        aoConcluir(false);
      } else aoConcluir(true);
    } catch (e) {
      setErro(enviado ? `${motivoDaFalha(e)} Os arquivos já subiram: use "Continuar envio" na lista.` : motivoDaFalha(e));
      setProgresso(null);
      if (enviado) aoConcluir(false);
    }
  }

  return (
    <ModalBase
      titulo="Importar ocorrências antigas"
      largura="max-w-xl"
      aoFechar={progresso ? () => undefined : aoFechar}
      rodape={
        <>
          <button type="button" className={BTN_SECUNDARIO} disabled={!!progresso} onClick={aoFechar}>
            Cancelar
          </button>
          <button type="button" className={BTN_PRIMARIO} disabled={!arquivos.length || !!progresso} onClick={() => void enviar()}>
            {progresso && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {emLote ? 'Enviar lote à IA' : 'Enviar e ler'}
          </button>
        </>
      }
    >
      <p className="text-sm">
        Envie os registros de ocorrência anteriores ao FlowLab. A IA transcreve cada um e você confere antes de virar registro. Prefira a
        versão escaneada com assinaturas.
      </p>
      <label
        {...soltar.alvo}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
          soltar.arrastando
            ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:border-blue-400 dark:text-blue-300'
            : 'border-gray-300 text-slate-600 hover:bg-gray-50 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/5'
        }`}
      >
        <Upload className="h-5 w-5" aria-hidden />
        <span className="font-medium">{soltar.arrastando ? 'Solte para adicionar' : 'Arraste os arquivos para cá ou clique para escolher'}</span>
        <span className={`text-xs ${TEXTO_FRACO}`}>PDF, JPG, PNG ou DOCX, até 10 MB cada</span>
        <input
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          disabled={!!progresso}
          onChange={(e) => {
            adicionar(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </label>
      {arquivos.length > 0 && (
        <ul className="max-h-48 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100 dark:divide-white/5 dark:border-white/10">
          {arquivos.map((a) => (
            <li key={chave(a)} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <FileText className="h-4 w-4 flex-none text-slate-400" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              <span className={`text-xs tabular-nums ${TEXTO_FRACO}`}>{(a.size / 1024 / 1024).toFixed(1)} MB</span>
              <button
                type="button"
                aria-label={`Tirar ${a.name}`}
                disabled={!!progresso}
                onClick={() => setArquivos((l) => l.filter((x) => chave(x) !== chave(a)))}
                className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-gray-100 hover:text-red-600 dark:text-slate-400 dark:hover:bg-white/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {arquivos.length > 0 && (
        <p className="text-sm">
          <strong className="text-slate-800 dark:text-slate-100">{arquivos.length} arquivo(s).</strong>{' '}
          {emLote
            ? `Acima de ${LIMITE_IMEDIATO}, a leitura vai em lote (mais barata) e pode levar de minutos a algumas horas. Você recebe um aviso no sino quando terminar.`
            : 'A leitura é feita agora, arquivo por arquivo.'}
        </p>
      )}
      {recusados.length > 0 && (
        <ul className={`space-y-0.5 text-sm ${TOM.amber.texto}`}>
          {recusados.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      {progresso && (
        <p className={`flex items-center gap-2 text-sm ${TEXTO_FRACO}`} aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {progresso} Não feche esta janela.
        </p>
      )}
      {resultado && <ResumoEnvio {...resultado} />}
      <Erro texto={erro} />
    </ModalBase>
  );
}

/** Lote que subiu mas não chegou à IA: continua de onde parou ou descarta (apaga os arquivos). */
function EnvioIncompleto({ lote, aoMudar }: { lote: Lote; aoMudar: () => void }) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  async function agir(acao: () => Promise<void>, texto: string) {
    setErro(null);
    setOcupado(texto);
    try {
      await acao();
    } catch (e) {
      setErro(motivoDaFalha(e));
    } finally {
      setOcupado(null);
      aoMudar();
    }
  }
  const pendentes = lote.itens.filter((i) => i.status === 'pendente').length;
  return (
    <div className={`mx-4 mb-3 space-y-2 rounded-lg border px-3 py-2 text-sm ${TOM.amber.pilula}`}>
      <p>Se o envio parou no meio, continue daqui ({pendentes} arquivo(s) já subiram) ou descarte e envie de novo.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={BTN_PRIMARIO}
          disabled={!!ocupado || !pendentes}
          onClick={() => void agir(() => continuarEnvio(lote, (n, etapa) => setOcupado(textoDoProgresso(n, pendentes, etapa))), 'Continuando…')}
        >
          Continuar envio
        </button>
        <button
          type="button"
          className={BTN_SECUNDARIO}
          disabled={!!ocupado}
          onClick={() => {
            if (window.confirm(`Descartar este envio e apagar os ${lote.itens.length} arquivo(s)?`)) void agir(() => descartarLote(lote), 'Descartando…');
          }}
        >
          Descartar envio
        </button>
        {ocupado && (
          <span className="flex items-center gap-1.5" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {ocupado}
          </span>
        )}
      </div>
      <Erro texto={erro} />
    </div>
  );
}

/**
 * Um lote da lista. Recolhido enquanto a IA lê (só o cabeçalho, com a faixa
 * animada) e quando não há nada a fazer; aberto quando há o que revisar.
 */
function CartaoLote({ lote, canManage, aoMudar, aoAbrir }: {
  lote: Lote; canManage: boolean; aoMudar: () => void; aoAbrir: (itemId: string) => void;
}) {
  const visivel = statusVisivel(lote);
  const [aberto, setAberto] = useState(visivel === 'pronto');
  const st = STATUS_LOTE[visivel];
  const lendo = lote.status === 'processando';
  const aRevisar = lote.itens.filter((i) => i.status === 'lido' && !i.item_principal_id).length;
  const idLista = `lote-${lote.id}`;
  return (
    <section className={`glass-surface overflow-hidden rounded-2xl text-slate-700 dark:text-slate-300 ${lendo ? 'ring-1 ring-blue-500/30' : ''}`}>
      <button
        type="button"
        aria-expanded={aberto}
        aria-controls={idLista}
        onClick={() => setAberto((a) => !a)}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-white/5"
      >
        <div className="flex min-w-0 items-center gap-2">
          <ChevronDown className={`h-4 w-4 flex-none text-slate-400 transition-transform ${aberto ? '' : '-rotate-90'}`} aria-hidden />
          <div className="min-w-0">
            <h2 className="font-semibold text-slate-800 dark:text-slate-100">
              {lote.itens.length} arquivo(s) · {formatarDataHora(lote.criado_em)}
            </h2>
            <p className={`text-xs ${TEXTO_FRACO}`}>
              {lendo
                ? 'A IA está lendo os arquivos. Você recebe um aviso no sino quando terminar.'
                : lote.modo === 'batch' ? 'Leitura em lote' : 'Leitura imediata'}
              {aRevisar > 0 && ` · ${aRevisar} para revisar`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {lendo && (
            <span className="relative flex h-2.5 w-2.5" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-blue-500" />
            </span>
          )}
          <Pilula tom={st.tom}>{st.rotulo}</Pilula>
        </div>
      </button>
      {lendo && (
        // Faixa indeterminada: o Batch do Gemini não informa progresso, só que está lendo.
        <div className="h-1 w-full overflow-hidden bg-blue-500/10" role="progressbar" aria-label="IA lendo os arquivos">
          <div className="h-full w-full animate-[shimmer_1.6s_linear_infinite] bg-[linear-gradient(90deg,transparent_0%,#3b82f6_50%,transparent_100%)] bg-[length:200%_100%]" />
        </div>
      )}
      {lote.erro && (
        <p className={`mx-4 my-3 flex items-start gap-1.5 rounded-lg border px-3 py-2 text-sm ${TOM.red.pilula}`}>
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
          {lote.erro} Envie os arquivos de novo.
        </p>
      )}
      {canManage && envioIncompleto(lote) && <EnvioIncompleto lote={lote} aoMudar={aoMudar} />}
      {aberto && (
        <ul id={idLista} className="border-t border-gray-100 dark:border-white/5">
          {lote.itens.map((item) => (
            // Lote imediato com item pendente: a leitura parou no meio (aba fechada); dá para ler de novo.
            <LinhaItem key={item.id} item={item} podeRelerPendente={lote.modo === 'imediato'} aoAbrir={() => aoAbrir(item.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function LinhaItem({ item, podeRelerPendente, aoAbrir }: { item: ItemImportacao; podeRelerPendente: boolean; aoAbrir: () => void }) {
  const st = STATUS_ITEM[item.status];
  const titulo = item.extraido?.titulo;
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-gray-100 px-4 py-2.5 text-sm first:border-t-0 dark:border-white/5">
      <FileText className="h-4 w-4 flex-none text-slate-400" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="truncate text-slate-800 dark:text-slate-100">{titulo ?? item.nome}</div>
        <div className={`truncate text-xs ${TEXTO_FRACO}`}>
          {titulo ? item.nome : null}
          {item.extraido?.data_fato && ` · fato em ${item.extraido.data_fato.split('-').reverse().join('/')}`}
          {item.item_principal_id && ' · juntado a outra versão'}
          {item.erro && ` · ${item.erro}`}
        </div>
      </div>
      {item.assinado !== null && item.status !== 'pendente' && (
        <Pilula tom={item.assinado ? 'emerald' : 'slate'}>{item.assinado ? 'Assinada' : 'Sem assinatura'}</Pilula>
      )}
      <Pilula tom={st.tom}>{st.rotulo}</Pilula>
      {(item.status === 'lido' || item.status === 'erro' || (item.status === 'pendente' && podeRelerPendente)) && !item.item_principal_id && (
        <button type="button" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={aoAbrir}>
          {item.status === 'lido' ? 'Revisar' : 'Ver'}
        </button>
      )}
    </li>
  );
}

export function ImportacoesOcorrencias({ canManage, seletor }: { canManage: boolean; seletor: ReactNode }) {
  const queryClient = useQueryClient();
  const [enviando, setEnviando] = useState<File[] | null>(null);
  // Soltar em qualquer ponto da aba abre o envio já com os arquivos.
  const soltarNaAba = useSoltarArquivos(canManage && !enviando, (arquivos) => setEnviando(arquivos));
  const [revisando, setRevisando] = useState<{ lote: Lote; itemId: string } | null>(null);
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['qa-importacoes'], queryFn: listarLotes });
  const processando = data?.some((l) => l.status === 'processando') ?? false;

  // Lote no Batch: consulta a cada minuto enquanto a aba está aberta (o cron é a reserva).
  useEffect(() => {
    if (!processando || !canManage) return;
    const t = window.setInterval(() => {
      void consultarLotes().then(() => refetch()).catch(() => undefined);
    }, 60_000);
    return () => window.clearInterval(t);
  }, [processando, canManage, refetch]);

  const loteAtual = revisando && data?.find((l) => l.id === revisando.lote.id);

  return (
    <div {...soltarNaAba.alvo} className="relative min-h-[60vh] animate-fade-in space-y-6">
      {soltarNaAba.arrastando && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-500/10 backdrop-blur-[2px] dark:border-blue-400">
          <p className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-blue-700 shadow-lg dark:bg-gray-800 dark:text-blue-300">
            <Upload className="h-5 w-5" aria-hidden />
            Solte para importar
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Ocorrências</h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">Ocorrências anteriores ao FlowLab, transcritas pela IA e revisadas pela Qualidade.</p>
        </div>
        {canManage && (
          <button type="button" className={BTN_PRIMARIO} onClick={() => setEnviando([])}>
            <Upload className="h-4 w-4" aria-hidden />
            Importar ocorrências antigas
          </button>
        )}
      </div>

      {seletor}

      {isLoading && <Skeleton className="h-64" />}
      {isError && <ErrorState titulo="Não foi possível carregar as importações" descricao={mensagemErro(error)} aoTentarNovamente={() => refetch()} />}
      {data && !data.length && (
        <p className="glass-surface rounded-2xl p-8 text-center text-sm text-gray-500 dark:text-slate-400">
          {canManage
            ? 'Nenhuma importação ainda. Arraste os registros antigos para cá (de preferência escaneados com assinatura) para a IA transcrever.'
            : 'Nenhuma importação ainda.'}
        </p>
      )}

      {data?.map((lote) => (
        <CartaoLote
          key={lote.id}
          lote={lote}
          canManage={canManage}
          aoMudar={() => refetch()}
          aoAbrir={(itemId) => setRevisando({ lote, itemId })}
        />
      ))}

      {enviando && (
        <ModalEnvio
          iniciais={enviando}
          aoFechar={() => setEnviando(null)}
          aoConcluir={(fechar) => {
            if (fechar) setEnviando(null);
            void queryClient.invalidateQueries({ queryKey: ['qa-importacoes'] });
          }}
        />
      )}
      {revisando && loteAtual && (
        <RevisaoImportacaoDrawer
          lote={loteAtual}
          itemId={revisando.itemId}
          canManage={canManage}
          aoFechar={() => setRevisando(null)}
          aoMudar={() => queryClient.invalidateQueries({ queryKey: ['qa-importacoes'] })}
        />
      )}
    </div>
  );
}
