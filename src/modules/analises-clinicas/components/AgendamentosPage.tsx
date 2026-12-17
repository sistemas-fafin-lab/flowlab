import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  MapPin,
  Phone,
  RefreshCw,
  X,
  Inbox,
  Building2,
  Filter,
  Search,
  Users,
  Plus,
  ChevronRight,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAgendamentos } from '../hooks/useAgendamentos';
import { usePostos } from '../hooks/usePostos';
import { useColetas } from '../hooks/useColetas';
import { useAuth } from '../../../hooks/useAuth';
import { useDialog } from '../../../hooks/useDialog';
import InputDialog from '../../../components/InputDialog';
import { hasPermission } from '../../../utils/permissions';
import type { AcAgendamento } from '../types';
import { ordenarAgendamentosParaLista } from '../utils/ordenarAgendamentos';
import { sincronizarNomePacienteLabhub } from '../api';
import type { EdicaoColeta } from '../domain/coleta';
import { dataKeyDeIso, janelaDoPresetData, type PresetData } from '../domain/datas';
import { fmtTelefone } from '../domain/paciente';
import { fmtHora, fmtData, iniciais, STATUS_OPCOES, statusCfg } from './agendamentos/compartilhado';
import StatusChip from './agendamentos/StatusChip';
import DetalheAgendamentoModal from './agendamentos/DetalheAgendamentoModal';
import NovoAgendamentoModal from './agendamentos/NovoAgendamentoModal';
import EditarAgendamentoModal from './agendamentos/EditarAgendamentoModal';
import EditarColetaModal from './agendamentos/EditarColetaModal';

// ─── Helpers ──────────────────────────────────────────────────────────────────
// Normaliza p/ busca: remove acentos e caixa (ex.: "João" → "joao").
const norm = (s: string): string =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Fuzzy por subsequência: todos os caracteres de `q` aparecem em `alvo` na
// mesma ordem, sem precisar ser contíguos (ex.: "jsil" casa "joao silva").
// `q` e `alvo` já devem vir normalizados.
const subseq = (q: string, alvo: string): boolean => {
  if (!q) return true;
  let i = 0;
  for (let j = 0; j < alvo.length && i < q.length; j++) {
    if (alvo[j] === q[i]) i += 1;
  }
  return i === q.length;
};

// Presets do filtro rápido de data — mais próxima → mais distante. 'todos'
// (sem preset selecionado) não filtra por data.
const PRESETS_DATA: { value: PresetData; label: string }[] = [
  { value: 'hoje', label: 'Hoje' },
  { value: 'amanha', label: 'Amanhã' },
  { value: 'semana', label: 'Esta semana' },
];

// ─── Subcomponentes ─────────────────────────────────────────────────────────────
const Avatar: React.FC<{ nome: string; gradient: string }> = ({ nome, gradient }) => (
  <div
    className={`w-11 h-11 rounded-xl bg-gradient-to-br ${gradient} text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-sm`}
  >
    {iniciais(nome)}
  </div>
);

// Cartão de resumo por posto (agendados / coletados + progresso).
const PostoCard: React.FC<{
  nome: string;
  endereco: string;
  agend: number;
  coletados: number;
  ativo: boolean;
  onClick: () => void;
}> = ({ nome, endereco, agend, coletados, ativo, onClick }) => {
  const pct = agend > 0 ? Math.round((coletados / agend) * 100) : 0;
  const barTone = pct >= 80 ? 'from-emerald-400 to-green-600' : 'from-blue-400 to-indigo-600';
  return (
    <button
      onClick={onClick}
      className={`text-left p-4 rounded-2xl border bg-white dark:bg-gray-800 hover-lift transition-all ${
        ativo
          ? 'border-blue-400 ring-2 ring-blue-500/60 dark:border-blue-500'
          : 'border-gray-100 dark:border-gray-700 hover:border-gray-200 dark:hover:border-gray-600'
      }`}
    >
      <div className="flex items-center gap-3 mb-3">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white bg-gradient-to-br ${
            ativo ? 'from-blue-500 to-indigo-600' : 'from-slate-400 to-slate-500'
          }`}
        >
          <Building2 className="w-[18px] h-[18px]" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">{nome}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{endereco || '—'}</div>
        </div>
      </div>
      <div className="flex items-baseline justify-between text-xs text-gray-500 dark:text-gray-400 mb-1.5">
        <span>
          <b className="text-lg font-bold text-gray-800 dark:text-gray-100">{agend}</b> agendados
        </span>
        <span>
          <b className="text-emerald-600 dark:text-emerald-400 font-semibold">{coletados}</b> coletados
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${barTone} transition-all duration-700`}
          style={{ width: `${Math.max(2, pct)}%` }}
        />
      </div>
    </button>
  );
};

