import React, { useEffect, useMemo, useState } from 'react';
import { X, Check, Loader2, AlertTriangle } from 'lucide-react';
import { useColeta } from '../../hooks/useColetas';
import type { AcAgendamento, AcPosto } from '../../types';
import { validarEdicaoColeta, type EdicaoColeta, type FormEdicaoColeta } from '../../domain/coleta';
import { dataHoraLocalDeIso } from '../../domain/datas';
import { maskTelefone, telefoneValido } from '../../domain/paciente';
import { inputCls, fieldCls } from './compartilhado';

// ─── Modal de edição de agendamento já coletado ─────────────────────────────────
// Corrige nome/telefone do paciente e os dados da coleta (RPC editar_coleta).
// Edição LOCAL, como a do agendamento: o LAB-HUB não é notificado. Exames,
// posto e horário agendado ficam de fora (ver a migration 20261124100000).
const OPCOES_SIM_NAO: { valor: string; label: string }[] = [
  { valor: '', label: 'Não informado' },
  { valor: 'sim', label: 'Sim' },
  { valor: 'nao', label: 'Não' },
];
const simNaoParaSelect = (v: boolean | null): string => (v === null ? '' : v ? 'sim' : 'nao');
const selectParaSimNao = (v: string): boolean | null => (v === '' ? null : v === 'sim');

const EditarColetaModal: React.FC<{
  ag: AcAgendamento;
  postos: AcPosto[]; // apenas ativos
  onClose: () => void;
  onSave: (dados: EdicaoColeta) => Promise<string | null>;
}> = ({ ag, postos, onClose, onSave }) => {
  const { coleta, loading, error: coletaErro } = useColeta(ag.id);
  const [form, setForm] = useState<FormEdicaoColeta | null>(null);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Preenche o formulário uma única vez, quando a coleta chega.
  useEffect(() => {
    if (!coleta || form) return;
    setForm({
      pacienteNome: ag.paciente_nome,
      telefone: ag.paciente_telefone ? maskTelefone(ag.paciente_telefone) : '',
      postoId: ag.posto_id ?? '',
      coletadoPor: coleta.coletado_por,
      coletadoEm: dataHoraLocalDeIso(coleta.coletado_em),
      observacoes: coleta.observacoes ?? '',
      validadeOk: coleta.validade_ok,
      etiquetado: coleta.etiquetado,
    });
  }, [coleta, form, ag.paciente_nome, ag.paciente_telefone, ag.posto_id]);

  // Postos ativos + o atual do agendamento, se ele foi desativado depois da
  // coleta (senão o <select> apareceria em branco).
  const opcoesPosto = useMemo(() => {
    const base = postos.map((p) => ({ id: p.id, nome: p.nome }));
    if (ag.posto_id && !base.some((p) => p.id === ag.posto_id)) {
      base.push({ id: ag.posto_id, nome: `${ag.local_posto || 'Posto'} (inativo)` });
    }
    return base;
  }, [postos, ag.posto_id, ag.local_posto]);

  const set = <K extends keyof FormEdicaoColeta>(campo: K, valor: FormEdicaoColeta[K]) =>
    setForm((f) => (f ? { ...f, [campo]: valor } : f));

  const telErro = Boolean(form?.telefone) && !telefoneValido(form?.telefone ?? '');
  const telValid = Boolean(form?.telefone) && telefoneValido(form?.telefone ?? '');

  const handleSave = async () => {
    if (!form) return;
    setErro(null);
    const r = validarEdicaoColeta(form);
    if ('erro' in r) return setErro(r.erro);
    setSaving(true);
    const erroSalvar = await onSave(r.dados);
    setSaving(false);
    if (erroSalvar) return setErro(erroSalvar);
    onClose();
  };

  const label = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-gray-100">Editar coleta</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{ag.paciente_nome}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto space-y-4">
          {erro && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm whitespace-pre-line">
              {erro}
            </div>
          )}

          {loading && (
            <div className="flex items-center gap-2 text-sm text-gray-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              Carregando dados da coleta…
            </div>
          )}
          {!loading && (coletaErro || !coleta) && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              {coletaErro ?? 'Coleta não encontrada para este agendamento.'}
            </div>
          )}

          {form && (
            <>
              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                Corrija aqui só erro de digitação. O nome novo vale para o cadastro do
                paciente no LAB-HUB (portal e todos os agendamentos dele) e para as filas
                de Culturas e Recoletas. O posto muda só no FlowLab. Se o agendamento
                está ligado ao paciente errado, não renomeie: isso trocaria o nome de
                outra pessoa.
              </div>

              <div>
                <label className={label}>Nome do paciente</label>
                <input
                  value={form.pacienteNome}
                  onChange={(e) => set('pacienteNome', e.target.value)}
                  className={fieldCls(!form.pacienteNome.trim())}
                />
              </div>

              <div>
                <label className={label}>
                  Telefone <span className="text-gray-400">(opcional)</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    value={form.telefone}
                    onChange={(e) => set('telefone', maskTelefone(e.target.value))}
                    placeholder="(00) 00000-0000"
                    inputMode="tel"
                    className={`${fieldCls(telErro, telValid)} pr-10`}
                  />
                  {telValid && <Check className="absolute right-3 w-4 h-4 text-emerald-500" />}
                </div>
              </div>

              <div>
                <label className={label}>Posto (local da coleta)</label>
                <select
                  value={form.postoId}
                  onChange={(e) => set('postoId', e.target.value)}
                  className={fieldCls(!form.postoId)}
                >
                  <option value="">Selecione…</option>
                  {opcoesPosto.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={label}>Coletado por</label>
                <input
                  value={form.coletadoPor}
                  onChange={(e) => set('coletadoPor', e.target.value)}
                  className={fieldCls(!form.coletadoPor.trim())}
                />
              </div>

              <div>
                <label className={label}>Coletado em</label>
                <input
                  type="datetime-local"
                  value={form.coletadoEm}
                  max={dataHoraLocalDeIso(new Date().toISOString())}
                  onChange={(e) => set('coletadoEm', e.target.value)}
                  className={`${inputCls} [color-scheme:light] dark:[color-scheme:dark]`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={label}>Validade conferida</label>
                  <select
                    value={simNaoParaSelect(form.validadeOk)}
                    onChange={(e) => set('validadeOk', selectParaSimNao(e.target.value))}
                    className={inputCls}
                  >
                    {OPCOES_SIM_NAO.map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>Etiquetado</label>
                  <select
                    value={simNaoParaSelect(form.etiquetado)}
                    onChange={(e) => set('etiquetado', selectParaSimNao(e.target.value))}
                    className={inputCls}
                  >
                    {OPCOES_SIM_NAO.map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={label}>
                  Observações <span className="text-gray-400">(opcional)</span>
                </label>
                <textarea
                  value={form.observacoes}
                  onChange={(e) => set('observacoes', e.target.value)}
                  rows={3}
                  className={`${inputCls} resize-none`}
                />
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 dark:border-gray-700 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-5 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 rounded-xl border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || !form}
            className="px-5 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/25 hover:scale-[1.02] transition-all disabled:opacity-60"
          >
            {saving ? 'Salvando…' : 'Salvar alterações'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default EditarColetaModal;
