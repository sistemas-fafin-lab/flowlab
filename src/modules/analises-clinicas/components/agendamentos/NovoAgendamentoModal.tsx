import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  X,
  CheckCircle2,
  Plus,
  Check,
  Loader2,
  UserCheck,
  Paperclip,
  FileText,
  Trash2,
  AlertTriangle,
  Image as ImageIcon,
} from 'lucide-react';
import type {
  AgendamentoManualInput,
  AgendamentoCriado,
  PacienteBuscaItem,
  PostoDisponivel,
} from '../../hooks/useAgendamentos';
import { formatCPF, validateCPF } from '../../../../utils/cpf';
import type { AcPosto, TipoDocumento } from '../../types';
import {
  dataKeyDeIso,
  ehSlotRetroativo,
  fmtDiaSemana,
  hojeISO,
  rotuloDiaPassado,
  temDataRetroativa,
} from '../../domain/datas';
import {
  soDigitos,
  maskTelefone,
  fmtNasc,
  telefoneValido,
  nascimentoValido,
} from '../../domain/paciente';
import {
  inputCls,
  fieldCls,
  fmtHora,
  fmtData,
  TIPO_DOC_OPCOES,
  DOC_MIMES_ACEITOS,
  DOC_MAX_BYTES,
  type DocItem,
} from './compartilhado';