// Linha de um agendamento no formato "premium" da referência. Clicar abre o drawer
// de detalhe (com a ação contextual ao status).
const AgendamentoRow: React.FC<{ ag: AcAgendamento; last: boolean; onClick: () => void }> = ({
  ag,
  last,
  onClick,
}) => {
  const cfg = statusCfg(ag.status);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left flex items-center gap-4 px-5 py-4 hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors ${
        last ? '' : 'border-b border-gray-100 dark:border-gray-700'
      }`}
    >
      <Avatar nome={ag.paciente_nome} gradient={cfg.avatar} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
            {ag.paciente_nome}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-gray-400" />
            {ag.local_posto || '—'}
          </span>
          {ag.paciente_telefone && (
            <span className="inline-flex items-center gap-1">
              <Phone className="w-3.5 h-3.5 text-gray-400" />
              {fmtTelefone(ag.paciente_telefone)}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-col items-end shrink-0 text-right">
        <span className="text-base font-bold text-gray-800 dark:text-gray-100 tabular-nums leading-none">
          {fmtHora(ag.data_hora)}
        </span>
        <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums mt-1">
          {fmtData(ag.data_hora)}
        </span>
      </div>
      <StatusChip status={ag.status} />
      <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" />
    </button>
  );
};

// ─── Página ───────────────────────────────────────────────────────────────────
const AgendamentosPage: React.FC = () => {
  const [postoSel, setPostoSel] = useState<string>(''); // ac_postos.id — '' = todos
  const [data, setData] = useState(''); // data específica (input type=date) — '' = nenhuma
  const [presetSel, setPresetSel] = useState<PresetData | ''>(''); // preset rápido — '' = nenhum
  const [busca, setBusca] = useState(''); // nome ou telefone
  const [statusSel, setStatusSel] = useState(''); // '' = todos os status
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [mostrarNovo, setMostrarNovo] = useState(false);
  const [detalhe, setDetalhe] = useState<AcAgendamento | null>(null);
  const [editando, setEditando] = useState<AcAgendamento | null>(null);
  const [editandoColeta, setEditandoColeta] = useState<AcAgendamento | null>(null);
  const navigate = useNavigate();

  // O posto é filtrado no cliente para que os cartões-resumo sempre reflitam o
  // total do período; a data (preset ou específica) continua filtrando no
  // servidor (janela de um ou mais dias). Preset e data específica são
  // mutuamente exclusivos — ver os handlers no filtro abaixo.
  const filtros = useMemo(() => {
    if (presetSel) {
      const { inicio, fim } = janelaDoPresetData(presetSel);
      return { dataInicio: inicio, dataFim: fim };
    }
    if (data) return { dataInicio: data, dataFim: data };
    return {};
  }, [presetSel, data]);
  const {
    agendamentos,
    loading,
    error,
    refetch,
    buscarPacientes,
    buscarDisponibilidade,
    criarAgendamentoManual,
    uploadDocumento,
  } = useAgendamentos(filtros);
  const { postos } = usePostos();
  const { user, userProfile } = useAuth();
  const canManage = hasPermission(userProfile?.permissions || [], 'canManageColetas');
  // Cancelar e editar agendamento têm permissões próprias (mais restritas que
  // operar coletas).
  const canDelete = hasPermission(userProfile?.permissions || [], 'canDeleteAgendamentos');
  const canEditar = hasPermission(userProfile?.permissions || [], 'canEditarAgendamentos');
  // Editar depois da coleta (nome do paciente + dados da coleta) é outra key.
  const canEditarColeta = hasPermission(userProfile?.permissions || [], 'canEditarColeta');
  const operadorNome = userProfile?.name || user?.email || 'Sistema';
  const { cancelarAgendamento, editarAgendamento, editarColeta } = useColetas();
  const { inputDialog, showInputDialog, hideInputDialog, handleInputDialogConfirm } = useDialog();

  // Edição local (posto/data-hora/telefone) pelo drawer. A RPC só aceita status
  // 'recebido' e recusa horário já ocupado por outro agendamento ativo.
  const handleSalvarEdicao = async (dados: {
    dataHora: string;
    postoId: string;
    telefone: string | null;
  }) => {
    if (!editando) return 'Agendamento não encontrado.';
    const erro = await editarAgendamento(editando.id, dados, operadorNome);
    if (!erro) {
      setDetalhe(null);
      setEditando(null);
      void refetch();
    }
    return erro;
  };

  // Correção de um agendamento já coletado (nome/telefone + dados da coleta).
  // Se o nome mudou e o agendamento veio do LAB-HUB, leva a correção para lá
  // (cadastro do paciente). A edição local já está salva: uma falha aqui só
  // avisa — salvar de novo repete a sincronização sem efeito colateral.
  const handleSalvarEdicaoColeta = async (dados: EdicaoColeta) => {
    if (!editandoColeta) return 'Agendamento não encontrado.';
    const ag = editandoColeta;
    const erro = await editarColeta(ag.id, dados, operadorNome);
    if (erro) return erro;

    setDetalhe(null);
    setEditandoColeta(null);
    void refetch();

    if (ag.labhub_id && dados.pacienteNome !== ag.paciente_nome) {
      const erroLabhub = await sincronizarNomePacienteLabhub(ag.id);
      if (erroLabhub) {
        window.alert(
          `A coleta foi salva no FlowLab, mas o nome não foi atualizado no LAB-HUB: ${erroLabhub}\n\n` +
            'Abra a coleta e salve de novo para tentar outra vez.',
        );
      }
    }
    return null;
  };

  // Cancelamento lógico pelo drawer. O InputDialog (motivo opcional) é a própria
  // confirmação: fechar sem confirmar resolve null e nada acontece. A RPC valida
  // o status; o horário volta a ficar disponível e o LAB-HUB não é notificado.
  const handleCancelar = async (ag: AcAgendamento) => {
    const motivo = await showInputDialog(
      'Cancelar agendamento',
      `Cancelar o agendamento de ${ag.paciente_nome}? O horário volta a ficar disponível para outros pacientes e o LAB-HUB não é notificado.`,
      {
        required: false,
        confirmText: 'Cancelar agendamento',
        cancelText: 'Voltar',
        placeholder: 'Motivo (opcional)',
      },
    );
    if (motivo === null) return; // fechou sem confirmar
    const erro = await cancelarAgendamento(ag.id, operadorNome, motivo || null);
    if (erro) {
      window.alert(`Não foi possível cancelar: ${erro}`);
      return;
    }
    setDetalhe(null);
    void refetch();
  };

  // Deep-link para o Painel de Coletas: leva o item ao modal do seu status já no
  // dia certo (?data). A rota /coletas exige canManageColetas — por isso o botão de
  // ação no drawer só aparece quando canManage é true.
  const abrirNoColetas = (ag: AcAgendamento) => {
    const dataKey = dataKeyDeIso(ag.data_hora); // YYYY-MM-DD local
    navigate(`/analises-clinicas/coletas?open=${ag.id}&data=${dataKey}`);
  };

  const postosAtivos = useMemo(() => postos.filter((p) => p.ativo), [postos]);

  // Agendados / coletados por posto (a partir do conjunto já filtrado por data).
  const statsByPosto = useMemo(() => {
    const m = new Map<string, { agend: number; coletados: number }>();
    for (const ag of agendamentos) {
      if (!ag.posto_id) continue;
      const s = m.get(ag.posto_id) ?? { agend: 0, coletados: 0 };
      s.agend += 1;
      if (ag.status === 'coletado') s.coletados += 1;
      m.set(ag.posto_id, s);
    }
    return m;
  }, [agendamentos]);

  const lista = useMemo(() => {
    const q = norm(busca).replace(/\s+/g, ''); // normalizado e sem espaços p/ subsequência
    const qDigitos = busca.replace(/\D/g, ''); // busca por telefone ignora máscara
    const filtrados = agendamentos.filter((a) => {
      if (postoSel && a.posto_id !== postoSel) return false;
      if (statusSel && a.status !== statusSel) return false;
      if (busca.trim()) {
        const nomeOk = subseq(q, norm(a.paciente_nome)); // fuzzy: acento-insensível + subsequência
        const telOk =
          qDigitos.length > 0 && (a.paciente_telefone ?? '').replace(/\D/g, '').includes(qDigitos);
        if (!nomeOk && !telOk) return false;
      }
      return true;
    });

    return ordenarAgendamentosParaLista(filtrados);
  }, [agendamentos, postoSel, statusSel, busca]);

  const temFiltro = Boolean(postoSel || data || presetSel || busca.trim() || statusSel);
  const nomePostoSel = postos.find((p) => p.id === postoSel)?.nome;
  // Painel de filtros: abre pelo botão "Filtrar" ou fica aberto enquanto há filtro
  // ativo (para o usuário sempre conseguir ver/limpar mesmo em resultado vazio).
  const filtroVisivel = mostrarFiltros || temFiltro;

  return (
    <div className="max-w-7xl mx-auto pt-4 sm:pt-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 animate-fade-in-up">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/25">
            <CalendarClock className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Agendamentos</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Mapeados por posto de coleta · recebidos via API Lab Hub
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <button
              onClick={() => setMostrarNovo(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/25 hover:scale-[1.02] transition-all"
            >
              <Plus className="w-4 h-4" />
              Criar agendamento
            </button>
          )}
          <button
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Sincronizar
          </button>
        </div>
      </div>

      {mostrarNovo && (
        <NovoAgendamentoModal
          postos={postosAtivos}
          onClose={() => setMostrarNovo(false)}
          onCreate={criarAgendamentoManual}
          onUpload={uploadDocumento}
          onBuscar={buscarPacientes}
          onDisponibilidade={buscarDisponibilidade}
        />
      )}

      {detalhe && (
        <DetalheAgendamentoModal
          ag={detalhe}
          canManage={canManage}
          onClose={() => setDetalhe(null)}
          onIrParaAcao={() => abrirNoColetas(detalhe)}
          onCancelar={
            canDelete && ['recebido', 'em_coleta', 'bloqueado'].includes(detalhe.status)
              ? () => void handleCancelar(detalhe)
              : undefined
          }
          onEditar={
            canEditar && detalhe.status === 'recebido'
              ? () => setEditando(detalhe)
              : canEditarColeta && detalhe.status === 'coletado'
                ? () => setEditandoColeta(detalhe)
                : undefined
          }
          onUpload={uploadDocumento}
        />
      )}

      {editando && (
        <EditarAgendamentoModal
          ag={editando}
          postos={postosAtivos}
          onClose={() => setEditando(null)}
          onSave={handleSalvarEdicao}
          onDisponibilidade={buscarDisponibilidade}
        />
      )}

      {editandoColeta && (
        <EditarColetaModal
          ag={editandoColeta}
          postos={postosAtivos}
          onClose={() => setEditandoColeta(null)}
          onSave={handleSalvarEdicaoColeta}
        />
      )}

      {/* Motivo do cancelamento (z-[60], acima do drawer z-50) */}
      <InputDialog
        isOpen={inputDialog.isOpen}
        title={inputDialog.title}
        message={inputDialog.message}
        placeholder={inputDialog.placeholder}
        confirmText={inputDialog.confirmText}
        cancelText={inputDialog.cancelText}
        onConfirm={handleInputDialogConfirm}
        onCancel={hideInputDialog}
        required={inputDialog.required}
      />


      {/* Cartões-resumo por posto */}
      {postosAtivos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5 animate-fade-in-up">
          {postosAtivos.map((p) => {
            const s = statsByPosto.get(p.id) ?? { agend: 0, coletados: 0 };
            return (
              <PostoCard
                key={p.id}
                nome={p.nome}
                endereco={p.endereco}
                agend={s.agend}
                coletados={s.coletados}
                ativo={postoSel === p.id}
                onClick={() => setPostoSel((cur) => (cur === p.id ? '' : p.id))}
              />
            );
          })}
        </div>
      )}

      {/* Erro */}
      {error && (
        <div className="mb-4 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
          Falha ao carregar agendamentos: {error}
        </div>
      )}

      {/* Painel da lista */}
      <div className="rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden animate-fade-in-up">
        {/* Cabeçalho do painel: contador à esquerda · botão Filtrar à direita */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 truncate">
              {nomePostoSel ? `Posto ${nomePostoSel}` : 'Todos os postos'}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">recebidos via API Lab Hub</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 tabular-nums">
              <Users className="w-4 h-4" />
              {lista.length}
            </span>
            <button
              onClick={() => setMostrarFiltros((v) => !v)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
                filtroVisivel
                  ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                  : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
              }`}
            >
              <Filter className="w-4 h-4" />
              Filtrar
            </button>
          </div>
        </div>

        {/* Linha de filtros (colapsável pelo botão Filtrar) */}
        {filtroVisivel && (
          <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/30">
            {/* Busca por nome ou telefone */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome ou telefone…"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {/* Status */}
            <select
              value={statusSel}
              onChange={(e) => setStatusSel(e.target.value)}
              className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos os status</option>
              {STATUS_OPCOES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {/* Presets de data: mais próxima → mais distante, + "Todos". Mutuamente
                exclusivo com a data específica — escolher um limpa o outro. */}
            <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-600 overflow-hidden shrink-0">
              {PRESETS_DATA.map((p) => (
                <button
                  key={p.value}
                  onClick={() => {
                    setPresetSel(p.value);
                    setData('');
                  }}
                  className={`px-3 py-2 text-sm font-medium transition-colors ${
                    presetSel === p.value
                      ? 'bg-blue-500 text-white'
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                onClick={() => {
                  setPresetSel('');
                  setData('');
                }}
                className={`px-3 py-2 text-sm font-medium border-l border-gray-200 dark:border-gray-600 transition-colors ${
                  !presetSel && !data
                    ? 'bg-blue-500 text-white'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                Todos
              </button>
            </div>
            {/* Data específica */}
            <input
              type="date"
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                setPresetSel('');
              }}
              className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500 [color-scheme:light] dark:[color-scheme:dark]"
            />
            {temFiltro && (
              <button
                onClick={() => {
                  setPostoSel('');
                  setData('');
                  setPresetSel('');
                  setBusca('');
                  setStatusSel('');
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-sm text-gray-500 hover:text-red-500 transition-colors"
              >
                <X className="w-4 h-4" />
                Limpar
              </button>
            )}
          </div>
        )}

        {/* Corpo: loading · vazio · lista */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          </div>
        ) : lista.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-4">
              <Inbox className="w-8 h-8 text-gray-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-700 dark:text-gray-300">Nenhum agendamento</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              {temFiltro ? 'Tente ajustar os filtros.' : 'Os agendamentos recebidos aparecerão aqui.'}
            </p>
          </div>
        ) : (
          // Scroll interno: o painel tem altura máxima e só a lista rola, mantendo
          // cartões-resumo, cabeçalho e filtros à vista.
          <div className="max-h-[65vh] overflow-y-auto overscroll-contain">
            {lista.map((ag, i) => (
              <AgendamentoRow
                key={ag.id}
                ag={ag}
                last={i === lista.length - 1}
                onClick={() => setDetalhe(ag)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};


export default AgendamentosPage;
