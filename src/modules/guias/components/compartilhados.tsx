import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FileSpreadsheet, FileText, Loader2, ScanLine, Search, SlidersHorizontal, X } from 'lucide-react';
import type { FiltroDatas } from '../hooks/useGuias';
import type { Guia } from '../types';
import { atalhosDeData, resumoDias } from '../utils/datas';
import { ROTULO_SETOR, ROTULO_STATUS, type StatusGuia } from '../utils/dominio';
import {
  ABAS,
  enviadoPor,
  NAO_CONFERIDAS,
  nomeClinica,
  nomeConvenio,
  opcoes,
  type Aba,
  type Filtros,
  type FiltroSetor,
  type GrupoEnvio,
  type Placar,
} from '../utils/filtros';

// Peças comuns às telas "Recebimento de guias" e "Situação das guias"
// (protótipo .design-sync/ProtocoloGuias_Fat (2).html).

export const CARD = 'bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700';
export const BOTAO_SEC =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-xl border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 hover:border-gray-400 disabled:opacity-50 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-700';
export const CAMPO =
  'min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-800 dark:text-gray-100 dark:border-gray-600';

const COR_STATUS: Record<StatusGuia, string> = {
  aguardando: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:border-amber-800',
  recebido: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-200 dark:border-emerald-800',
  nao_recebido: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-900/30 dark:text-orange-200 dark:border-orange-800',
  devolvido: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-200 dark:border-red-800',
};

export const BadgeStatus: React.FC<{ status: StatusGuia }> = ({ status }) => (
  <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${COR_STATUS[status]}`}>
    {ROTULO_STATUS[status]}
  </span>
);

export const AbasStatus: React.FC<{ aba: Aba; contagem: Record<Aba, number>; onEscolher: (a: Aba) => void }> = ({ aba, contagem, onEscolher }) => (
  <div role="toolbar" aria-label="Filtrar por situação" className="flex flex-wrap border-b border-gray-200 dark:border-gray-700">
    {ABAS.map((a) => {
      const ativo = a.id === aba;
      return (
        <button
          key={a.id}
          type="button"
          aria-pressed={ativo}
          onClick={() => onEscolher(a.id)}
          className={`-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-2 px-3.5 text-sm ${
            ativo ? 'border-blue-600 font-semibold text-blue-600 dark:text-blue-400' : 'border-transparent font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
          }`}
        >
          {a.rotulo}
          <span className={`rounded-full px-2 text-xs ${ativo ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
            {contagem[a.id]}
          </span>
        </button>
      );
    })}
  </div>
);

export const Seletor: React.FC<{ rotulo: string; valor: string; opcoes: { valor: string; rotulo: string }[]; todos?: string; onMudar: (v: string) => void }> = ({
  rotulo,
  valor,
  opcoes,
  todos = 'Todos',
  onMudar,
}) => (
  <label className="flex flex-col gap-1 text-xs font-semibold text-gray-600 dark:text-gray-400">
    {rotulo}
    <select className={`${CAMPO} font-normal`} value={valor} onChange={(e) => onMudar(e.target.value)}>
      <option value="">{todos}</option>
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.rotulo}
        </option>
      ))}
    </select>
  </label>
);

const comoOpcoes = (lista: string[]) => lista.map((v) => ({ valor: v, rotulo: v }));

const ESCOLHER = 'escolher';

/** Filtro de data num select (Qualquer data, Hoje, Ontem, Últimos 7 dias, Este mês, Escolher datas…); De/Até só no "Escolher datas". */
export const FiltroData: React.FC<{ titulo: string; prefixo?: string; de: string; ate: string; onMudar: (de: string, ate: string) => void }> = ({ titulo, prefixo, de, ate, onMudar }) => {
  const atalhos = atalhosDeData();
  const [escolhendo, setEscolhendo] = useState(false);
  const indice = atalhos.findIndex((a) => a.de === de && a.ate === ate);
  const valor = escolhendo || indice < 0 ? ESCOLHER : String(indice);
  const rotulo = (r: string) => (prefixo ? `${prefixo}: ${r.toLowerCase()}` : r);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={titulo}
        className={`${CAMPO} font-medium`}
        value={valor}
        onChange={(e) => {
          const v = e.target.value;
          setEscolhendo(v === ESCOLHER);
          if (v !== ESCOLHER) onMudar(atalhos[Number(v)].de, atalhos[Number(v)].ate);
        }}
      >
        {atalhos.map((a, i) => (
          <option key={a.rotulo} value={String(i)}>
            {rotulo(a.rotulo)}
          </option>
        ))}
        <option value={ESCOLHER}>{rotulo('Escolher datas…')}</option>
      </select>
      {valor === ESCOLHER && (
        <>
          <label className="flex items-center gap-1.5 text-xs font-bold text-gray-600 dark:text-gray-400">
            De
            <input type="date" className={CAMPO} value={de} max={ate || undefined} onChange={(e) => onMudar(e.target.value, ate)} aria-label={`${titulo}: de`} />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-bold text-gray-600 dark:text-gray-400">
            Até
            <input type="date" className={CAMPO} value={ate} min={de || undefined} onChange={(e) => onMudar(de, e.target.value)} aria-label={`${titulo}: até`} />
          </label>
          {de && ate && de > ate && (
            <span className="flex items-center gap-1 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> “De” depois de “Até”
            </span>
          )}
        </>
      )}
    </div>
  );
};

