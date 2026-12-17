import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Search, X } from 'lucide-react';
import Select from '../../../components/Select';
import { formatCurrency, formatData, idsOperadorasConsideradasMeta } from '../utils/formato';
import { opcoesOperadoraAging, rotuloAtraso, saldoTotal } from '../utils/agingDetalhe';
import { useAgingDetalhe } from '../hooks/useAgingDetalhe';
import { LoadingSpinner } from '../../../components/PageLoadingSkeleton';
import type { AgingSelecao, OperadoraResumo } from '../types';

// Drill-down do widget "Aging da carteira" (issue 41): clicar numa faixa
// abre este modal com a lista de títulos por trás do agregado, de todas as
// operadoras da faixa — "não pode ser só gráfico", pedido explícito da
// usuária. A consulta mora em useAgingDetalhe (react-query, ADR 0002), com o
// recorte de "título em aberto" e o teto de linhas; as regras de exibição em
// utils/agingDetalhe.ts.
//
// Para a cobrança, a lista filtra por operadora e busca pelo número da nota.
// Os dois filtros vão para a consulta (não recortam só as linhas já carregadas),
// então o teto de linhas e a contagem valem para o recorte filtrado.

/** Espera de digitação antes de consultar a busca por nota. */
const ESPERA_BUSCA_MS = 300;

const CAMPO_FILTRO =
  'px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm text-gray-900 dark:text-gray-100';

interface Props extends AgingSelecao {
  /** Whitelist de operadoras consideradas na meta — mesmo recorte que o
   *  gráfico já aplica por trás (ver fat_dashboard_receber). */
  operadoras: OperadoraResumo[];
  onFechar: () => void;
}

const AgingDetalheModal: React.FC<Props> = ({
  bucket,
  rotulo,
  operadoras,
  onFechar,
}) => {
  /** '' = todas as operadoras da meta. */
  const [operadoraId, setOperadoraId] = useState('');
  const [buscaNota, setBuscaNota] = useState('');
  const [notaConsultada, setNotaConsultada] = useState('');

  useEffect(() => {
    const espera = setTimeout(() => setNotaConsultada(buscaNota.trim()), ESPERA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [buscaNota]);

  const opcoesOperadora = useMemo(() => opcoesOperadoraAging(operadoras), [operadoras]);
  const operadorasMeta = useMemo(() => idsOperadorasConsideradasMeta(operadoras), [operadoras]);

  const { data, isPending: loading, error } = useAgingDetalhe({
    bucket,
    operadoraId,
    operadorasMeta,
    nota: notaConsultada,
  });
  const itens = useMemo(() => data?.itens ?? [], [data]);
  const total = data?.total ?? 0;
  const erro = error ? error.message || 'Não foi possível carregar os títulos desta faixa.' : null;
  const saldo = useMemo(() => saldoTotal(itens), [itens]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const filtrando = operadoraId !== '' || notaConsultada !== '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onFechar();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Detalhe do aging"
        className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-2xl rounded-3xl w-full max-w-3xl max-h-[85vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-slate-700/50">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Aging da carteira — {rotulo}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Títulos em aberto nesta faixa, por vencimento
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/70"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-6 pt-4">
          <Select
            value={operadoraId}
            onChange={setOperadoraId}
            options={opcoesOperadora}
            ariaLabel="Operadora"
            controlClass={`${CAMPO_FILTRO} min-w-[14rem]`}
            searchable
            searchPlaceholder="Buscar operadora"
          />
          <label className="relative flex-1 min-w-[10rem]">
            <span className="sr-only">Número da nota</span>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={buscaNota}
              onChange={(e) => setBuscaNota(e.target.value)}
              placeholder="Número da nota"
              className={`${CAMPO_FILTRO} w-full pl-9`}
            />
          </label>
          {!loading && !erro && (
            <p className="w-full text-xs text-gray-500 dark:text-gray-400">
              {total} título{total === 1 ? '' : 's'}
              {total === itens.length && <> · saldo de <strong className="text-gray-800 dark:text-gray-100">{formatCurrency(saldo)}</strong></>}
            </p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {erro && (
            <div className="mb-3 p-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-16"><LoadingSpinner /></div>
          ) : itens.length === 0 ? (
            <p className="py-16 text-center text-sm text-gray-500 dark:text-gray-400">
              {filtrando ? 'Nenhum título em aberto nesta faixa com esses filtros.' : 'Nenhum título em aberto nesta faixa.'}
            </p>
          ) : (
            <>
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white dark:bg-slate-900">
                  <tr className="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-slate-700">
                    <th className="py-2 pr-2">Operadora</th>
                    <th className="py-2 px-2">Nota</th>
                    <th className="py-2 px-2">Lote</th>
                    <th className="py-2 px-2">Vencimento</th>
                    <th className="py-2 px-2 text-right">Saldo</th>
                    <th className="py-2 pl-2 text-right">Atraso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {itens.map((item) => (
                    <tr key={item.id} className="text-gray-700 dark:text-gray-200">
                      <td className="py-2 pr-2 truncate max-w-[220px]">{item.operadoraNome ?? '—'}</td>
                      <td className="py-2 px-2">
                        {item.numeroNota || <span className="text-gray-400 dark:text-gray-500">—</span>}
                      </td>
                      <td
                        className="py-2 px-2 truncate max-w-[160px] tabular-nums"
                        title={item.lotes.join(', ') || undefined}
                      >
                        {item.lotes.length === 0
                          ? <span className="text-gray-400 dark:text-gray-500">—</span>
                          : item.lotes.join(', ')}
                      </td>
                      <td className="py-2 px-2 tabular-nums">{formatData(item.dataVencimento)}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-medium text-gray-900 dark:text-gray-100">
                        {formatCurrency(item.valorSaldo)}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right whitespace-nowrap ${
                          item.diasAtraso !== null && item.diasAtraso > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-gray-400'
                        }`}
                      >
                        {rotuloAtraso(item.diasAtraso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {total > itens.length && (
                <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">
                  Mostrando os {itens.length} títulos mais urgentes de {total} nesta faixa
                  {!filtrando && ': filtre por operadora para ver todos os dela'}.
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end px-6 py-4 border-t border-gray-100 dark:border-slate-700/50">
          <button
            type="button"
            onClick={onFechar}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-blue-500 text-white shadow-md hover:bg-blue-600 transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

export default AgingDetalheModal;
