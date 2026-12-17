import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  RefreshCw,
  Clock,
  MapPin,
  Plus,
  Search,
  Loader2,
  Trash2,
  X,
  Check,
  CheckCircle2,
  Circle,
  FlaskConical,
  FileCheck2,
  AlertCircle,
  ClipboardCheck,
} from 'lucide-react';
import { useLaudos, type LaudoPatch, type LaudoCreateInput } from '../hooks/useLaudos';
import {
  useAgendamentosParaNovoLaudo,
  useAlternarExameConcluido,
  useExamesDoAgendamento,
  useInvalidarAgendamentosParaNovoLaudo,
} from '../hooks/useLaudoExames';
import { useAuth } from '../../../hooks/useAuth';
import { hasPermission } from '../../../utils/permissions';
import { useDialog } from '../../../hooks/useDialog';
import ConfirmDialog from '../../../components/ConfirmDialog';
import type { AcLaudo, LaudoStatus } from '../types';
import { LAUDO_STATUS_KEY, STATUS_LAUDO } from '../types';
import { rotuloStatus } from '../domain/status';
import {
  filtrarAgendamentosParaLaudo,
  filtrarEOrdenarLaudos,
  postosDosLaudos,
  progressoExames,
  validarContagemManualLaudo,
  validarExamesTotalOpcional,
  type AgendamentoParaLaudo,
  type ExameDoAgendamento,
} from '../domain/laudos';

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtData = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

const statusLabel = (s: LaudoStatus) => rotuloStatus(STATUS_LAUDO, s);

const STATUS_STYLE: Record<string, string> = {
  [LAUDO_STATUS_KEY.AGUARDA_LIBERACAO]:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800',
  [LAUDO_STATUS_KEY.PARCIAL_LIBERADO]:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-300 dark:border-blue-800',
  [LAUDO_STATUS_KEY.COMPLETO_LIBERADO]:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800',
};

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500';