/**
 * Barra de filtros: o que vem em `inicio` (busca/bipe, setor), Data de envio e o botão "Filtros",
 * que abre quem enviou, quem recebeu, clínica, convênio e data de conferência. Os filtros ativos
 * viram etiquetas removíveis.
 */
export const BarraFiltros: React.FC<{
  filtros: Filtros;
  onFiltros: (f: Filtros) => void;
  datas: FiltroDatas;
  onDatas: (d: FiltroDatas) => void;
  guias: Guia[];
  inicio?: React.ReactNode;
  fim?: React.ReactNode;
  extra?: React.ReactNode;
}> = ({ filtros, onFiltros, datas, onDatas, guias, inicio, fim, extra }) => {
  const [aberto, setAberto] = useState(false);
  const idPainel = useId();
  const set = (k: keyof Filtros) => (v: string) => onFiltros({ ...filtros, [k]: v });
  const recebidoPor = [...comoOpcoes(opcoes(guias, (g) => g.conferida_por_nome)), { valor: NAO_CONFERIDAS, rotulo: 'Ainda não conferidas' }];
  const enviadoPorOpcoes = opcoes(guias, enviadoPor).map((nome) => {
    const g = guias.find((x) => enviadoPor(x) === nome);
    return { valor: nome, rotulo: g?.setor ? `${nome} · ${ROTULO_SETOR[g.setor]}` : nome };
  });
  const tags = [
    filtros.enviadoPor && { rotulo: `Enviado por: ${filtros.enviadoPor}`, tirar: () => set('enviadoPor')('') },
    filtros.recebidoPor && { rotulo: filtros.recebidoPor === NAO_CONFERIDAS ? 'Ainda não conferidas' : `Recebido por: ${filtros.recebidoPor}`, tirar: () => set('recebidoPor')('') },
    filtros.clinica && { rotulo: `Clínica: ${filtros.clinica}`, tirar: () => set('clinica')('') },
    filtros.convenio && { rotulo: `Convênio: ${filtros.convenio}`, tirar: () => set('convenio')('') },
    (datas.confDe || datas.confAte) && { rotulo: `Conferência: ${resumoDias(datas.confDe, datas.confAte).toLowerCase()}`, tirar: () => onDatas({ ...datas, confDe: '', confAte: '' }) },
  ].filter((t): t is { rotulo: string; tirar: () => void } => Boolean(t));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {inicio}
        <FiltroData titulo="Data de envio" prefixo="Envio" de={datas.envioDe} ate={datas.envioAte} onMudar={(de, ate) => onDatas({ ...datas, envioDe: de, envioAte: ate })} />
        <button type="button" aria-expanded={aberto} aria-controls={idPainel} onClick={() => setAberto((a) => !a)} className={`${BOTAO_SEC} ${aberto ? 'border-blue-600 text-blue-700 dark:text-blue-300' : ''}`}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden /> Filtros
          {tags.length > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-xs font-bold text-white">{tags.length}</span>}
        </button>
        {fim}
      </div>
      {aberto && (
        <div id={idPainel} className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-900/40">
          <Seletor rotulo="Enviado por" valor={filtros.enviadoPor} opcoes={enviadoPorOpcoes} onMudar={set('enviadoPor')} />
          <Seletor rotulo="Recebido por" valor={filtros.recebidoPor} opcoes={recebidoPor} onMudar={set('recebidoPor')} />
          <Seletor rotulo="Clínica" todos="Todas" valor={filtros.clinica} opcoes={comoOpcoes(opcoes(guias, nomeClinica))} onMudar={set('clinica')} />
          <Seletor rotulo="Convênio" valor={filtros.convenio} opcoes={comoOpcoes(opcoes(guias, nomeConvenio))} onMudar={set('convenio')} />
          <div className="col-span-full flex flex-col gap-1 text-xs font-semibold text-gray-600 dark:text-gray-400">
            Data de conferência
            <FiltroData titulo="Data de conferência" de={datas.confDe} ate={datas.confAte} onMudar={(de, ate) => onDatas({ ...datas, confDe: de, confAte: ate })} />
          </div>
          {extra}
        </div>
      )}
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {tags.map((t) => (
            <span key={t.rotulo} className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-3 pr-1 text-xs font-semibold text-blue-800 dark:bg-blue-900/30 dark:text-blue-200">
              {t.rotulo}
              <button type="button" onClick={t.tirar} aria-label={`Tirar o filtro ${t.rotulo}`} className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-blue-100 dark:hover:bg-blue-900/50">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => {
              onFiltros({ ...filtros, enviadoPor: '', recebidoPor: '', clinica: '', convenio: '' });
              onDatas({ ...datas, confDe: '', confAte: '' });
            }}
            className="min-h-[32px] rounded-md px-2 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30"
          >
            Limpar tudo
          </button>
        </div>
      )}
    </div>
  );
};