// ─── Modal de criação manual (walk-in / encaixe) ────────────────────────────────
// Vincula o agendamento a um paciente do LAB-HUB. O operador busca por nome
// (typeahead); se a pessoa já existe, escolhe na lista e o agendamento sai para
// aquele paciente. Se não existe, informa nome + CPF + nascimento e o LAB-HUB cria
// um paciente "fantasma" (sem conta) que a pessoa reivindica ao se cadastrar com o
// mesmo CPF. O agendamento nasce no LAB-HUB e é sincronizado de volta.
const NovoAgendamentoModal: React.FC<{
  postos: AcPosto[]; // apenas ativos
  onClose: () => void;
  onCreate: (input: AgendamentoManualInput) => Promise<{ erro: string } | { criado: AgendamentoCriado }>;
  onUpload: (agendamentoFlowlabId: string, file: File, tipo: TipoDocumento) => Promise<string | null>;
  onBuscar: (q: string) => Promise<PacienteBuscaItem[]>;
  onDisponibilidade: () => Promise<PostoDisponivel[]>;
}> = ({ postos, onClose, onCreate, onUpload, onBuscar, onDisponibilidade }) => {
  const [nome, setNome] = useState('');
  const [pacienteSel, setPacienteSel] = useState<PacienteBuscaItem | null>(null);
  const [resultados, setResultados] = useState<PacienteBuscaItem[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [dropdownAberto, setDropdownAberto] = useState(false);
  const [cpf, setCpf] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [postoSel, setPostoSel] = useState(postos.length === 1 ? postos[0].id : '');
  const [disponibilidade, setDisponibilidade] = useState<PostoDisponivel[]>([]);
  const [carregandoDisp, setCarregandoDisp] = useState(true);
  const [dataSel, setDataSel] = useState(''); // YYYY-MM-DD (local) escolhido
  const [slotSel, setSlotSel] = useState(''); // ISO do horário escolhido
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Documentos anexados (opcional). Enviados APÓS a criação — precisam do agendamento.
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [docErro, setDocErro] = useState<string | null>(null);
  // Trava recriação em retries: uma vez criado, novos cliques só reenviam documentos.
  const [agCriado, setAgCriado] = useState(false);
  const [agCriadoId, setAgCriadoId] = useState<string | null>(null); // flowlabId p/ o upload
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Carrega a disponibilidade real (mesma grade do paciente) ao abrir o modal.
  useEffect(() => {
    let vivo = true;
    setCarregandoDisp(true);
    void onDisponibilidade().then((d) => {
      if (!vivo) return;
      setDisponibilidade(d);
      setCarregandoDisp(false);
    });
    return () => { vivo = false; };
  }, [onDisponibilidade]);

  // Slots do posto escolhido, agrupados por data local (chave ordenável YYYY-MM-DD).
  const slotsDoPosto = useMemo(
    () => disponibilidade.find((d) => d.id === postoSel)?.slots ?? [],
    [disponibilidade, postoSel],
  );
  const porData = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const iso of slotsDoPosto) {
      const k = dataKeyDeIso(iso); // YYYY-MM-DD local
      const arr = m.get(k);
      if (arr) arr.push(iso);
      else m.set(k, [iso]);
    }
    return m;
  }, [slotsDoPosto]);
  const datas = useMemo(() => [...porData.keys()].sort(), [porData]);
  const horariosDaData = dataSel ? porData.get(dataSel) ?? [] : [];
  // Limites do calendário: primeiro e último dia COM horário livre. O calendário
  // aceita qualquer dia dentro deles (inclusive um sem grade, tipo domingo) — é o
  // aviso de "sem horários" que resolve esse caso, não o `min`/`max`.
  const dataMin = datas[0] ?? '';
  const dataMax = datas[datas.length - 1] ?? '';
  // A grade do operador chega com uma janela retroativa (AGENDA_RETROATIVO_DIAS):
  // o registro é assíncrono e o atendimento lançado costuma já ter acontecido.
  const temRetroativo = useMemo(() => temDataRetroativa(datas), [datas]);
  const diaPassado = dataSel ? rotuloDiaPassado(dataSel) : null;
  const slotRetroativo = ehSlotRetroativo(slotSel);
  // Dia dentro da janela, mas sem nada livre: fechado (domingo/feriado) ou lotado.
  const diaSemHorario = Boolean(dataSel) && !carregandoDisp && horariosDaData.length === 0;

  // Trocar de posto invalida a data/horário escolhidos (a grade é outra).
  useEffect(() => {
    setDataSel('');
    setSlotSel('');
  }, [postoSel]);
  // Trocar de data invalida o horário.
  useEffect(() => {
    setSlotSel('');
  }, [dataSel]);

  // Debounce da busca por nome. Só busca no modo "novo" (sem paciente escolhido);
  // o contador descarta respostas fora de ordem.
  const buscaSeq = useRef(0);
  useEffect(() => {
    if (pacienteSel) return;
    const termo = nome.trim();
    if (termo.length < 2) {
      setResultados([]);
      setDropdownAberto(false);
      return;
    }
    const seq = ++buscaSeq.current;
    setBuscando(true);
    const t = setTimeout(async () => {
      const achados = await onBuscar(termo);
      if (seq !== buscaSeq.current) return;
      setResultados(achados);
      setDropdownAberto(true);
      setBuscando(false);
    }, 300);
    return () => clearTimeout(t);
  }, [nome, pacienteSel, onBuscar]);

  const escolherPaciente = (p: PacienteBuscaItem) => {
    setPacienteSel(p);
    setNome(p.nome);
    setResultados([]);
    setDropdownAberto(false);
    setErro(null);
  };

  // Editar o nome desfaz a escolha e volta ao modo busca/novo paciente.
  const handleNomeChange = (v: string) => {
    setNome(v);
    if (pacienteSel) setPacienteSel(null);
  };

  const modoNovo = !pacienteSel;

  // Estados de erro / valid visual em tempo real (borda vermelha / verde).
  const cpfErro = modoNovo && cpf.length > 0 && !validateCPF(cpf);
  const nascErro = modoNovo && dataNascimento.length > 0 && !nascimentoValido(dataNascimento);
  const telErro = telefone.length > 0 && !telefoneValido(telefone);
  const cpfValid = modoNovo && validateCPF(cpf);
  const nascValid = modoNovo && nascimentoValido(dataNascimento);
  const telValid = telefone.length > 0 && telefoneValido(telefone);

  // ── Documentos ────────────────────────────────────────────────────────────────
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

  const docsPendentes = docs.some((d) => d.status !== 'ok');

  const handleSave = async () => {
    setErro(null);

    // Enquanto o agendamento não existe, valida o form; depois, é só reenvio de docs.
    if (!agCriado) {
      if (modoNovo) {
        if (!nome.trim()) return setErro('Informe o nome do paciente.');
        if (!validateCPF(cpf)) return setErro('CPF inválido. Confira os números.');
        if (!nascimentoValido(dataNascimento)) return setErro('Data de nascimento inválida.');
      }
      // Telefone é opcional, mas se informado precisa ser um número BR válido.
      if (telefone.trim() && !telefoneValido(telefone)) {
        return setErro('Telefone inválido — inclua o DDD.');
      }
      if (!postoSel) return setErro('Selecione o posto.');
      if (!slotSel) return setErro('Selecione a data e o horário.');
    }

    setSaving(true);

    // A agenda pode mudar enquanto o modal fica aberto. Revalida contra a lista
    // atual antes de enviar para o LAB-HUB, que também faz essa checagem.
    if (!agCriado) {
      setCarregandoDisp(true);
      const disponibilidadeAtualizada = await onDisponibilidade();
      setCarregandoDisp(false);
      const postoAtualizado = disponibilidadeAtualizada.find(({ id }) => id === postoSel);
      if (!postoAtualizado?.slots.includes(slotSel)) {
        setDisponibilidade(disponibilidadeAtualizada);
        setDataSel('');
        setSlotSel('');
        setSaving(false);
        return setErro('Esse horário não está mais disponível. A agenda foi atualizada; escolha outro.');
      }
    }

    // 1) Cria o agendamento — uma única vez. `agCriado` impede recriar num retry.
    let flowlabId = agCriadoId;
    if (!agCriado) {
      const telefoneDigitos = soDigitos(telefone) || null; // armazena limpo
      const resultado = await onCreate(
        pacienteSel
          ? { pacienteId: pacienteSel.id, telefone: telefoneDigitos, postoId: postoSel, dataHora: slotSel }
          : {
              nome: nome.trim(),
              cpf: soDigitos(cpf),
              dataNascimento,
              telefone: telefoneDigitos,
              postoId: postoSel,
              dataHora: slotSel,
            },
      );
      if ('erro' in resultado) {
        if (resultado.erro.toLowerCase().includes('horário indisponível')) {
          const disponibilidadeAtualizada = await onDisponibilidade();
          setDisponibilidade(disponibilidadeAtualizada);
          setDataSel('');
          setSlotSel('');
          setErro('Esse horário não está mais disponível. A agenda foi atualizada; escolha outro.');
        } else {
          setErro(resultado.erro);
        }
        setSaving(false);
        return;
      }
      setAgCriado(true);
      flowlabId = resultado.criado.flowlabId;
      setAgCriadoId(flowlabId);
    }

    // Sem documentos: encerra assim que criou.
    if (docs.length === 0) {
      setSaving(false);
      return onClose();
    }

    // 2) Sobe os documentos. Precisamos do id do FlowLab p/ resolver o labhub_id no
    //    servidor; se o sync não confirmou (flowlabId null), o agendamento existe mas
    //    não dá p/ anexar agora — avisa e mantém o modal aberto.
    if (!flowlabId) {
      setSaving(false);
      return setErro(
        'Agendamento criado, mas a sincronização com o FlowLab não confirmou a tempo — os documentos não puderam ser anexados. Tente novamente em instantes.',
      );
    }

    let algumaFalha = false;
    for (const d of docs) {
      if (d.status === 'ok') continue; // já enviado num retry anterior
      setDocs((prev) =>
        prev.map((x) => (x.id === d.id ? { ...x, status: 'enviando', erro: undefined } : x)),
      );
      const err = await onUpload(flowlabId, d.file, d.tipo);
      setDocs((prev) =>
        prev.map((x) =>
          x.id === d.id ? { ...x, status: err ? 'erro' : 'ok', erro: err ?? undefined } : x,
        ),
      );
      if (err) algumaFalha = true;
    }

    setSaving(false);
    if (algumaFalha) {
      return setErro('Alguns documentos não foram enviados. Ajuste e toque em "Reenviar documentos".');
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col">
        <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-gray-100">Criar agendamento</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
              Walk-in / encaixe · vinculado ao paciente no Lab Hub
            </p>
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

          {agCriado && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Agendamento criado.{docsPendentes ? ' Envie os documentos abaixo.' : ''}
            </div>
          )}

          {/* Campos do agendamento — travados após a criação (fieldset disabled). */}
          <fieldset disabled={agCriado} className="space-y-4 border-0 p-0 m-0 min-w-0 disabled:opacity-60">
          {/* Nome + typeahead de pacientes do LAB-HUB */}
          <div className="relative">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nome do paciente
            </label>
            <div className="relative flex items-center">
              <input
                value={nome}
                onChange={(e) => handleNomeChange(e.target.value)}
                onFocus={() => resultados.length > 0 && setDropdownAberto(true)}
                // Fecha depois de um tick p/ o clique num resultado registrar antes.
                onBlur={() => setTimeout(() => setDropdownAberto(false), 150)}
                placeholder="Digite para buscar ou cadastrar"
                autoFocus
                autoComplete="off"
                className={`${inputCls} pr-10`}
              />
              {buscando && (
                <Loader2 className="absolute right-3 w-4 h-4 text-gray-400 animate-spin" />
              )}
            </div>

            {/* Dropdown de resultados */}
            {dropdownAberto && !pacienteSel && (
              <div className="absolute z-10 mt-1 w-full rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl overflow-hidden">
                {resultados.length === 0 ? (
                  <div className="px-3 py-3 text-sm text-gray-500 dark:text-gray-400">
                    Nenhum paciente encontrado — preencha CPF e nascimento para cadastrar.
                  </div>
                ) : (
                  resultados.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => escolherPaciente(p)}
                      className="w-full text-left px-3 py-2.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 border-b border-gray-50 dark:border-gray-700/50 last:border-0 transition-colors"
                    >
                      <div className="text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">
                        {p.nome}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                        CPF {p.cpfMascarado} · Nasc. {fmtNasc(p.dataNascimento)}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Paciente escolhido: confirmação + trocar. Sem CPF/nascimento (já é dele). */}
          {pacienteSel ? (
            <div className="flex items-center gap-3 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-900/20">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                  Paciente do Lab Hub
                </div>
                <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80 tabular-nums truncate">
                  CPF {pacienteSel.cpfMascarado} · Nasc. {fmtNasc(pacienteSel.dataNascimento)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPacienteSel(null)}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
              >
                Trocar
              </button>
            </div>
          ) : (
            <>
              {/* CPF + Nascimento (obrigatórios p/ paciente novo) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">CPF</label>
                  <div className="relative flex items-center">
                    <input
                      value={cpf}
                      onChange={(e) => setCpf(formatCPF(e.target.value))}
                      placeholder="000.000.000-00"
                      inputMode="numeric"
                      className={`${fieldCls(cpfErro, cpfValid)} tabular-nums pr-10`}
                    />
                    {cpfValid && <Check className="absolute right-3 w-4 h-4 text-emerald-500" />}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Nascimento
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="date"
                      value={dataNascimento}
                      onChange={(e) => setDataNascimento(e.target.value)}
                      min="1900-01-01"
                      max={hojeISO()}
                      className={`${fieldCls(nascErro, nascValid)} [color-scheme:light] dark:[color-scheme:dark] pr-10`}
                    />
                    {nascValid && <Check className="absolute right-3 w-4 h-4 text-emerald-500" />}
                  </div>
                </div>
              </div>
              <p className="-mt-2 flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500">
                <Check className="w-3.5 h-3.5" />
                Se o CPF já tiver conta, o agendamento é vinculado a ela automaticamente.
              </p>
            </>
          )}

          {/* Telefone (opcional) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Telefone <span className="text-gray-400">(opcional)</span>
            </label>
            <div className="relative flex items-center">
              <input
                value={telefone}
                onChange={(e) => setTelefone(maskTelefone(e.target.value))}
                placeholder="(00) 00000-0000"
                inputMode="tel"
                className={`${fieldCls(telErro, telValid)} pr-10`}
              />
              {telValid && <Check className="absolute right-3 w-4 h-4 text-emerald-500" />}
            </div>
          </div>

          {/* Posto (obrigatório) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Posto</label>
            <select value={postoSel} onChange={(e) => setPostoSel(e.target.value)} className={inputCls}>
              <option value="">Selecione…</option>
              {postos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>

          {/* Data (calendário) e horário — os horários são os slots reais da grade */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Data</label>
              <input
                type="date"
                value={dataSel}
                onChange={(e) => setDataSel(e.target.value)}
                min={dataMin}
                max={dataMax}
                disabled={!postoSel || carregandoDisp}
                className={`${inputCls} [color-scheme:light] dark:[color-scheme:dark] disabled:opacity-60`}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Horário</label>
              <select
                value={slotSel}
                onChange={(e) => setSlotSel(e.target.value)}
                disabled={!dataSel || horariosDaData.length === 0}
                className={`${inputCls} tabular-nums disabled:opacity-60`}
              >
                <option value="">Selecione…</option>
                {horariosDaData.map((iso) => (
                  <option key={iso} value={iso}>
                    {fmtHora(iso)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {!postoSel ? (
            <p className="-mt-2 text-xs text-gray-400 dark:text-gray-500">
              Escolha o posto para liberar o calendário.
            </p>
          ) : carregandoDisp ? (
            <p className="-mt-2 text-xs text-gray-400 dark:text-gray-500">Carregando a agenda…</p>
          ) : datas.length === 0 ? (
            <p className="-mt-2 text-xs text-amber-600 dark:text-amber-400">
              Sem horários disponíveis para este posto. Ajuste a agenda do posto ou escolha outro.
            </p>
          ) : diaSemHorario ? (
            <p className="-mt-2 text-xs text-amber-600 dark:text-amber-400">
              {fmtDiaSemana(dataSel)} não tem horário livre — o posto não abre nesse dia ou a
              agenda já está cheia.
            </p>
          ) : slotRetroativo ? (
            <p className="-mt-2 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              Lançamento retroativo — {fmtData(slotSel)} às {fmtHora(slotSel)} já passou.
            </p>
          ) : diaPassado ? (
            <p className="-mt-2 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              Lançamento retroativo — {fmtDiaSemana(dataSel)} ({diaPassado}). Escolha o horário.
            </p>
          ) : (
            temRetroativo && (
              <p className="-mt-2 text-xs text-gray-400 dark:text-gray-500">
                O calendário abre em {fmtDiaSemana(dataMin)} — dias já passados servem para
                registrar atendimentos feitos fora do sistema.
              </p>
            )
          )}
          </fieldset>

          {/* Documentos (opcional) — enviados ao LAB-HUB após criar o agendamento */}
          <div className="space-y-2.5 pt-3 border-t border-gray-100 dark:border-gray-700/60">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
                <Paperclip className="w-4 h-4 text-gray-400" />
                Documentos <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  adicionarArquivos(e.target.files);
                  e.target.value = ''; // permite reescolher o mesmo arquivo
                }}
              />
            </div>
            <p className="text-xs text-gray-400">
              Identidade, carteirinha, pedido médico… JPG, PNG, WEBP ou PDF, até 10 MB.
            </p>

            {docErro && <p className="text-xs text-amber-600 dark:text-amber-400">{docErro}</p>}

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
        </div>

        <div className="px-6 py-4 border-t border-gray-100 dark:border-gray-700 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-5 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 rounded-xl border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            {agCriado ? 'Fechar' : 'Cancelar'}
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || (agCriado && !docsPendentes)}
            className="px-5 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/25 hover:scale-[1.02] transition-all disabled:opacity-60 inline-flex items-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {saving
              ? agCriado
                ? 'Enviando…'
                : 'Salvando…'
              : agCriado
                ? 'Reenviar documentos'
                : 'Criar agendamento'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NovoAgendamentoModal;
