import React, { useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  ArrowLeft,
  Folder,
  LayoutGrid,
  Loader2,
  Check,
  Trash2,
} from 'lucide-react';
import Select from '../Select';
import ITResolucaoModal from './ITResolucaoModal';
import { exigeResolucao } from '../../utils/itResolucao';
import { mensagemDoErro } from '../../utils/mensagemDoErro';
import {
  camposMovimentoKanban,
  ordenarProjetosPorNome,
  sprintsDoProjeto,
  useAtualizarChamadoTI,
  useCriarProjetoTI,
  useOcultarCardKanbanTI,
  useProjetosTI,
  useSprintsTI,
  type ITRequest,
  type KanbanColumn,
} from '../../modules/ti';

// ─── Constants ────────────────────────────────────────────────────────────────

const PRESET_COLORS = [
  { hex: '#6366f1', label: 'Índigo' },
  { hex: '#8b5cf6', label: 'Violeta' },
  { hex: '#ec4899', label: 'Rosa' },
  { hex: '#ef4444', label: 'Vermelho' },
  { hex: '#f59e0b', label: 'Âmbar' },
  { hex: '#10b981', label: 'Esmeralda' },
  { hex: '#06b6d4', label: 'Ciano' },
  { hex: '#3b82f6', label: 'Azul' },
  { hex: '#64748b', label: 'Ardósia' },
];

const KANBAN_COLUMNS = [
  { value: 'backlog',     label: 'Backlog' },
  { value: 'todo',        label: 'A Fazer' },
  { value: 'in_progress', label: 'Em Andamento' },
  { value: 'review',      label: 'Revisão' },
  { value: 'done',        label: 'Concluído' },
];

// Moldura dos dropdowns do modal (Select do design system, no lugar do <select> nativo)
const SELECT_CLASS =
  'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all';

// ─── Types ────────────────────────────────────────────────────────────────────

type ModalView = 'choose' | 'create-project' | 'add-card';

