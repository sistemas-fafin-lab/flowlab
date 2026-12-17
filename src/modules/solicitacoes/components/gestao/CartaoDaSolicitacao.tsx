import React from 'react';
import { AlertTriangle, Building2, Calendar, Check, Clock, Eye, FileText, Loader2, Package, Paperclip, PenTool, Trash2, User, X } from 'lucide-react';
import type { Request } from '../../../../types';
import { ChatButton } from '../../../../components/RequestChat';
import { formatDate } from '../../../quotations/utils/formatDate';
import { textoFormatadoHtml } from '../../../../utils/textoFormatado';
import type { RequestActions } from '../../domain/acoes';
import { ROTULO_DA_PRIORIDADE, ROTULO_DO_STATUS } from '../../domain/rotulos';
import { COR_DA_PRIORIDADE, COR_DO_STATUS, COR_DO_TIPO } from './compartilhado';

/** O que se faz a partir do cartão; a tela confirma, grava e avisa. */
export interface AcoesDoCartao {
  aoAbrirChat: (requestId: string) => void;
  aoAdicionarAnexo: (requestId: string) => void;
  aoRemoverAnexo: (requestId: string, attachmentUrl: string, attachmentName: string) => void;
  aoAbrirImagem: (url: string, nome: string) => void;
  aoAprovar: (request: Request) => void;
  aoRejeitar: (request: Request) => void;
  aoIniciarCotacao: (request: Request) => void;
  aoFinalizar: (request: Request) => void;
  aoVerAssinatura: (request: Request) => void;
}

interface Props extends AcoesDoCartao {
  request: Request;
  /** Posição na lista, para escalonar a animação de entrada. */
  index: number;
  actions: RequestActions;
  /** YYYY-MM-DD, só quando já há cotação aprovada. */
  previsaoDeEntrega: string | undefined;
  naoLidas: number;
  enviandoAnexo: boolean;
  removendoAnexoUrl: string | null;
  iniciandoCotacao: boolean;
  carregandoAssinatura: boolean;
}

// textoFormatadoHtml escapa o texto antes de aplicar a formatação (S-09).
const renderFormattedText = (text: string) => (
  <div dangerouslySetInnerHTML={{ __html: textoFormatadoHtml(text) }} />
);