// ─── KPI ────────────────────────────────────────────────────────────────────────
const Kpi: React.FC<{ icon: React.ReactNode; label: string; valor: React.ReactNode; cor: string }> = ({
  icon,
  label,
  valor,
  cor,
}) => (
  <div className="p-4 rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 flex items-center gap-3">
    <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 bg-gradient-to-br ${cor}`}>
      {icon}
    </div>
    <div className="min-w-0">
      <div className="text-xl font-bold text-gray-900 dark:text-gray-100 tabular-nums leading-tight">{valor}</div>
      <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{label}</div>
    </div>
  </div>
);

// ─── Barra de progresso de exames ───────────────────────────────────────────────
const ProgressoExames: React.FC<{ concluidos: number; total: number }> = ({ concluidos, total }) => {
  const pct = progressoExames(concluidos, total);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-500 dark:text-gray-400">
          {concluidos} de {total} exames
        </span>
        <span className={`font-semibold ${pct === 100 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-700 dark:text-gray-300'}`}>
          {pct}%
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            pct === 100 ? 'bg-emerald-500' : 'bg-blue-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

// ─── Modal do laudo: exames + status + nota (clique no card) ────────────────────
// Já foram dois modais (um só de exames, outro só de edição). Com a marcação exame
// a exame, quase tudo que o "Editar" oferecia passou a ser consequência da lista —
// manter duas telas obrigava a fechar uma para mexer na outra.
const LaudoModal: React.FC<{
  laudo: AcLaudo;
  paciente: string;
  podeEditar: boolean;
  onClose: () => void;
  onRefetch: () => void | Promise<void>;
  onSave: (patch: LaudoPatch) => Promise<string | null>;
}> = ({ laudo, paciente, podeEditar, onClose, onRefetch, onSave }) => {
  const {
    data: examesData,
    isLoading: carregandoExames,
    error: erroCarregarExames,
  } = useExamesDoAgendamento(laudo.agendamento_id);
  const alternarExame = useAlternarExameConcluido(laudo.agendamento_id, { onRefetch });

  const [erro, setErro] = useState<string | null>(null);
  const [status, setStatus] = useState<LaudoStatus>(laudo.status);
  const [nota, setNota] = useState(laudo.nota ?? '');
  const [examesConcluidos, setExamesConcluidos] = useState<string>(String(laudo.exames_concluidos));
  const [examesTotal, setExamesTotal] = useState<string>(String(laudo.exames_total));
  const [salvando, setSalvando] = useState(false);

  const exames = carregandoExames ? null : (examesData ?? []);
  const temExames = (exames?.length ?? 0) > 0;
  const marcando = alternarExame.isPending ? (alternarExame.variables?.exameId ?? null) : null;
  const erroExibido = erro ?? (erroCarregarExames instanceof Error ? erroCarregarExames.message : null);

  // Marca/desmarca um exame, na hora — é uma linha independente, e segurar isso
  // até o "Salvar" só criaria um estado intermediário para o operador perder.
  // ac_laudos.exames_concluidos NÃO é escrito aqui: um trigger no banco reconta a
  // coluna a partir das linhas marcadas (migration 20260806130000). Assim o número
  // do card não depende de duas escritas do cliente darem certo — e não há como
  // ficar "4 de 5" com 3 marcados.
  const alternar = async (ex: ExameDoAgendamento) => {
    if (!podeEditar || alternarExame.isPending) return;
    setErro(null);
    try {
      await alternarExame.mutateAsync({ exameId: ex.id, concluido: !ex.concluido });
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao atualizar exame.');
    }
  };

  const handleSave = async () => {
    setErro(null);
    let contagemPatch: { examesConcluidos?: number; examesTotal?: number } = {};
    // Os campos numéricos só existem quando NÃO há exames marcáveis; com exames,
    // quem manda é o trigger e o número nem é reenviado.
    if (!temExames) {
      const validacao = validarContagemManualLaudo(examesConcluidos, examesTotal);
      if ('erro' in validacao) {
        setErro(validacao.erro);
        return;
      }
      contagemPatch = {
        examesConcluidos: validacao.concluidos,
        examesTotal: validacao.total,
      };
    }
    setSalvando(true);
    const msg = await onSave({
      status,
      nota: nota.trim(),
      ...contagemPatch,
    });
    setSalvando(false);
    if (msg) setErro(msg);
    else onClose(); // onSave já recarrega a lista
  };

  // O progresso sai da lista de exames carregada para refletir cada marcação.
  const concluidos = (exames ?? []).filter((e) => e.concluido).length;
  const divergente = temExames && (exames?.length ?? 0) !== laudo.exames_total;
  const alterouCampos = status !== laudo.status || nota.trim() !== (laudo.nota ?? '');

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col">
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-gray-100 truncate">{paciente || 'Paciente —'}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Agendamento · {laudo.agendamento_id.slice(0, 8)}…
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto space-y-4">
          {erroExibido && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm">
              {erroExibido}
            </div>
          )}

          <ProgressoExames
            concluidos={temExames ? concluidos : laudo.exames_concluidos}
            total={temExames ? (exames?.length ?? 0) : laudo.exames_total}
          />

          {exames === null ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-gray-400 px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando exames…
            </p>
          ) : exames.length === 0 ? (
            // Sem exame no check-in não há o que marcar: o laudo volta a ser
            // acompanhado pelos dois números, digitados à mão.
            <div className="space-y-3">
              <div className="py-6 text-center">
                <FlaskConical className="w-8 h-8 text-gray-300 dark:text-gray-600 mx-auto mb-2" />
                <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum exame registrado no check-in.</p>
                <p className="text-xs text-gray-400 mt-1">Acompanhe pela contagem abaixo.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Exames concluídos
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={examesConcluidos}
                    onChange={(e) => setExamesConcluidos(e.target.value)}
                    disabled={!podeEditar}
                    className={`${inputCls} disabled:opacity-60`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Exames total</label>
                  <input
                    type="number"
                    min={0}
                    value={examesTotal}
                    onChange={(e) => setExamesTotal(e.target.value)}
                    disabled={!podeEditar}
                    className={`${inputCls} disabled:opacity-60`}
                  />
                </div>
              </div>
            </div>
          ) : (
            <ul className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700 overflow-hidden">
              {exames.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => void alternar(e)}
                    disabled={!podeEditar || marcando !== null}
                    aria-pressed={e.concluido}
                    title={
                      podeEditar
                        ? e.concluido
                          ? 'Marcar como pendente'
                          : 'Marcar como concluído'
                        : 'Sem permissão para alterar'
                    }
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                      e.concluido ? 'bg-emerald-50/60 dark:bg-emerald-900/10' : ''
                    } ${
                      podeEditar
                        ? 'hover:bg-gray-50 dark:hover:bg-gray-700/40 disabled:opacity-60'
                        : 'cursor-default'
                    }`}
                  >
                    {marcando === e.id ? (
                      <Loader2 className="w-4 h-4 text-gray-400 shrink-0 animate-spin" />
                    ) : e.concluido ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" />
                    )}
                    <span
                      className={`text-sm flex-1 truncate ${
                        e.concluido ? 'text-gray-700 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400'
                      }`}
                      title={e.exame_nome}
                    >
                      {e.exame_nome}
                    </span>
                    {e.is_cultura && (
                      <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 dark:bg-purple-900/20 dark:text-purple-300">
                        <FlaskConical className="w-3 h-3" /> cultura
                      </span>
                    )}
                    <span
                      className={`shrink-0 text-[10px] font-medium ${
                        e.concluido ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'
                      }`}
                    >
                      {e.concluido ? 'Concluído' : 'Pendente'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {divergente && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              O total gravado no laudo ({laudo.exames_total}) não bate com os {exames?.length} exame
              {exames?.length !== 1 ? 's' : ''} do check-in.
            </p>
          )}

          {temExames && podeEditar && (
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Clique num exame para alternar entre concluído e pendente — isso é salvo na hora e a
              contagem do laudo se ajusta sozinha.
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LaudoStatus)}
              disabled={!podeEditar}
              className={`${inputCls} disabled:opacity-60`}
            >
              {STATUS_LAUDO.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nota <span className="text-gray-400">(opcional)</span>
            </label>
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              placeholder="Observação…"
              disabled={!podeEditar}
              className={`${inputCls} resize-none disabled:opacity-60`}
            />
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 dark:bg-gray-900/50 rounded-b-2xl flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100"
          >
            Fechar
          </button>
          {podeEditar && (
            <button
              onClick={() => void handleSave()}
              disabled={salvando || (!alterouCampos && temExames)}
              title={!alterouCampos && temExames ? 'Nada alterado — as marcações já foram salvas' : undefined}
              className="px-5 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 shadow-lg shadow-violet-500/25 hover:scale-[1.02] transition-all disabled:opacity-60 disabled:hover:scale-100 inline-flex items-center gap-2"
            >
              {salvando && <Loader2 className="w-4 h-4 animate-spin" />}
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── Modal de criação (vincula a agendamento sem laudo) ─────────────────────────
const NovoLaudoModal: React.FC<{
  onClose: () => void;
  onCreate: (input: LaudoCreateInput, criadoPor: string) => Promise<string | null>;
}> = ({ onClose, onCreate }) => {
  const { userProfile } = useAuth();
  const {
    data: agendamentos = [],
    isLoading: loadingAg,
    error: erroAg,
  } = useAgendamentosParaNovoLaudo();
  const [busca, setBusca] = useState('');
  const [selecionado, setSelecionado] = useState<AgendamentoParaLaudo | null>(null);
  const [examesTotalManual, setExamesTotalManual] = useState('');
  const [nota, setNota] = useState('');
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const resultados = useMemo(
    () => filtrarAgendamentosParaLaudo(agendamentos, busca),
    [busca, agendamentos],
  );

  const erroExibido = erro ?? (erroAg instanceof Error ? erroAg.message : null);

  const handleSave = async () => {
    setErro(null);
    if (!selecionado) {
      setErro('Selecione um agendamento.');
      return;
    }
    const validacaoTotal = validarExamesTotalOpcional(examesTotalManual);
    if ('erro' in validacaoTotal) {
      setErro(validacaoTotal.erro);
      return;
    }
    setSaving(true);
    const msg = await onCreate(
      {
        agendamentoId: selecionado.id,
        examesTotal: validacaoTotal.total,
        nota: nota.trim() || null,
      },
      userProfile?.name || 'Sistema',
    );
    setSaving(false);
    if (msg) setErro(msg);
    else onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col">
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-gray-100">Novo laudo</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">Vincular a um agendamento já liberado no check-in</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto space-y-4">
          {erroExibido && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm">
              {erroExibido}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agendamento</label>
            {selecionado ? (
              <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1.5 rounded-lg text-sm font-medium border bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-900/20 dark:text-violet-300 dark:border-violet-800/60">
                <ClipboardCheck className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[240px]">
                  {selecionado.paciente_nome} · {fmtData(selecionado.data_hora)}
                </span>
                <button
                  onClick={() => setSelecionado(null)}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                  aria-label="Trocar agendamento"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar paciente, posto ou ID…"
                    autoFocus
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                {loadingAg && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-gray-400 px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando agendamentos…
                  </p>
                )}
                {resultados.length > 0 && (
                  <div className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700 max-h-56 overflow-y-auto">
                    {resultados.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelecionado(a)}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors"
                      >
                        <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{a.paciente_nome}</div>
                          <div className="text-xs text-gray-400 truncate">
                            {a.local_posto} · {fmtData(a.data_hora)}
                          </div>
                        </div>
                        <div className="shrink-0 flex flex-col items-end gap-0.5">
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">
                            {a.exames_count} exame{a.exames_count !== 1 ? 's' : ''}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md ${
                              a.status === 'coletado'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
                            }`}
                          >
                            {a.status === 'coletado' ? 'Coletado' : 'Em coleta'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {!loadingAg && resultados.length === 0 && (
                  <p className="text-xs text-gray-400 px-1">
                    {busca.trim()
                      ? 'Nenhum agendamento encontrado.'
                      : 'Nenhum agendamento liberado no check-in disponível para laudo.'}
                  </p>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Exames total <span className="text-gray-400">(opcional — padrão: conta do check-in)</span>
            </label>
            <input
              type="number"
              min={0}
              value={examesTotalManual}
              onChange={(e) => setExamesTotalManual(e.target.value)}
              placeholder={selecionado ? `Contagem do check-in: ${selecionado.exames_count} exame(s)` : 'Deixe em branco para usar a contagem do agendamento'}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nota <span className="text-gray-400">(opcional)</span>
            </label>
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              placeholder="Observação inicial…"
              className={`${inputCls} resize-none`}
            />
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 dark:bg-gray-900/50 rounded-b-2xl flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100"
          >
            Cancelar
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 shadow-lg shadow-violet-500/25 hover:scale-[1.02] transition-all disabled:opacity-60 inline-flex items-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {saving ? 'Criando…' : 'Criar laudo'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── Página ───────────────────────────────────────────────────────────────────
type Aba = 'andamento' | 'liberados';

const LaudosPage: React.FC = () => {
  const {
    laudos,
    agendamentos,
    loading,
    error,
    refetch,
    laudosLiberados,
    agendamentosLiberados,
    loadingLiberados,
    errorLiberados,
    liberadosCarregado,
    totalLiberados,
    fetchLaudosLiberados,
    createLaudo,
    updateLaudo,
    deleteLaudo,
  } = useLaudos();
  const invalidarAgendamentosParaLaudo = useInvalidarAgendamentosParaNovoLaudo();
  const { userProfile } = useAuth();
  const canManage = hasPermission(userProfile?.permissions || [], 'canManageColetas');
  const { confirmDialog, showConfirmDialog, hideConfirmDialog, handleConfirmDialogConfirm } = useDialog();

  const [aba, setAba] = useState<Aba>('andamento');
  const [postoSel, setPostoSel] = useState<string>('');
  const [busca, setBusca] = useState<string>('');
  const [aberto, setAberto] = useState<AcLaudo | null>(null);
  const [criando, setCriando] = useState(false);

  // Carrega a aba "Liberados" sob demanda, só na primeira vez que é aberta.
  useEffect(() => {
    if (aba === 'liberados' && !liberadosCarregado) {
      void fetchLaudosLiberados();
    }
  }, [aba, liberadosCarregado, fetchLaudosLiberados]);

  const laudosAba = aba === 'andamento' ? laudos : laudosLiberados;
  const agendamentosAba = aba === 'andamento' ? agendamentos : agendamentosLiberados;
  const loadingAba = aba === 'andamento' ? loading : loadingLiberados;
  const errorAba = aba === 'andamento' ? error : errorLiberados;

  // Agendamentos presentes nos laudos da aba ativa, para o filtro de posto.
  const postosDisponiveis = useMemo(
    () => postosDosLaudos(laudosAba, agendamentosAba),
    [laudosAba, agendamentosAba],
  );

  const filtradas = useMemo(
    () => filtrarEOrdenarLaudos(laudosAba, agendamentosAba, { postoSel, busca }),
    [laudosAba, agendamentosAba, postoSel, busca],
  );

  // "Aguarda"/"parcial" respeitam o filtro de busca/posto ativo na aba "Em
  // andamento" (mesmo cálculo de sempre). "Completo" vem de `totalLiberados`
  // (contagem sempre em dia, sem baixar a lista) — a aba principal nunca
  // contém laudos liberados, então filtrá-la por status daria sempre zero.
  const kpis = useMemo(() => {
    const aguarda = filtradas.filter((l) => l.status === LAUDO_STATUS_KEY.AGUARDA_LIBERACAO).length;
    const parcial = filtradas.filter((l) => l.status === LAUDO_STATUS_KEY.PARCIAL_LIBERADO).length;
    return { aguarda, parcial, completo: totalLiberados };
  }, [filtradas, totalLiberados]);

  const ABAS: { key: Aba; label: string; badge: number }[] = [
    { key: 'andamento', label: 'Em andamento', badge: laudos.length },
    { key: 'liberados', label: 'Liberados', badge: totalLiberados },
  ];

  const handleDelete = (l: AcLaudo) => {
    showConfirmDialog(
      'Remover laudo',
      <span>
        Remover o laudo do agendamento{' '}
        <strong className="text-gray-900 dark:text-gray-100">
          {agendamentosAba.find((a) => a.id === l.agendamento_id)?.paciente_nome ?? l.agendamento_id.slice(0, 8)}
        </strong>
        ?
      </span>,
      async () => {
        const msg = await deleteLaudo(l.id);
        if (msg) window.alert(`Não foi possível remover: ${msg}`);
        else void invalidarAgendamentosParaLaudo();
      },
      { type: 'danger', confirmText: 'Remover' },
    );
  };

  return (
    <div className="max-w-6xl mx-auto pt-4 sm:pt-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-lg shadow-violet-500/25">
            <FileCheck2 className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Laudos</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Acompanhamento por agendamento · 1 laudo por agendamento
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar laudo…"
              className="pl-9 pr-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 w-48 sm:w-56"
            />
          </div>
          <select
            value={postoSel}
            onChange={(e) => setPostoSel(e.target.value)}
            className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500"
          >
            <option value="">Todos os postos</option>
            {postosDisponiveis.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
          <button
            onClick={() => void (aba === 'andamento' ? refetch() : fetchLaudosLiberados())}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loadingAba ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          {canManage && (
            <button
              onClick={() => setCriando(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-violet-500 to-purple-600 shadow-lg shadow-violet-500/25 hover:scale-[1.02] transition-all"
            >
              <Plus className="w-4 h-4" />
              Novo laudo
            </button>
          )}
        </div>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap gap-2 mb-6">
        {ABAS.map((a) => (
          <button
            key={a.key}
            onClick={() => setAba(a.key)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
              aba === a.key
                ? 'bg-gradient-to-r from-violet-500 to-purple-600 text-white shadow-md shadow-violet-500/25'
                : 'text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            {a.label}
            {a.badge > 0 && (
              <span
                className={`px-1.5 py-0.5 text-xs rounded-full ${
                  aba === a.key ? 'bg-white/20' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                }`}
              >
                {a.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        <Kpi icon={<AlertCircle className="w-5 h-5" />} label="Aguarda liberação" valor={kpis.aguarda} cor="from-amber-500 to-orange-500" />
        <Kpi icon={<FileText className="w-5 h-5" />} label="Laudo parcial" valor={kpis.parcial} cor="from-blue-500 to-indigo-600" />
        <Kpi icon={<Check className="w-5 h-5" />} label="Laudo completo" valor={kpis.completo} cor="from-emerald-500 to-teal-600" />
      </div>

      {errorAba && (
        <div className="mb-4 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
          {errorAba}
        </div>
      )}

      {loadingAba ? (
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-violet-600 border-t-transparent" />
        </div>
      ) : filtradas.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-4">
            <FileCheck2 className="w-8 h-8 text-gray-400" />
          </div>
          <h3 className="text-lg font-medium text-gray-700 dark:text-gray-300">
            {busca.trim()
              ? 'Nenhum laudo encontrado para esta busca'
              : aba === 'andamento'
                ? 'Nenhum laudo em acompanhamento'
                : 'Nenhum laudo liberado ainda'}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {busca.trim()
              ? 'Tente ajustar os termos da pesquisa.'
              : aba === 'andamento'
                ? canManage
                  ? 'Use "Novo laudo" para vincular um agendamento.'
                  : 'Aguardando criação de laudos.'
                : 'Laudos completos liberados aparecem aqui.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtradas.map((l) => {
            const ag = agendamentosAba.find((a) => a.id === l.agendamento_id);
            return (
              <div
                key={l.id}
                role="button"
                tabIndex={0}
                onClick={() => setAberto(l)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setAberto(l);
                  }
                }}
                title="Abrir laudo"
                className="p-5 rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 flex flex-col text-left cursor-pointer hover:border-violet-300 dark:hover:border-violet-700 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-all"
              >
                {/* Paciente + status */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-violet-500 shrink-0" />
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100 truncate" title={ag?.paciente_nome}>
                      {ag?.paciente_nome || 'Paciente —'}
                    </h3>
                  </div>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 ${
                      STATUS_STYLE[l.status] ?? STATUS_STYLE[LAUDO_STATUS_KEY.AGUARDA_LIBERACAO]
                    }`}
                  >
                    {statusLabel(l.status)}
                  </span>
                </div>

                {/* Posto · Data */}
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 flex items-center gap-1 truncate">
                  {ag?.local_posto && (
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <MapPin className="w-3 h-3" /> {ag.local_posto}
                    </span>
                  )}
                  {ag?.data_hora && (
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" /> {fmtData(ag.data_hora)}
                    </span>
                  )}
                </p>

                {/* Progresso de exames */}
                <div className="mb-3">
                  <ProgressoExames concluidos={l.exames_concluidos} total={l.exames_total} />
                </div>

                {/* Nota */}
                {l.nota && <p className="text-xs text-gray-500 dark:text-gray-400 italic mb-2">“{l.nota}”</p>}

                {/* Meta */}
                <div className="text-xs text-gray-400 flex items-center gap-1 mb-3 mt-auto">
                  <Clock className="w-3.5 h-3.5" />
                  criado {fmtData(l.criado_em)}
                  {l.liberado_em && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">· liberado {fmtData(l.liberado_em)}</span>
                  )}
                </div>

                {/* Ações — abrir/editar é o clique no próprio card */}
                {canManage && (
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 dark:border-gray-700">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-violet-600 dark:text-violet-400">
                      <ClipboardCheck className="w-4 h-4" />
                      Ver exames
                    </span>
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleDelete(l);
                      }}
                      title="Remover laudo"
                      aria-label="Remover laudo"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {aberto && (
        <LaudoModal
          laudo={aberto}
          paciente={agendamentosAba.find((a) => a.id === aberto.agendamento_id)?.paciente_nome ?? ''}
          podeEditar={canManage}
          onSave={(patch) => updateLaudo(aberto.id, patch)}
          onRefetch={() => (aba === 'andamento' ? refetch() : fetchLaudosLiberados())}
          onClose={() => setAberto(null)}
        />
      )}

      {criando && (
        <NovoLaudoModal
          onClose={() => setCriando(false)}
          onCreate={async (input, criadoPor) => {
            const msg = await createLaudo(input, criadoPor);
            if (!msg) void invalidarAgendamentosParaLaudo();
            return msg;
          }}
        />
      )}

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        type={confirmDialog.type}
        onConfirm={handleConfirmDialogConfirm}
        onCancel={hideConfirmDialog}
      />
    </div>
  );
};

export default LaudosPage;