interface KanbanPromoteModalProps {
  request: ITRequest;
  userId: string;
  onClose: () => void;
  onSuccess: () => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

const KanbanPromoteModal: React.FC<KanbanPromoteModalProps> = ({
  request,
  userId,
  onClose,
  onSuccess,
}) => {
  const isEditMode = !!request.project_id;

  const [view, setView] = useState<ModalView>(isEditMode ? 'add-card' : 'choose');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create project form
  const [projectName, setProjectName] = useState(request.title);
  const [projectDesc, setProjectDesc] = useState(request.description ?? '');
  const [projectColor, setProjectColor] = useState(PRESET_COLORS[0].hex);
  const [createColumn, setCreateColumn] = useState<KanbanColumn>('backlog');
  const [addToKanban, setAddToKanban] = useState(true);

  // Add/edit card form — pre-filled when editing
  const [selectedProjectId, setSelectedProjectId] = useState(request.project_id ?? '');
  const [selectedSprintId, setSelectedSprintId] = useState(request.sprint_id ?? '');
  const [cardColumn, setCardColumn] = useState<KanbanColumn>(request.kanban_status ?? 'backlog');

  // "Concluído" num chamado ainda aberto pede a resolução antes (como ao arrastar no Kanban):
  // a gravação fica guardada aqui e roda depois que o ITResolucaoModal resolve o chamado.
  const [resolvendo, setResolvendo] = useState(false);
  const gravacaoAposResolver = useRef<(() => Promise<void>) | null>(null);

  const criarProjeto = useCriarProjetoTI();
  const atualizarChamado = useAtualizarChamadoTI();
  const ocultarCard = useOcultarCardKanbanTI();
  const { data: projetosBrutos = [], isLoading: loadingProjects } = useProjetosTI({
    enabled: view === 'add-card',
  });
  const { data: sprintsBrutas = [] } = useSprintsTI({
    enabled: view === 'add-card' && Boolean(selectedProjectId),
  });

  const projects = useMemo(() => ordenarProjetosPorNome(projetosBrutos), [projetosBrutos]);
  const sprints = useMemo(
    () => sprintsDoProjeto(sprintsBrutas, selectedProjectId, 'asc'),
    [sprintsBrutas, selectedProjectId],
  );

  const handleProjectChange = (projectId: string) => {
    setSelectedProjectId(projectId);
    setSelectedSprintId('');
  };

  const executarGravacao = async (gravar: () => Promise<void>, mensagemErro: string) => {
    setSaving(true);
    setError(null);
    try {
      await gravar();
      onSuccess();
    } catch (e) {
      setError(mensagemDoErro(e, mensagemErro));
      setSaving(false);
    }
  };

  /** Grava já ou, se a coluna for "Concluído" e o chamado pedir resolução, depois do modal. */
  const gravarNaColuna = (coluna: KanbanColumn, gravar: () => Promise<void>, mensagemErro: string) => {
    if (coluna === 'done' && exigeResolucao(request)) {
      gravacaoAposResolver.current = gravar;
      setResolvendo(true);
      return;
    }
    void executarGravacao(gravar, mensagemErro);
  };

  const handleResolvido = () => {
    setResolvendo(false);
    const gravar = gravacaoAposResolver.current;
    gravacaoAposResolver.current = null;
    if (gravar) {
      void executarGravacao(gravar, 'Chamado resolvido, mas não foi possível salvar o card. Tente novamente.');
    } else {
      onSuccess();
    }
  };

  const handleCreateProject = () => {
    if (!projectName.trim()) {
      setError('Nome do projeto é obrigatório.');
      return;
    }
    const coluna = createColumn;
    const gravar = async () => {
      const project = await criarProjeto.mutateAsync({
        name: projectName,
        description: projectDesc,
        color: projectColor,
        created_by: userId,
      });

      if (addToKanban) {
        await atualizarChamado.mutateAsync({
          id: request.id,
          campos: {
            project_id: project.id,
            kanban_hidden: false,
            ...camposMovimentoKanban(coluna),
          },
        });
      }
    };

    if (addToKanban) {
      gravarNaColuna(coluna, gravar, 'Erro ao criar projeto. Tente novamente.');
    } else {
      void executarGravacao(gravar, 'Erro ao criar projeto. Tente novamente.');
    }
  };

  const handleSaveCard = () => {
    const coluna = cardColumn;
    gravarNaColuna(
      coluna,
      () =>
        atualizarChamado.mutateAsync({
          id: request.id,
          campos: {
            project_id: selectedProjectId || null,
            sprint_id: selectedSprintId || null,
            kanban_hidden: false,
            ...camposMovimentoKanban(coluna),
          },
        }),
      'Erro ao salvar. Tente novamente.',
    );
  };

  const handleRemoveFromKanban = async () => {
    setSaving(true);
    setError(null);
    try {
      await ocultarCard.mutateAsync(request.id);

      onSuccess();
    } catch (e) {
      setError(mensagemDoErro(e, 'Erro ao remover do Kanban.'));
      setSaving(false);
    }
  };

  const viewTitles: Record<ModalView, string> = {
    choose: 'Adicionar ao Kanban',
    'create-project': 'Criar Projeto',
    'add-card': isEditMode ? 'Editar no Kanban' : 'Adicionar como Card',
  };

  const showBackButton = !isEditMode && view !== 'choose';

  const panel = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[400] flex items-center justify-center p-4"
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />

      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.18 }}
        className="relative z-10 w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700"
      >
        {/* Color accent bar (sem overflow-hidden no card: os dropdowns precisam sair dele) */}
        <div className="h-1 rounded-t-2xl bg-gradient-to-r from-violet-500 to-blue-500" />

        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100 dark:border-gray-800">
          {showBackButton && (
            <button
              onClick={() => { setView('choose'); setError(null); }}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="flex-1 text-sm font-semibold text-gray-900 dark:text-white">
            {viewTitles[view]}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <AnimatePresence mode="wait">
          {view === 'choose' && (
            <motion.div
              key="choose"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.15 }}
              className="p-6 space-y-3"
            >
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                Como deseja adicionar{' '}
                <span className="font-medium text-gray-700 dark:text-gray-200">
                  "{request.title}"
                </span>{' '}
                ao Kanban?
              </p>

              <button
                onClick={() => setView('create-project')}
                className="w-full flex items-start gap-4 p-4 rounded-xl border-2 border-gray-200 dark:border-gray-700 hover:border-violet-400 dark:hover:border-violet-500 hover:bg-violet-50 dark:hover:bg-violet-900/20 transition-all group text-left"
              >
                <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center flex-shrink-0 group-hover:bg-violet-200 dark:group-hover:bg-violet-900/60 transition-colors">
                  <Folder className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">Criar Projeto</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Cria um novo projeto com os dados desta solicitação
                  </p>
                </div>
              </button>

              <button
                onClick={() => setView('add-card')}
                className="w-full flex items-start gap-4 p-4 rounded-xl border-2 border-gray-200 dark:border-gray-700 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-all group text-left"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center flex-shrink-0 group-hover:bg-blue-200 dark:group-hover:bg-blue-900/60 transition-colors">
                  <LayoutGrid className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">Adicionar como Card</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Adiciona ao Kanban, com projeto e sprint opcionais
                  </p>
                </div>
              </button>
            </motion.div>
          )}

          {view === 'create-project' && (
            <motion.div
              key="create-project"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.15 }}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Nome do projeto <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all"
                  placeholder="Nome do projeto"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Descrição
                </label>
                <textarea
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  rows={5}
                  className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all resize-none"
                  placeholder="Descrição opcional"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Cor
                </label>
                <div className="flex flex-wrap gap-2">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => setProjectColor(c.hex)}
                      className="w-7 h-7 rounded-lg transition-transform hover:scale-110 flex items-center justify-center"
                      style={{ backgroundColor: c.hex }}
                    >
                      {projectColor === c.hex && (
                        <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="kanban-promote-coluna-inicial" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Coluna inicial
                </label>
                <Select
                  id="kanban-promote-coluna-inicial"
                  value={createColumn}
                  onChange={(v) => setCreateColumn(v as KanbanColumn)}
                  options={KANBAN_COLUMNS}
                  controlClass={SELECT_CLASS}
                  tone="vidro"
                />
              </div>

              {/* Add to Kanban toggle */}
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={addToKanban}
                  onChange={(e) => setAddToKanban(e.target.checked)}
                  className="w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-violet-600 focus:ring-violet-500 cursor-pointer"
                />
                <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                  Adicionar esta solicitação ao Kanban agora
                </span>
              </label>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => { setView('choose'); setError(null); }}
                  disabled={saving}
                  className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleCreateProject}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-violet-600 hover:bg-violet-700 rounded-xl transition-colors disabled:opacity-70"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Folder className="w-4 h-4" />}
                  Criar Projeto
                </button>
              </div>
            </motion.div>
          )}

          {view === 'add-card' && (
            <motion.div
              key="add-card"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.15 }}
              className="p-6 space-y-4"
            >
              {/* Project select */}
              <div>
                <label htmlFor="kanban-promote-projeto" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Projeto <span className="text-gray-400 font-normal">(opcional)</span>
                </label>
                {loadingProjects ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-gray-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando projetos…
                  </div>
                ) : (
                  <Select
                    id="kanban-promote-projeto"
                    value={selectedProjectId}
                    onChange={handleProjectChange}
                    options={[
                      { value: '', label: 'Sem projeto' },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    controlClass={SELECT_CLASS}
                    tone="vidro"
                    searchable={projects.length > 8}
                    searchPlaceholder="Buscar projeto…"
                  />
                )}
              </div>

              {/* Sprint select */}
              {selectedProjectId && (
                <div>
                  <label htmlFor="kanban-promote-sprint" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                    Sprint <span className="text-gray-400 font-normal">(opcional)</span>
                  </label>
                  <Select
                    id="kanban-promote-sprint"
                    value={selectedSprintId}
                    onChange={setSelectedSprintId}
                    options={[
                      { value: '', label: 'Nenhuma sprint' },
                      ...sprints.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    controlClass={SELECT_CLASS}
                    tone="vidro"
                  />
                </div>
              )}

              {/* Column */}
              <div>
                <label htmlFor="kanban-promote-coluna" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Coluna
                </label>
                <Select
                  id="kanban-promote-coluna"
                  value={cardColumn}
                  onChange={(v) => setCardColumn(v as KanbanColumn)}
                  options={KANBAN_COLUMNS}
                  controlClass={SELECT_CLASS}
                  tone="vidro"
                />
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <div className="flex items-center justify-between pt-1">
                {/* Remove from kanban — only when editing */}
                {isEditMode && !request.kanban_hidden ? (
                  <button
                    onClick={handleRemoveFromKanban}
                    disabled={saving}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover do Kanban
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex gap-2">
                  <button
                    onClick={isEditMode ? onClose : () => { setView('choose'); setError(null); }}
                    disabled={saving}
                    className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 transition-colors disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleSaveCard}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors disabled:opacity-70"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <LayoutGrid className="w-4 h-4" />}
                    {isEditMode ? 'Salvar' : 'Adicionar'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );

  return (
    <>
      {ReactDOM.createPortal(<AnimatePresence>{panel}</AnimatePresence>, document.body)}
      <ITResolucaoModal
        chamado={resolvendo ? request : null}
        concluirCard
        onClose={() => {
          gravacaoAposResolver.current = null;
          setResolvendo(false);
        }}
        onResolvido={handleResolvido}
      />
    </>
  );
};

export default KanbanPromoteModal;