/** Uma solicitação na lista: etiquetas, produtos, pessoas, justificativa, chat, anexos e ações. */
const CartaoDaSolicitacao: React.FC<Props> = ({
  request, index, actions, previsaoDeEntrega, naoLidas, enviandoAnexo, removendoAnexoUrl, iniciandoCotacao,
  carregandoAssinatura, aoAbrirChat, aoAdicionarAnexo, aoRemoverAnexo, aoAbrirImagem, aoAprovar, aoRejeitar,
  aoIniciarCotacao, aoFinalizar, aoVerAssinatura,
}) => (
          <div 
            className="bg-white/70 dark:bg-slate-900/40 backdrop-blur-xl rounded-2xl shadow-lg border border-slate-200/50 dark:border-slate-700/50 p-5 sm:p-6 hover:border-blue-300/50 dark:hover:border-blue-600/50 hover:shadow-xl transition-all duration-300 animate-fade-in-up group hover:-translate-y-0.5 overflow-hidden"
            style={{ animationDelay: `${Math.min(index * 0.05, 0.25)}s` }}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
              {/* Lado esquerdo - ID e Data */}
              <div className="flex items-center">
                <div className={`w-10 h-10 sm:w-12 sm:h-12 ${request.type === 'SC' ? 'bg-gradient-to-br from-purple-500 to-violet-500 shadow-purple-500/25' : 'bg-gradient-to-br from-blue-500 to-indigo-500 shadow-blue-500/25'} rounded-xl flex items-center justify-center mr-3 shadow-md group-hover:scale-105 transition-transform duration-300 flex-shrink-0`}>
                  <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-semibold text-gray-800 dark:text-gray-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">{request.id}</h3>
                  <div className="flex items-center text-xs sm:text-sm text-gray-500 dark:text-gray-400">
                    <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 mr-1 flex-shrink-0" />
                    <span className="truncate">{formatDate(request.requestDate)}</span>
                  </div>
                </div>
              </div>
              
              {/* Lado direito - Tags com títulos */}
              <div className="flex flex-wrap sm:flex-nowrap items-start gap-2 sm:gap-3 sm:ml-4">
                {/* Tipo */}
                <div className="flex flex-col items-center">
                  <span className="text-[9px] sm:text-[10px] text-gray-400 dark:text-gray-500 font-medium uppercase tracking-wider mb-1">Tipo</span>
                  <span className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold rounded-full whitespace-nowrap ${COR_DO_TIPO[request.type]}`}>
                    {request.type}
                  </span>
                </div>
                {/* Prioridade */}
                <div className="flex flex-col items-center">
                  <span className="text-[9px] sm:text-[10px] text-gray-400 dark:text-gray-500 font-medium uppercase tracking-wider mb-1">Prioridade</span>
                  <span className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold rounded-full whitespace-nowrap ${COR_DA_PRIORIDADE[request.priority]}`}>
                    {ROTULO_DA_PRIORIDADE[request.priority]}
                  </span>
                </div>
                {/* Status */}
                <div className="flex flex-col items-center">
                  <span className="text-[9px] sm:text-[10px] text-gray-400 dark:text-gray-500 font-medium uppercase tracking-wider mb-1">Status</span>
                  <span className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold rounded-full whitespace-nowrap ${COR_DO_STATUS[request.status]}`}>
                    {ROTULO_DO_STATUS[request.status]}
                  </span>
                </div>
              </div>
            </div>

            {/* Produtos da Solicitação */}
            <div className="mb-4">
              <div className="flex items-center flex-wrap gap-2 mb-3">
                <div className="w-6 h-6 bg-gradient-to-br from-blue-500 to-indigo-500 rounded-lg flex items-center justify-center shadow-sm shadow-blue-500/25 flex-shrink-0">
                  <Package className="w-3 h-3 text-white" />
                </div>
                <h4 className="text-sm font-medium text-slate-700 dark:text-slate-200">Produtos</h4>
                <span className="px-2 py-0.5 bg-blue-500/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 text-xs font-semibold rounded-full border border-blue-500/20">
                  {request.items.length} item(ns)
                </span>
              </div>
              <div className="space-y-1.5">
                {request.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-100 dark:border-slate-700/60 bg-slate-50/60 dark:bg-slate-800/40 hover:bg-white dark:hover:bg-slate-700/60 hover:border-blue-200 dark:hover:border-blue-700/60 hover:shadow-sm transition-all duration-150 group/item"
                  >
                    <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-500 dark:text-blue-400 text-[10px] font-bold flex items-center justify-center flex-shrink-0 group-hover/item:bg-blue-500 group-hover/item:text-white transition-colors duration-150">
                      {idx + 1}
                    </span>
                    <span className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 font-medium flex-1 min-w-0 truncate">{item.productName}</span>
                    <span className="ml-auto px-2.5 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-[10px] sm:text-xs font-semibold rounded-full border border-blue-200/60 dark:border-blue-700/50 whitespace-nowrap flex-shrink-0">
                      {item.quantity} un.
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-3 sm:p-4 bg-slate-50/50 dark:bg-slate-800/30 rounded-xl border border-slate-100 dark:border-slate-700/50 mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 bg-gradient-to-br from-blue-500 to-indigo-500 rounded-lg flex items-center justify-center shadow-sm shadow-blue-500/20 flex-shrink-0">
                  <User className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Solicitante</p>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{request.requestedBy}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 bg-gradient-to-br from-purple-500 to-violet-500 rounded-lg flex items-center justify-center shadow-sm shadow-purple-500/20 flex-shrink-0">
                  <Building2 className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Departamento</p>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{request.department || 'N/A'}</p>
                </div>
              </div>

              {request.supplierName && (
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 bg-gradient-to-br from-emerald-500 to-teal-500 rounded-lg flex items-center justify-center shadow-sm shadow-emerald-500/20 flex-shrink-0">
                    <Building2 className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Fornecedor</p>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{request.supplierName}</p>
                  </div>
                </div>
              )}

              {request.type === 'SC' && request.status === 'pending' && (
                request.approverId ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 bg-gradient-to-br from-amber-500 to-yellow-500 rounded-lg flex items-center justify-center shadow-sm shadow-amber-500/20 flex-shrink-0">
                      <Clock className="w-3.5 h-3.5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Aprovador</p>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{request.approverName ?? '—'}</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 min-w-0" title="O departamento de quem pediu não tem aprovador de SC utilizável no RH. Quem aprova solicitações decide no lugar.">
                    <div className="w-7 h-7 bg-gradient-to-br from-orange-500 to-red-500 rounded-lg flex items-center justify-center shadow-sm shadow-orange-500/20 flex-shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Aprovador</p>
                      <p className="text-xs font-semibold text-orange-600 dark:text-orange-400 truncate">Sem aprovador no RH</p>
                    </div>
                  </div>
                )
              )}

              {request.approvedBy && (
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 bg-gradient-to-br from-emerald-500 to-green-500 rounded-lg flex items-center justify-center shadow-sm shadow-emerald-500/20 flex-shrink-0">
                    <Check className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Aprovado por</p>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{request.approvedBy}</p>
                    {request.decidedWithoutApprover && (
                      <p className="text-[10px] text-orange-600 dark:text-orange-400 truncate">no lugar do aprovador (sem aprovador no RH)</p>
                    )}
                  </div>
                </div>
              )}

              {previsaoDeEntrega && (
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 bg-gradient-to-br from-amber-500 to-orange-500 rounded-lg flex items-center justify-center shadow-sm shadow-amber-500/20 flex-shrink-0">
                    <Calendar className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Previsão de entrega</p>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{formatDate(previsaoDeEntrega)}</p>
                  </div>
                </div>
              )}
            </div>

            {request.status === 'rejected' && request.rejectionComment && (
              <div className="mb-4 p-3 sm:p-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50/60 dark:bg-red-900/20">
                <p className="text-[10px] text-red-500 dark:text-red-400 font-medium uppercase tracking-wide mb-1">Motivo da rejeição</p>
                <p className="text-xs text-red-800 dark:text-red-200 break-words whitespace-pre-wrap">{request.rejectionComment}</p>
              </div>
            )}

            <div className="mb-4 space-y-3">
              <div className="flex items-center">
                <div className="w-6 h-6 bg-gradient-to-br from-violet-500 to-purple-500 rounded-lg flex items-center justify-center mr-2 shadow-sm shadow-violet-500/25 flex-shrink-0">
                  <FileText className="w-3 h-3 text-white" />
                </div>
                <p className="text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200">Justificativa</p>
              </div>
              <div className="text-slate-600 dark:text-slate-300 bg-white/50 dark:bg-slate-900/50 p-3 sm:p-4 rounded-xl border border-slate-100/80 dark:border-slate-700/40 text-xs leading-relaxed break-words italic">{renderFormattedText(request.reason)}</div>
              <ChatButton
                unreadCount={naoLidas}
                onClick={() => aoAbrirChat(request.id)}
              />
            </div>

            {/* Attachments (múltiplos) */}
            <div className="mb-4 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center">
                  <div className="w-6 h-6 bg-gradient-to-br from-purple-500 to-pink-500 rounded-lg flex items-center justify-center mr-2 shadow-sm shadow-purple-500/25 flex-shrink-0">
                    <Paperclip className="w-3 h-3 text-white" />
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200">Anexos ({request.attachments?.length || 0})</p>
                </div>
                <button
                  type="button"
                  onClick={() => aoAdicionarAnexo(request.id)}
                  disabled={enviandoAnexo}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] sm:text-xs font-medium text-purple-700 dark:text-purple-300 bg-gradient-to-r from-purple-50 to-pink-50 dark:from-purple-900/30 dark:to-pink-900/30 border border-purple-200 dark:border-purple-800 rounded-lg hover:from-purple-100 hover:to-pink-100 dark:hover:from-purple-900/50 dark:hover:to-pink-900/50 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {enviandoAnexo ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Paperclip className="w-3 h-3" />
                  )}
                  Adicionar anexo
                </button>
              </div>
              {request.attachments && request.attachments.length > 0 && (
                <div className="space-y-2">
                  {request.attachments.map((att, idx) => (
                    <div key={idx} className="flex items-center gap-3 bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-900/30 dark:to-indigo-900/30 p-3 rounded-xl border border-purple-100 dark:border-purple-800">
                      {att.name.match(/\.(png|jpg|jpeg)$/i) ? (
                        <>
                          <div
                            className="relative group/preview cursor-pointer flex-shrink-0"
                            onClick={() => aoAbrirImagem(att.url, att.name)}
                          >
                            <img
                              src={att.url}
                              alt={att.name}
                              className="w-14 h-14 sm:w-16 sm:h-16 object-cover rounded-lg border border-purple-200 hover:opacity-90 transition-opacity"
                            />
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover/preview:opacity-100 transition-opacity rounded-lg flex items-center justify-center">
                              <Eye className="w-5 h-5 text-white" />
                            </div>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs sm:text-sm font-medium text-purple-800 truncate">{att.name}</p>
                            <button
                              onClick={() => aoAbrirImagem(att.url, att.name)}
                              className="text-[10px] sm:text-xs text-purple-600 hover:text-purple-800 hover:underline inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              Clique para visualizar
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-purple-100 rounded-lg flex items-center justify-center flex-shrink-0">
                            <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-purple-600" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs sm:text-sm font-medium text-purple-800 truncate">{att.name}</p>
                            <a
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] sm:text-xs text-purple-600 hover:text-purple-800 hover:underline inline-flex items-center gap-1"
                            >
                              <Paperclip className="w-3 h-3" />
                              Abrir documento
                            </a>
                          </div>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => aoRemoverAnexo(request.id, att.url, att.name)}
                        disabled={removendoAnexoUrl === att.url}
                        className="p-2 text-red-500 hover:text-red-700 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg transition-all flex-shrink-0 disabled:opacity-60 disabled:cursor-not-allowed"
                        title="Remover anexo"
                      >
                        {removendoAnexoUrl === att.url ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            {(actions.canDecide || actions.canStartQuotation || actions.canFinalize) && (
              <div className="flex flex-wrap gap-2 pt-4 border-t border-gray-100 dark:border-gray-700">
                {actions.canDecide && (
                  <>
                    <button
                      onClick={() => aoAprovar(request)}
                      className="flex-1 sm:flex-none px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-xl hover:from-green-600 hover:to-emerald-600 transition-all duration-200 flex items-center justify-center font-medium shadow-md shadow-green-500/25 hover:shadow-lg hover:shadow-green-500/30 text-xs sm:text-sm"
                    >
                      <Check className="w-4 h-4 sm:mr-2" />
                      <span className="hidden sm:inline">Aprovar</span>
                    </button>
                    <button
                      onClick={() => aoRejeitar(request)}
                      className="flex-1 sm:flex-none px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-red-500 to-rose-500 text-white rounded-xl hover:from-red-600 hover:to-rose-600 transition-all duration-200 flex items-center justify-center font-medium shadow-md shadow-red-500/25 hover:shadow-lg hover:shadow-red-500/30 text-xs sm:text-sm"
                    >
                      <X className="w-4 h-4 sm:mr-2" />
                      <span className="hidden sm:inline">Rejeitar</span>
                    </button>
                  </>
                )}

                {actions.canStartQuotation && (
                  <button
                    onClick={() => aoIniciarCotacao(request)}
                    disabled={iniciandoCotacao}
                    className="disabled:opacity-60 disabled:cursor-not-allowed flex-1 sm:flex-none px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 text-white rounded-xl hover:from-emerald-600 hover:to-teal-600 transition-all duration-200 flex items-center justify-center font-medium shadow-md shadow-emerald-500/25 hover:shadow-lg hover:shadow-emerald-500/30 text-xs sm:text-sm"
                  >
                    <FileText className="w-4 h-4 sm:mr-2" />
                    <span className="hidden sm:inline">Iniciar Cotação</span>
                  </button>
                )}

                {actions.canFinalize && (
                  <button
                    onClick={() => aoFinalizar(request)}
                    className="flex-1 sm:flex-none px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 transition-all duration-200 flex items-center justify-center font-medium shadow-md shadow-blue-500/25 hover:shadow-lg hover:shadow-blue-500/30 text-xs sm:text-sm"
                  >
                    <Check className="w-4 h-4 sm:mr-2" />
                    <span className="hidden sm:inline">Finalizar</span>
                  </button>
                )}
              </div>
            )}

            {/* Botão de visualização de assinatura para solicitações finalizadas */}
            {request.status === 'completed' && request.hasReceiverSignature && (
                <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                  <button
                    onClick={() => aoVerAssinatura(request)}
                    disabled={carregandoAssinatura}
                    className="flex items-center justify-center w-full sm:w-auto px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/30 dark:to-indigo-900/30 text-blue-700 dark:text-blue-300 hover:from-blue-100 hover:to-indigo-100 dark:hover:from-blue-900/50 dark:hover:to-indigo-900/50 rounded-xl transition-all duration-200 text-xs sm:text-sm font-medium border border-blue-200 dark:border-blue-700 hover:border-blue-300 dark:hover:border-blue-600"
                  >
                    <PenTool className="w-4 h-4 mr-2" />
                    <span className="hidden sm:inline">Ver assinatura do recebedor</span>
                    <span className="sm:hidden">Ver assinatura</span>
                  </button>
                </div>
            )}
          </div>
);

export default CartaoDaSolicitacao;
