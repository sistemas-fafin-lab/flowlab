import React, { useRef, useState } from 'react';
import {
  CalendarClock,
  Clock,
  MapPin,
  Phone,
  X,
  Inbox,
  ClipboardCheck,
  XCircle,
  Plus,
  Check,
  Loader2,
  UserCheck,
  Droplets,
  Paperclip,
  FileText,
  Trash2,
  AlertTriangle,
  Pencil,
  Image as ImageIcon,
  type LucideIcon,
} from 'lucide-react';
import { useColeta } from '../../hooks/useColetas';
import { useDocumentosAgendamento } from '../../hooks/useDocumentosAgendamento';
import type { AcAgendamento, TipoDocumento } from '../../types';
import { resumoColeta } from '../../domain/coleta';
import { fmtTelefone } from '../../domain/paciente';
import {
  fmtHora,
  fmtData,
  iniciais,
  statusCfg,
  TIPO_DOC_OPCOES,
  DOC_MIMES_ACEITOS,
  DOC_MAX_BYTES,
  type DocItem,
} from './compartilhado';
import StatusChip from './StatusChip';

// Descrição do status exibida no drawer de detalhe.
const STATUS_DESC: Record<string, string> = {
  recebido: 'Aguardando conferência de recepção.',
  em_coleta: 'Liberado — aguardando registro da coleta.',
  coletado: 'Coleta registrada.',
  bloqueado: 'Conferência com problema — fora da fila de coleta.',
  cancelado: 'Agendamento cancelado.',
};

// Ação contextual por status. Só `recebido`/`em_coleta` levam a um modal no Painel
// de Coletas; os demais são terminais (o drawer mostra apenas o detalhe).
const ACAO_STATUS: Record<string, { label: string; icon: LucideIcon; classes: string }> = {
  recebido: {
    label: 'Fazer conferência',
    icon: ClipboardCheck,
    classes: 'from-blue-500 to-indigo-600 shadow-blue-500/25',
  },
  em_coleta: {
    label: 'Registrar coleta',
    icon: Droplets,
    classes: 'from-amber-500 to-orange-500 shadow-amber-500/25',
  },
};

// ─── Drawer de detalhe do agendamento ───────────────────────────────────────────
// Gradiente sutil do hero, tingido pela cor do status (comunica o estado de relance).
const STATUS_HERO: Record<string, string> = {
  recebido: 'from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20',
  em_coleta: 'from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20',
  coletado: 'from-emerald-50 to-green-50 dark:from-emerald-900/20 dark:to-green-900/20',
  bloqueado: 'from-rose-50 to-red-50 dark:from-rose-900/20 dark:to-red-900/20',
  cancelado: 'from-gray-100 to-gray-50 dark:from-gray-800/40 dark:to-gray-900/30',
};

// Linha de dado do detalhe (ícone em tile · rótulo · valor à direita).
const DetalheLinha: React.FC<{ icon: LucideIcon; label: string; valor: string }> = ({
  icon: Icon,
  label,
  valor,
}) => (
  <div className="flex items-center gap-3 px-4 py-2.5">
    <div className="w-8 h-8 rounded-lg bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 flex items-center justify-center text-gray-400 shrink-0">
      <Icon className="w-4 h-4" />
    </div>
    <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
      {label}
    </span>
    <span className="ml-auto text-sm font-semibold text-gray-800 dark:text-gray-100 text-right tabular-nums truncate">
      {valor}
    </span>
  </div>
);

