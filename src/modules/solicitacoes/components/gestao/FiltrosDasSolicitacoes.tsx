import React, { useState } from 'react';
import ReactDOM from 'react-dom';
import { Building2, Check, CheckCircle2, ChevronDown, Clock, Copy, Filter as FilterIcon, Play, Search, X, XCircle } from 'lucide-react';
import type { Request } from '../../../../types';
import { DEPARTMENTS } from '../../../../utils/permissions';
import {
  alternarCardDeStatus,
  contarPorStatus,
  escolherStatusNoMenu,
  type FiltroDeStatus,
  type FiltrosDaLista,
} from '../../domain/filtros';
import { ROTULO_DO_STATUS } from '../../domain/rotulos';
import { COR_DO_STATUS } from './compartilhado';

interface Props {
  filtros: FiltrosDaLista;
  onMudarFiltro: <K extends keyof FiltrosDaLista>(campo: K, valor: FiltrosDaLista[K]) => void;
  filtroDeStatus: FiltroDeStatus;
  onFiltroDeStatus: (filtro: FiltroDeStatus) => void;
  /** As que passam pelos demais filtros: a base da contagem dos cards de status. */
  baseDosCards: Request[];
  /** Quantas aparecem na lista com todos os filtros. */
  total: number;
  aprovaSolicitacoes: boolean;
  showAwaitingMyApprovalFilter: boolean;
  awaitingMyApprovalCount: number;
  copyFilteredRequests: () => void;
}

/**
 * "Filtros e Pesquisa", "Aguardando minha aprovação", os cards de status (só para quem aprova)
 * e os filtros de cards ativos.
 */