const VIA: Partial<Record<FiltroSetor, string>> = { admissao: '· automático', atendimento: '· bipado' };

/** Cards compactos de setor: "X de N recebidas"; clicar escolhe o setor. */
export const CardsSetor: React.FC<{ placar: Record<FiltroSetor, Placar>; ativo: FiltroSetor; onEscolher: (s: FiltroSetor) => void }> = ({ placar, ativo, onEscolher }) => {
  const setores: FiltroSetor[] = ['todos', 'admissao', 'atendimento', ...(placar.sem.enviadas ? (['sem'] as const) : [])];
  return (
    <div role="group" aria-label="Setor de origem: enviadas e recebidas" className="flex flex-wrap gap-2.5">
      {setores.map((s) => {
        const p = placar[s];
        const faltam = p.enviadas - p.recebidas;
        const pct = (n: number) => (p.enviadas ? (n / p.enviadas) * 100 : 0);
        const partes = [
          p.naoRecebidas ? `${p.naoRecebidas} não ${p.naoRecebidas === 1 ? 'recebida' : 'recebidas'}` : '',
          p.devolvidas ? `${p.devolvidas} ${p.devolvidas === 1 ? 'devolvida' : 'devolvidas'}` : '',
        ].filter(Boolean);
        return (
          <button
            key={s}
            type="button"
            aria-pressed={ativo === s}
            onClick={() => onEscolher(s)}
            className={`flex min-w-[200px] flex-1 basis-[220px] flex-col gap-1.5 rounded-xl border px-3.5 py-2.5 text-left hover:border-blue-300 ${ativo === s ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600 dark:bg-blue-900/20' : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'}`}
          >
            <span className="flex w-full items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                {s === 'todos' ? 'Todos os setores' : ROTULO_SETOR[s]} <span className="font-normal text-gray-500">{VIA[s] ?? ''}</span>
              </span>
              <span className="text-[13px] tabular-nums text-gray-700 dark:text-gray-300">
                <strong className="text-base text-gray-900 dark:text-gray-100">{p.recebidas}</strong> de {p.enviadas} recebidas
              </span>
            </span>
            <span aria-hidden className="flex h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
              <span className="h-1.5 bg-emerald-600" style={{ width: `${pct(p.recebidas)}%` }} />
              <span className="h-1.5 bg-amber-500" style={{ width: `${pct(p.naoRecebidas + p.devolvidas)}%` }} />
            </span>
            <span className="text-xs text-gray-600 dark:text-gray-400">
              {!p.enviadas ? (
                'Nenhum envio com esses filtros'
              ) : faltam === 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Tudo recebido
                </span>
              ) : (
                <>
                  <strong className="text-amber-800 dark:text-amber-300">Faltam {faltam}</strong>
                  {partes.length ? ` · ${partes.join(', ')}` : ''}
                </>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
};

/** Linha de cabeçalho de um envio dentro da tabela. */
export const CabecalhoEnvio: React.FC<{ grupo: GrupoEnvio<Guia>; placar: Placar; colunas: number; acao?: React.ReactNode }> = ({ grupo, placar: p, colunas, acao }) => (
  <tr className="border-t border-gray-200 bg-slate-50 dark:border-gray-700 dark:bg-gray-900/40">
    <td colSpan={colunas} className="px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="min-w-0 text-[13px] text-gray-600 dark:text-gray-400">
          <strong className="text-gray-900 dark:text-gray-100">{ROTULO_SETOR[grupo.setor]}</strong> · {grupo.titulo} · {grupo.quando}
        </span>
        <span className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1 text-[13px] tabular-nums text-gray-700 dark:text-gray-300">
            {p.enviadas > 0 && p.recebidas === p.enviadas && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Tudo recebido" />}
            {p.recebidas} de {p.enviadas} recebidas
          </span>
          {acao}
        </span>
      </div>
    </td>
  </tr>
);

/** Aviso das pendentes enviadas antes do período de envio escolhido. */
export const AvisoPendentesAntes: React.FC<{ quantidade: number; onVer: () => void }> = ({ quantidade, onVer }) =>
  quantidade > 0 ? (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
      <AlertTriangle className="h-4 w-4" aria-hidden />
      {quantidade} {quantidade === 1 ? 'guia ainda não recebida foi enviada' : 'guias ainda não recebidas foram enviadas'} antes da data de envio escolhida.
      <button type="button" onClick={onVer} className="font-semibold underline">
        Ver todas as datas
      </button>
    </div>
  ) : null;

export const CampoBusca = React.forwardRef<
  HTMLInputElement,
  { valor: string; onMudar: (v: string) => void; onEnter?: () => void; placeholder: string; rotulo: string; bipe?: boolean; ocupado?: boolean; rotuloOculto?: boolean }
>(({ valor, onMudar, onEnter, placeholder, rotulo, bipe, ocupado, rotuloOculto }, ref) => {
  const Icone = bipe ? ScanLine : Search;
  return (
    <label className="flex min-w-[260px] flex-1 flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
      <span className={rotuloOculto ? 'sr-only' : undefined}>{rotulo}</span>
      <span className="relative">
        <Icone className={`pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 ${bipe ? 'text-blue-600' : 'text-gray-400'}`} aria-hidden />
        <input
          ref={ref}
          type={bipe ? 'text' : 'search'}
          autoComplete="off"
          className={`${CAMPO} w-full pl-10 pr-9`}
          placeholder={placeholder}
          value={valor}
          onChange={(e) => onMudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
        {ocupado && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-blue-600" aria-label="Processando bipe" />}
      </span>
    </label>
  );
});
CampoBusca.displayName = 'CampoBusca';

export type FormatoExportacao = 'xlsx' | 'pdf' | 'csv';

export const BotaoExportar: React.FC<{ onExportar: (f: FormatoExportacao) => Promise<void>; desabilitado?: boolean }> = ({ onExportar, desabilitado }) => {
  const [aberto, setAberto] = useState(false);
  const [gerando, setGerando] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fechar);
    return () => document.removeEventListener('mousedown', fechar);
  }, [aberto]);
  const escolher = async (f: FormatoExportacao) => {
    setAberto(false);
    setGerando(true);
    try {
      await onExportar(f);
    } finally {
      setGerando(false);
    }
  };
  return (
    <div ref={caixa} className="relative">
      <button type="button" className={BOTAO_SEC} disabled={desabilitado || gerando} aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
        {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Exportar
        <ChevronDown className="h-4 w-4" />
      </button>
      {aberto && (
        <div role="menu" className={`${CARD} absolute right-0 z-20 mt-2 w-44 overflow-hidden py-1`}>
          {(
            [
              ['xlsx', 'Excel (.xlsx)', FileSpreadsheet],
              ['pdf', 'PDF', FileText],
              ['csv', 'CSV', FileText],
            ] as const
          ).map(([f, rotulo, Icone]) => (
            <button
              key={f}
              type="button"
              role="menuitem"
              onClick={() => void escolher(f)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              <Icone className="h-4 w-4" />
              {rotulo}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const Paginacao: React.FC<{ pagina: number; total: number; porPagina: number; onMudar: (p: number) => void }> = ({ pagina, total, porPagina, onMudar }) => {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
      <button type="button" className={BOTAO_SEC} disabled={pagina <= 1} onClick={() => onMudar(pagina - 1)}>
        Anterior
      </button>
      <span>
        Página {pagina} de {paginas}
      </span>
      <button type="button" className={BOTAO_SEC} disabled={pagina >= paginas} onClick={() => onMudar(pagina + 1)}>
        Próxima
      </button>
    </div>
  );
};