// Abre ao clicar numa linha da lista. Mostra os dados do agendamento e, quando o
// status permite (recebido → conferência, em_coleta → coleta) e o operador tem
// permissão, oferece o botão que leva ao modal correspondente no Painel de Coletas.
// `onCancelar` (opcional) habilita o cancelamento lógico — a página só passa a
// prop quando o operador tem canDeleteAgendamentos e o status permite cancelar.
const DetalheAgendamentoModal: React.FC<{
  ag: AcAgendamento;
  canManage: boolean;
  onClose: () => void;
  onIrParaAcao: () => void;
  onCancelar?: () => void;
  onEditar?: () => void;
  onUpload?: (agendamentoFlowlabId: string, file: File, tipo: TipoDocumento) => Promise<string | null>;
}> = ({ ag, canManage, onClose, onIrParaAcao, onCancelar, onEditar, onUpload }) => {
  const cfg = statusCfg(ag.status);
  const acao = ACAO_STATUS[ag.status];
  const AcaoIcon = acao?.icon;
  const heroTint = STATUS_HERO[ag.status] ?? STATUS_HERO.cancelado;

  // ── Documentos do LAB-HUB (enviados pelo paciente) ─────────────────────────
  const {
    documentos: docsExistentes,
    loading: docsLoading,
    error: docsError,
    expirado: docsExpirado,
    refetch: refetchDocs,
  } = useDocumentosAgendamento(ag.id);

  // ── Coleta registrada (só faz sentido quando o agendamento já foi coletado) ─
  const { coleta, loading: coletaLoading, error: coletaErro } = useColeta(ag.id);
  const resumo = resumoColeta(coleta);

  // ── Upload de novos documentos (enviados pelo operador) ────────────────────
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [docErro, setDocErro] = useState<string | null>(null);
  const [enviandoDocs, setEnviandoDocs] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const adicionarArquivos = (files: FileList | null) => {
    if (!files) return;
    setDocErro(null);
    const novos: DocItem[] = [];
    const rejeitados: string[] = [];
    for (const file of Array.from(files)) {
      if (!DOC_MIMES_ACEITOS.includes(file.type)) rejeitados.push(`${file.name} (formato)`);
      else if (file.size > DOC_MAX_BYTES) rejeitados.push(`${file.name} (>10 MB)`);
      else novos.push({ id: crypto.randomUUID(), file, tipo: 'outro', status: 'pendente' });
    }
    if (novos.length) setDocs((prev) => [...prev, ...novos]);
    if (rejeitados.length) setDocErro(`Ignorado(s): ${rejeitados.join(', ')}.`);
  };

  const removerDoc = (id: string) => setDocs((prev) => prev.filter((d) => d.id !== id));
  const mudarTipoDoc = (id: string, tipo: TipoDocumento) =>
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, tipo } : d)));

  const handleEnviarDocumentos = async () => {
    if (!onUpload || docs.length === 0) return;
    setEnviandoDocs(true);
    setDocErro(null);
    let algumaFalha = false;
    for (const d of docs) {
      if (d.status === 'ok') continue;
      setDocs((prev) =>
        prev.map((x) => (x.id === d.id ? { ...x, status: 'enviando', erro: undefined } : x)),
      );
      const err = await onUpload(ag.id, d.file, d.tipo);
      setDocs((prev) =>
        prev.map((x) =>
          x.id === d.id ? { ...x, status: err ? 'erro' : 'ok', erro: err ?? undefined } : x,
        ),
      );
      if (err) algumaFalha = true;
    }
    setEnviandoDocs(false);
    if (algumaFalha) {
      setDocErro('Alguns documentos não foram enviados. Ajuste e tente novamente.');
    } else {
      // Limpa a lista após envio bem-sucedido e recarrega os documentos existentes
      setDocs([]);
      void refetchDocs();
    }
  };

  const docsPendentes = docs.some((d) => d.status !== 'ok');
  const podeEnviarDocs = onUpload && (docsPendentes || docs.length > 0);

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hero tingido pelo status: avatar + nome + chip */}
        <div
          className={`relative bg-gradient-to-br ${heroTint} px-6 pt-6 pb-5 border-b border-gray-100 dark:border-gray-700 shrink-0`}
        >
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-white/60 dark:hover:bg-gray-700/60 transition-all duration-200 hover:rotate-90"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-4 pr-8">
            <div
              className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${cfg.avatar} text-white font-bold text-lg flex items-center justify-center shrink-0 shadow-md`}
            >
              {iniciais(ag.paciente_nome)}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 truncate">
                {ag.paciente_nome}
              </h3>
              <div className="mt-1.5">
                <StatusChip status={ag.status} />
              </div>
            </div>
          </div>
        </div>

        {/* Corpo scrollável */}
        <div className="px-6 py-5 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-100 dark:border-gray-700/60">
            <span className={`w-2 h-2 rounded-full ${cfg.dot} animate-pulse-soft shrink-0`} />
            <span className="text-sm text-gray-600 dark:text-gray-300">
              {STATUS_DESC[ag.status] ?? cfg.label}
            </span>
          </div>

          <div className="rounded-xl border border-gray-100 dark:border-gray-700/60 divide-y divide-gray-100 dark:divide-gray-700/60 overflow-hidden bg-gray-50/50 dark:bg-gray-900/20">
            <DetalheLinha icon={MapPin} label="Posto" valor={ag.local_posto || '—'} />
            <DetalheLinha
              icon={CalendarClock}
              label="Agendado"
              valor={`${fmtHora(ag.data_hora)} · ${fmtData(ag.data_hora)}`}
            />
            {ag.paciente_telefone && (
              <DetalheLinha icon={Phone} label="Telefone" valor={fmtTelefone(ag.paciente_telefone)} />
            )}
            <DetalheLinha
              icon={Inbox}
              label="Recebido em"
              valor={`${fmtHora(ag.recebido_em)} · ${fmtData(ag.recebido_em)}`}
            />
            {ag.status === 'coletado' && coletaLoading && (
              <div className="flex items-center gap-2 px-4 py-2.5 text-xs text-gray-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Carregando dados da coleta…
              </div>
            )}
            {ag.status === 'coletado' && resumo && (
              <>
                <DetalheLinha icon={UserCheck} label="Coletado por" valor={resumo.coletadoPor} />
                <DetalheLinha
                  icon={Clock}
                  label="Coletado em"
                  valor={`${fmtHora(resumo.coletadoEm)} · ${fmtData(resumo.coletadoEm)}`}
                />
              </>
            )}
            {ag.status === 'coletado' && coletaErro && (
              <div className="flex items-center gap-2 px-4 py-2.5 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                {coletaErro}
              </div>
            )}
            {ag.status === 'cancelado' && (
              <DetalheLinha icon={XCircle} label="Cancelado por" valor={ag.cancelado_por ?? 'LAB-HUB'} />
            )}
            {ag.status === 'cancelado' && ag.cancelamento_motivo && (
              <DetalheLinha icon={FileText} label="Motivo" valor={ag.cancelamento_motivo} />
            )}
          </div>

          {ag.status === 'coletado' && resumo?.observacoes && (
            <div className="rounded-xl border border-gray-100 dark:border-gray-700/60 bg-gray-50/50 dark:bg-gray-900/20 px-4 py-3">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-1.5">
                <FileText className="w-3.5 h-3.5" />
                Observações da coleta
              </div>
              <p className="text-sm text-gray-700 dark:text-gray-200 whitespace-pre-wrap break-words">
                {resumo.observacoes}
              </p>
            </div>
          )}

          {/* ── Documentos ─────────────────────────────────────────────────────── */}
          {onUpload && (
            <div className="space-y-2.5 pt-3 border-t border-gray-100 dark:border-gray-700/60">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
                  <Paperclip className="w-4 h-4 text-gray-400" />
                  Documentos
                </label>
                <div className="flex items-center gap-1.5">
                  {docsExistentes.length > 0 && (
                    <span className="text-xs text-gray-400">
                      {docsExistentes.length} anexado(s)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                  {podeEnviarDocs && (
                    <button
                      type="button"
                      onClick={() => void handleEnviarDocumentos()}
                      disabled={enviandoDocs || !docsPendentes}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-blue-500 to-indigo-600 shadow-md hover:shadow-lg transition-all disabled:opacity-60"
                    >
                      {enviandoDocs ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Enviando…
                        </>
                      ) : (
                        <>
                          <Paperclip className="w-3.5 h-3.5" />
                          Enviar
                        </>
                      )}
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      adicionarArquivos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              <p className="text-xs text-gray-400">
                Identidade, carteirinha, pedido médico… JPG, PNG, WEBP ou PDF, até 10 MB.
              </p>

              {docErro && <p className="text-xs text-amber-600 dark:text-amber-400">{docErro}</p>}

              {/* Documentos já existentes (do LAB-HUB) */}
              {docsLoading && (
                <div className="flex items-center gap-2 text-xs text-gray-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Carregando documentos…
                </div>
              )}

              {docsError && !docsLoading && (
                <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {docsError}
                  {docsExpirado && (
                    <button
                      onClick={() => void refetchDocs()}
                      className="text-blue-600 hover:underline ml-1"
                    >
                      Atualizar
                    </button>
                  )}
                </div>
              )}

              {docsExistentes.length > 0 && !docsLoading && (
                <div className="space-y-1.5">
                  {docsExistentes.map((doc) => {
                    const isPdf = doc.url?.toLowerCase().endsWith('.pdf');
                    const DocIcon = isPdf ? FileText : ImageIcon;
                    return (
                      <div
                        key={doc.id}
                        className="flex items-center gap-3 p-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50/60 dark:bg-gray-900/30"
                      >
                        <div className="w-8 h-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0">
                          <DocIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                            {doc.tipo === 'identidade' && 'Identidade'}
                            {doc.tipo === 'carteirinha' && 'Carteirinha / Guia'}
                            {doc.tipo === 'pedido_medico' && 'Pedido médico'}
                            {doc.tipo === 'outro' && 'Outro'}
                          </div>
                          <div className="text-xs text-gray-400">
                            Enviado pelo paciente
                          </div>
                        </div>
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors shrink-0"
                        >
                          Abrir
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Documentos novos sendo enviados pelo operador */}
              {docs.length > 0 && (
                <div className="space-y-2">
                  {docs.map((d) => {
                    const DocIcon = d.file.type === 'application/pdf' ? FileText : ImageIcon;
                    return (
                      <div
                        key={d.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50/60 dark:bg-gray-900/30"
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            d.status === 'ok'
                              ? 'bg-emerald-500 text-white'
                              : d.status === 'erro'
                                ? 'bg-rose-500 text-white'
                                : 'bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-400'
                          }`}
                        >
                          {d.status === 'enviando' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : d.status === 'ok' ? (
                            <Check className="w-4 h-4" />
                          ) : d.status === 'erro' ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : (
                            <DocIcon className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                            {d.file.name}
                          </div>
                          <div className="text-xs text-gray-400 tabular-nums truncate">
                            {(d.file.size / 1024).toFixed(0)} KB
                            {d.status === 'erro' && d.erro ? ` · ${d.erro}` : ''}
                          </div>
                        </div>
                        <select
                          value={d.tipo}
                          onChange={(e) => mudarTipoDoc(d.id, e.target.value as TipoDocumento)}
                          disabled={d.status === 'ok' || d.status === 'enviando'}
                          className="px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 shrink-0"
                        >
                          {TIPO_DOC_OPCOES.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {d.status !== 'ok' && d.status !== 'enviando' && (
                          <button
                            type="button"
                            onClick={() => removerDoc(d.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors shrink-0"
                            aria-label={`Remover ${d.file.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-6 py-4 bg-gray-50 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700 rounded-b-2xl flex items-center justify-end gap-2 shrink-0">
          {onCancelar && (
            <button
              onClick={onCancelar}
              title="Cancelar agendamento"
              className="mr-auto inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 shadow-md shadow-red-500/25 hover:shadow-lg transition-all duration-200"
            >
              <XCircle className="w-4 h-4" />
              Cancelar
            </button>
          )}
          {onEditar && (
            <button
              onClick={onEditar}
              title="Editar agendamento"
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 rounded-xl border border-gray-200 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all duration-200 ${onCancelar ? '' : 'mr-auto'}`}
            >
              <Pencil className="w-4 h-4" />
              Editar
            </button>
          )}
          {acao && canManage && AcaoIcon && (
            <button
              onClick={onIrParaAcao}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r ${acao.classes} shadow-md hover:shadow-lg hover-lift transition-all duration-200`}
            >
              <AcaoIcon className="w-4 h-4" />
              {acao.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default DetalheAgendamentoModal;
