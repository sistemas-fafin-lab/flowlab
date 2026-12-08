import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2, Search } from 'lucide-react';
import { mesesAnteriores, rotuloPeriodo, type Periodo } from '../utils/datas';
import { ROTULO_STATUS, type StatusGuia } from '../utils/dominio';
import { ABAS, type Aba } from '../utils/filtros';

// Peças comuns às telas "Recebimento de guias" e "Situação das guias"
// (protótipo .design-sync/ProtocoloGuias_Fat.html).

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

export const SeletorPeriodo: React.FC<{ periodo: Periodo; onMudar: (p: Periodo) => void; rotulo: string }> = ({ periodo, onMudar, rotulo }) => {
  const meses = mesesAnteriores(12);
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
      {rotulo}
      <select className={CAMPO} value={periodo} onChange={(e) => onMudar(e.target.value as Periodo)}>
        <option value="7dias">{rotuloPeriodo('7dias')}</option>
        <option value="hoje">{rotuloPeriodo('hoje')}</option>
        <option value="mes">{rotuloPeriodo('mes')}</option>
        <optgroup label="Meses anteriores">
          {meses.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.rotulo}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
};

export const SeletorConvenio: React.FC<{ convenios: string[]; valor: string; onMudar: (v: string) => void }> = ({ convenios, valor, onMudar }) => (
  <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
    Convênio
    <select className={CAMPO} value={valor} onChange={(e) => onMudar(e.target.value)}>
      <option value="">Todos</option>
      {convenios.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  </label>
);

export const CampoBusca = React.forwardRef<
  HTMLInputElement,
  { valor: string; onMudar: (v: string) => void; onEnter?: () => void; placeholder: string; rotulo: string }
>(({ valor, onMudar, onEnter, placeholder, rotulo }, ref) => (
  <label className="flex min-w-[260px] flex-1 flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
    {rotulo}
    <span className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
      <input
        ref={ref}
        type="search"
        className={`${CAMPO} w-full pl-9`}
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
    </span>
  </label>
));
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