const FiltrosDasSolicitacoes: React.FC<Props> = ({
  filtros, onMudarFiltro, filtroDeStatus, onFiltroDeStatus, baseDosCards, total, aprovaSolicitacoes,
  showAwaitingMyApprovalFilter, awaitingMyApprovalCount, copyFilteredRequests,
}) => {
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [departmentDropdownOpen, setDepartmentDropdownOpen] = useState(false);
  const [statusDropdownRect, setStatusDropdownRect] = useState<DOMRect | null>(null);
  const [departmentDropdownRect, setDepartmentDropdownRect] = useState<DOMRect | null>(null);
  const statusBtnRef = React.useRef<HTMLButtonElement>(null);
  const departmentBtnRef = React.useRef<HTMLButtonElement>(null);

  const statusFilter = filtroDeStatus.menu;
  const selectedStatusFilters = filtroDeStatus.cards;
  const countByStatus = (status: string) => contarPorStatus(baseDosCards, status);
  const toggleStatusCardFilter = (status: string) => onFiltroDeStatus(alternarCardDeStatus(filtroDeStatus, status));
  const selectStatusDropdownFilter = (status: string) => {
    onFiltroDeStatus(escolherStatusNoMenu(status));
    setStatusDropdownOpen(false);
  };
  const clearStatusCardFilters = () => onFiltroDeStatus({ ...filtroDeStatus, cards: new Set() });

  return (
    <>
      {/* Status Dropdown Portal */}
      {statusDropdownOpen && statusDropdownRect && ReactDOM.createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setStatusDropdownOpen(false)} />
          <div
            className="fixed z-[9999] bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl rounded-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl overflow-hidden"
            style={{
              top: statusDropdownRect.bottom + 6,
              left: statusDropdownRect.left,
              width: statusDropdownRect.width,
            }}
          >
            {[
              { value: 'all', label: 'Todos', dot: 'bg-slate-400' },
              { value: 'pending', label: 'Pendente', dot: 'bg-yellow-400' },
              { value: 'approved', label: 'Aprovado', dot: 'bg-emerald-400' },
              { value: 'rejected', label: 'Rejeitado', dot: 'bg-red-400' },
              { value: 'completed', label: 'Concluído', dot: 'bg-blue-400' },
            ].map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => selectStatusDropdownFilter(opt.value)}
                className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                  statusFilter === opt.value
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                }`}
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${opt.dot}`} />
                {opt.label}
                {statusFilter === opt.value && <Check className="w-3.5 h-3.5 ml-auto" />}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}

      {/* Department Dropdown Portal */}
      {departmentDropdownOpen && departmentDropdownRect && ReactDOM.createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setDepartmentDropdownOpen(false)} />
          <div
            className="fixed z-[9999] bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl rounded-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl overflow-hidden max-h-56 overflow-y-auto"
            style={{
              top: departmentDropdownRect.bottom + 6,
              left: departmentDropdownRect.left,
              width: departmentDropdownRect.width,
            }}
          >
            <button
              type="button"
              onClick={() => { onMudarFiltro('departamento', 'all'); setDepartmentDropdownOpen(false); }}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                filtros.departamento === 'all'
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-slate-400 flex-shrink-0" />
              Todos
              {filtros.departamento === 'all' && <Check className="w-3.5 h-3.5 ml-auto" />}
            </button>
            {DEPARTMENTS.map(dept => (
              <button
                key={dept}
                type="button"
                onClick={() => { onMudarFiltro('departamento', dept); setDepartmentDropdownOpen(false); }}
                className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                  filtros.departamento === dept
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-indigo-400 flex-shrink-0" />
                {dept}
                {filtros.departamento === dept && <Check className="w-3.5 h-3.5 ml-auto" />}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}

      {/* Filters */}
      <div className="bg-white/60 dark:bg-slate-900/60 backdrop-blur-xl rounded-2xl shadow-sm border border-slate-200/50 dark:border-slate-700/50 p-4 sm:p-6 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
        <div className="flex items-center mb-4">
          <div className="w-8 h-8 bg-gradient-to-br from-slate-500 to-slate-600 rounded-lg flex items-center justify-center mr-3 shadow-sm">
            <FilterIcon className="w-4 h-4 text-white" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">Filtros e Pesquisa</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block">Refine sua busca por solicitações</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">

          {/* Pesquisa */}
          <div className="col-span-1 md:col-span-2 lg:col-span-3">
            <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5">Pesquisa</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="ID, solicitante, produto, motivo…"
                value={filtros.pesquisa}
                onChange={(e) => onMudarFiltro('pesquisa', e.target.value)}
                className="w-full pl-9 pr-9 py-2.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all text-sm text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 hover:bg-white dark:hover:bg-slate-800"
              />
              {filtros.pesquisa && (
                <button
                  onClick={() => onMudarFiltro('pesquisa', '')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Status */}
          <div className="col-span-1 lg:col-span-2">
            <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5">Status</label>
            <div className="relative">
              <button
                ref={statusBtnRef}
                type="button"
                onClick={() => {
                  const rect = statusBtnRef.current?.getBoundingClientRect() ?? null;
                  setStatusDropdownRect(rect);
                  setStatusDropdownOpen(o => !o);
                  setDepartmentDropdownOpen(false);
                }}
                className={`w-full flex items-center justify-between pl-4 pr-3 py-2.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border rounded-xl transition-all text-sm cursor-pointer hover:bg-white dark:hover:bg-slate-800 ${
                  statusDropdownOpen
                    ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white dark:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <span className="flex items-center gap-2">
                  {statusFilter === 'all' && <span className="w-2 h-2 rounded-full bg-slate-400" />}
                  {statusFilter === 'pending' && <span className="w-2 h-2 rounded-full bg-yellow-400" />}
                  {statusFilter === 'approved' && <span className="w-2 h-2 rounded-full bg-emerald-400" />}
                  {statusFilter === 'rejected' && <span className="w-2 h-2 rounded-full bg-red-400" />}
                  {statusFilter === 'completed' && <span className="w-2 h-2 rounded-full bg-blue-400" />}
                  <span className="text-slate-700 dark:text-slate-200">
                    {statusFilter === 'all' ? 'Todos' : statusFilter === 'pending' ? 'Pendente' : statusFilter === 'approved' ? 'Aprovado' : statusFilter === 'rejected' ? 'Rejeitado' : 'Concluído'}
                  </span>
                </span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${statusDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* Departamento */}
          {aprovaSolicitacoes && (
            <div className="col-span-1 lg:col-span-2">
              <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5">Departamento</label>
              <div className="relative">
                <button
                  ref={departmentBtnRef}
                  type="button"
                  onClick={() => {
                    const rect = departmentBtnRef.current?.getBoundingClientRect() ?? null;
                    setDepartmentDropdownRect(rect);
                    setDepartmentDropdownOpen(o => !o);
                    setStatusDropdownOpen(false);
                  }}
                  className={`w-full flex items-center justify-between pl-4 pr-3 py-2.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border rounded-xl transition-all text-sm cursor-pointer hover:bg-white dark:hover:bg-slate-800 ${
                    departmentDropdownOpen
                      ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white dark:bg-slate-800'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="text-slate-700 dark:text-slate-200 truncate">
                      {filtros.departamento === 'all' ? 'Todos' : filtros.departamento}
                    </span>
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${departmentDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>
          )}

          {/* Data */}
          <div className="col-span-1 md:col-span-2 lg:col-span-3">
            <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5">Período</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Data de início"
                title="Data de início"
                value={filtros.dataDe}
                max={filtros.dataAte || undefined}
                onChange={(e) => onMudarFiltro('dataDe', e.target.value)}
                className="w-full min-w-0 px-3 py-2.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all text-sm text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              />
              <input
                type="date"
                aria-label="Data de fim"
                title="Data de fim"
                value={filtros.dataAte}
                min={filtros.dataDe || undefined}
                onChange={(e) => onMudarFiltro('dataAte', e.target.value)}
                className="w-full min-w-0 px-3 py-2.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all text-sm text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              />
            </div>
          </div>

          {/* Contador */}
          <div className="col-span-1 md:col-span-2 lg:col-span-2 flex flex-col justify-end">
            <label className="block text-sm font-medium mb-1.5 invisible">&#8203;</label>
            <div className="flex justify-center lg:justify-end items-center gap-2">
              <button
                type="button"
                onClick={copyFilteredRequests}
                title="Copiar a lista exibida para colar numa planilha"
                aria-label="Copiar lista de solicitações"
                className="inline-flex items-center justify-center w-9 h-9 bg-white/50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-300 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 hover:text-blue-600 dark:hover:text-blue-400 transition-all flex-shrink-0"
              >
                <Copy className="w-4 h-4" />
              </button>
              <span className="inline-flex items-center px-4 py-2 bg-blue-50/50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full text-sm font-semibold border border-blue-100 dark:border-blue-800 whitespace-nowrap">
                <span className="font-bold mr-1">{total}</span>
                {total === 1 ? 'solicitação' : 'solicitações'}
              </span>
            </div>
          </div>

        </div>
      </div>

      {showAwaitingMyApprovalFilter && (
        <div className="flex flex-wrap items-center gap-2 animate-fade-in">
          <button
            type="button"
            onClick={() => onMudarFiltro('aguardandoMinhaAprovacao', !filtros.aguardandoMinhaAprovacao)}
            aria-pressed={filtros.aguardandoMinhaAprovacao}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium border transition-all ${
              filtros.aguardandoMinhaAprovacao
                ? 'bg-amber-500 text-white border-amber-500 shadow-md shadow-amber-500/25'
                : 'bg-white/60 dark:bg-slate-800/50 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Clock className="w-4 h-4" />
            Aguardando minha aprovação
            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
              filtros.aguardandoMinhaAprovacao ? 'bg-white/25' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
            }`}>
              {awaitingMyApprovalCount}
            </span>
          </button>
        </div>
      )}

      {/* Stats Cards - Só para quem aprova (informação de gestão) */}
      {aprovaSolicitacoes && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          {/* Pendentes */}
          <button
            onClick={() => toggleStatusCardFilter('pending')}
            className={`bg-white/60 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl p-5 border shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden text-left group ${
              selectedStatusFilters.has('pending')
                ? 'border-yellow-400/60 ring-2 ring-yellow-400/20'
                : 'border-slate-200/50 dark:border-slate-700/50 hover:border-yellow-300/50 dark:hover:border-yellow-700/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-yellow-100 dark:bg-yellow-900/40 rounded-full flex items-center justify-center flex-shrink-0">
                <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400 group-hover:scale-110 transition-transform duration-300" />
              </div>
              <div>
                <p className={`text-2xl font-bold ${
                  selectedStatusFilters.has('pending') ? 'text-yellow-600 dark:text-yellow-400' : 'text-slate-800 dark:text-slate-100'
                }`}>
                  {countByStatus('pending')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Pendentes</p>
              </div>
            </div>
          </button>

          {/* Aprovadas */}
          <button
            onClick={() => toggleStatusCardFilter('approved')}
            className={`bg-white/60 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl p-5 border shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden text-left group ${
              selectedStatusFilters.has('approved')
                ? 'border-emerald-400/60 ring-2 ring-emerald-400/20'
                : 'border-slate-200/50 dark:border-slate-700/50 hover:border-emerald-300/50 dark:hover:border-emerald-700/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-emerald-100 dark:bg-emerald-900/40 rounded-full flex items-center justify-center flex-shrink-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform duration-300" />
              </div>
              <div>
                <p className={`text-2xl font-bold ${
                  selectedStatusFilters.has('approved') ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'
                }`}>
                  {countByStatus('approved')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Aprovadas</p>
              </div>
            </div>
          </button>

          {/* Rejeitadas */}
          <button
            onClick={() => toggleStatusCardFilter('rejected')}
            className={`bg-white/60 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl p-5 border shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden text-left group ${
              selectedStatusFilters.has('rejected')
                ? 'border-red-400/60 ring-2 ring-red-400/20'
                : 'border-slate-200/50 dark:border-slate-700/50 hover:border-red-300/50 dark:hover:border-red-700/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-red-100 dark:bg-red-900/40 rounded-full flex items-center justify-center flex-shrink-0">
                <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 group-hover:scale-110 transition-transform duration-300" />
              </div>
              <div>
                <p className={`text-2xl font-bold ${
                  selectedStatusFilters.has('rejected') ? 'text-red-600 dark:text-red-400' : 'text-slate-800 dark:text-slate-100'
                }`}>
                  {countByStatus('rejected')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Rejeitadas</p>
              </div>
            </div>
          </button>

          {/* Concluídas */}
          <button
            onClick={() => toggleStatusCardFilter('completed')}
            className={`bg-white/60 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl p-5 border shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 relative overflow-hidden text-left group ${
              selectedStatusFilters.has('completed')
                ? 'border-blue-400/60 ring-2 ring-blue-400/20'
                : 'border-slate-200/50 dark:border-slate-700/50 hover:border-blue-300/50 dark:hover:border-blue-700/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-blue-100 dark:bg-blue-900/40 rounded-full flex items-center justify-center flex-shrink-0">
                <Play className="w-5 h-5 text-blue-600 dark:text-blue-400 group-hover:scale-110 transition-transform duration-300" />
              </div>
              <div>
                <p className={`text-2xl font-bold ${
                  selectedStatusFilters.has('completed') ? 'text-blue-600 dark:text-blue-400' : 'text-slate-800 dark:text-slate-100'
                }`}>
                  {countByStatus('completed')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Concluídas</p>
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Indicador de filtros ativos por cards */}
      {selectedStatusFilters.size > 0 && aprovaSolicitacoes && (
        <div className="flex items-center gap-2 animate-fade-in">
          <span className="text-sm text-gray-500 dark:text-gray-400">Filtros ativos:</span>
          {Array.from(selectedStatusFilters).map(status => (
            <span 
              key={status}
              className={`px-2.5 py-1 text-xs font-medium rounded-full ${COR_DO_STATUS[status as keyof typeof COR_DO_STATUS]}`}
            >
              {ROTULO_DO_STATUS[status as keyof typeof ROTULO_DO_STATUS]}
            </span>
          ))}
          <button
            onClick={clearStatusCardFilters}
            className="ml-2 text-xs text-blue-600 hover:text-blue-800 underline"
          >
            Limpar filtros
          </button>
        </div>
      )}
    </>
  );
};

export default FiltrosDasSolicitacoes;
