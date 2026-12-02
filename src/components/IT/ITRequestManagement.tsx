import React, { useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import {
  Headphones,
  Plus,
  Search,
  X,
  Code,
  Wrench,
  Clock,
  CheckCircle2,
  XCircle,
  User,
  Loader2,
  Calendar,
  UserCheck,
  Lightbulb,
  UploadCloud,
  FileText,
  Send,
  MessageSquare,
  Lock,
  UserPlus,
  AlertTriangle,
  Download,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useNotification } from '../../hooks/useNotification';
import { hasPermission } from '../../utils/permissions';
import { supabase } from '../../lib/supabase';
import { descartarAnexosIT, enviarAnexosIT } from '../../lib/itStorage';
import Notification from '../Notification';
import Select from '../Select';
import MultiSelect from '../MultiSelect';
import KanbanPromoteModal from './KanbanPromoteModal';
import ModelosResposta from './ModelosResposta';
import SLABadge from './SLABadge';
import OrigemChamadoBadge from './OrigemChamadoBadge';
import ITRequestsDashboard from './ITRequestsDashboard';
import ITResolucaoModal, { type ResultadoResolucao } from './ITResolucaoModal';
import { AnexosPendentes, BotaoAnexar, ListaAnexos } from './ITAnexos';
import { useNotificationCenter } from '../../hooks/useNotificationCenter';
import { IT_REQUESTS_PATH } from '../../utils/itRequestLink';
import type { ITRequestNavState, ITRequestTab } from '../../utils/itRequestLink';
import { juntarAnexos, lerAnexos, nomearCapturasColadas, type AnexoIT } from '../../utils/itAnexos';
import { formatCPF, normalizeCPF } from '../../utils/cpf';
import { calcularAtribuicao, opcoesResponsavel, type PessoaTI } from '../../utils/itAtribuicao';
import { juntarNoTexto } from '../../utils/itModelosResposta';
import { DepartmentLabels } from '../../types';
import {
  NOVO_COLABORADOR_TYPE,
  NOVO_COLABORADOR_VAZIO,
  montarDescricaoNovoColaborador,
  montarTituloNovoColaborador,
  validarNovoColaborador,
  type NovoColaboradorErros,
  type NovoColaboradorForm,
} from '../../utils/itNovoColaborador';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

type ITRequestType = 'suporte' | 'desenvolvimento' | 'consultoria' | 'novo_colaborador';

interface ITRequest {
  id: string;
  codigo: string;
  title: string;
  description: string | null;
  request_type: ITRequestType;
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: 'pending' | 'in_progress' | 'resolved' | 'cancelled';
  kanban_status: 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
  kanban_hidden: boolean;
  is_internal?: boolean;
  /** null = aberto pela tela; 'lab-brain' = aberto pela integração do LAB-BRAIN. */
  origem?: string | null;
  project_id?: string | null;
  sprint_id?: string | null;
  requested_by: string;
  assigned_to: string[];
  created_at: string;
  updated_at: string;
  last_status_email_at?: string | null;
  resolution?: string | null;
  resolved_at?: string | null;
  attachments?: { url: string; name: string; size: number }[];
  requester_name?: string;
  requester_email?: string;
  assignee_names?: string[];
}

/** Mensagem da conversa; 'resolution' é o texto gravado ao resolver o chamado. */
interface ComentarioChamado {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  kind: 'comment' | 'resolution';
  attachments: AnexoIT[];
  author_name?: string;
}

type LinhaComentario = Omit<ComentarioChamado, 'kind' | 'attachments' | 'author_name'> & {
  kind?: string | null;
  attachments?: unknown;
  author?: { name: string } | null;
};

type LinhaChamado = ITRequest & { requester?: { name: string; email: string } | null };

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

const PRIORITY_CONFIG: Record<string, { label: string; badge: string; dot: string; pill: string; pillActive: string }> = {
  low:      { label: 'Baixa',   badge: 'bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300',       dot: 'bg-gray-400',  pill: 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/60', pillActive: 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 ring-1 ring-gray-300 dark:ring-gray-600' },
  medium:   { label: 'Média',   badge: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',       dot: 'bg-blue-500',  pill: 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20',  pillActive: 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200 ring-1 ring-blue-300 dark:ring-blue-700' },
  high:     { label: 'Alta',    badge: 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300', dot: 'bg-orange-500', pill: 'text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20', pillActive: 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-200 ring-1 ring-orange-300 dark:ring-orange-700' },
  critical: { label: 'Crítica', badge: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300',           dot: 'bg-red-500',   pill: 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20',      pillActive: 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-200 ring-1 ring-red-300 dark:ring-red-700' },
};

const STATUS_CONFIG: Record<string, { label: string; badge: string; icon: React.ComponentType<{ className?: string }> }> = {
  pending:     { label: 'Pendente',      badge: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',     icon: Clock },
  in_progress: { label: 'Em Andamento',  badge: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',         icon: Loader2 },
  resolved:    { label: 'Resolvido',     badge: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300', icon: CheckCircle2 },
  cancelled:   { label: 'Cancelado',     badge: 'bg-gray-100 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400',         icon: XCircle },
};

const STATUS_OPTIONS = Object.entries(STATUS_CONFIG).map(([value, conf]) => ({ value, label: conf.label }));

const TYPE_CONFIG: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; color: string; bg: string; ring: string }> = {
  suporte:        { label: 'Suporte',        icon: Wrench,    color: 'text-orange-600 dark:text-orange-400',    bg: 'bg-orange-100 dark:bg-orange-900/30',    ring: 'ring-orange-500' },
  desenvolvimento: { label: 'Desenvolvimento', icon: Code,      color: 'text-violet-600 dark:text-violet-400',   bg: 'bg-violet-100 dark:bg-violet-900/30',   ring: 'ring-violet-500' },
  consultoria:     { label: 'Consultoria',    icon: Lightbulb, color: 'text-teal-600 dark:text-teal-400',     bg: 'bg-teal-100 dark:bg-teal-900/30',     ring: 'ring-teal-500' },
  novo_colaborador: { label: 'Novo colaborador', icon: UserPlus, color: 'text-sky-600 dark:text-sky-400',      bg: 'bg-sky-100 dark:bg-sky-900/30',       ring: 'ring-sky-500' },
};

const STATUS_FILTER_ITEMS: [string, string][] = [
  ['all', 'Todos'],
  ['pending', 'Pendente'],
  ['in_progress', 'Em andamento'],
  ['resolved', 'Resolvido'],
  ['cancelled', 'Cancelado'],
];

const TYPE_FILTER_ITEMS: [string, string][] = [
  ['all', 'Todos'],
  ['suporte', 'Suporte'],
  ['desenvolvimento', 'Dev'],
  ['consultoria', 'Consultoria'],
  ['novo_colaborador', 'Novo colaborador'],
];

const SETOR_OPTIONS = [
  ...Object.entries(DepartmentLabels).map(([value, label]) => ({ value, label })),
  { value: 'OUTRO', label: 'Outro', separatorBefore: true },
];

// Vidro dos cartões, igual ao Hub de Aplicações
const GLASS = 'bg-white/60 dark:bg-slate-900/60 backdrop-blur-2xl border border-white/50 dark:border-slate-700/50';

const SEGMENTED = 'bg-slate-200/50 dark:bg-slate-800/50 backdrop-blur-md p-1 rounded-xl shadow-inner border border-white/20 dark:border-slate-700/30 flex gap-0.5';
const segmentedItem = (ativo: boolean) =>
  `px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-all duration-200 ${
    ativo
      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10'
      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
  }`;

const formatarDataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// ═══════════════════════════════════════════════════════════════════════════════
// SUB-COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

const FIELD_CLASS =
  'w-full bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-violet-500/10 focus:border-violet-500 transition-all duration-200';

const FieldError: React.FC<{ message?: string }> = ({ message }) =>
  message ? <p className="text-xs text-red-600 dark:text-red-400 mt-1">{message}</p> : null;

const NovoColaboradorFields: React.FC<{
  value: NovoColaboradorForm;
  erros: NovoColaboradorErros;
  cpfJaCadastrado: boolean;
  onChange: <K extends keyof NovoColaboradorForm>(key: K, value: NovoColaboradorForm[K]) => void;
}> = ({ value, erros, cpfJaCadastrado, onChange }) => {
  const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5';
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Nome completo *</label>
          <input
            type="text"
            value={value.nomeCompleto}
            onChange={(e) => onChange('nomeCompleto', e.target.value)}
            className={FIELD_CLASS}
            placeholder="Como no documento oficial"
          />
          <FieldError message={erros.nomeCompleto} />
        </div>

        <div>
          <label className={labelClass}>E-mail de contato *</label>
          <input
            type="email"
            value={value.emailContato}
            onChange={(e) => onChange('emailContato', e.target.value)}
            className={FIELD_CLASS}
            placeholder="Pessoal, para receber os acessos"
          />
          <FieldError message={erros.emailContato} />
        </div>

        <div>
          <label className={labelClass}>CPF *</label>
          <input
            type="text"
            inputMode="numeric"
            value={value.cpf}
            onChange={(e) => onChange('cpf', formatCPF(e.target.value))}
            className={FIELD_CLASS}
            placeholder="000.000.000-00"
          />
          <FieldError message={erros.cpf} />
          {!erros.cpf && cpfJaCadastrado && (
            <p className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 mt-1">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              Este CPF já possui conta no FlowLab.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="novo-colaborador-setor" className={labelClass}>Setor / departamento *</label>
          <Select
            id="novo-colaborador-setor"
            value={value.setor}
            onChange={(v) => onChange('setor', v as NovoColaboradorForm['setor'])}
            options={SETOR_OPTIONS}
            placeholder="Selecione…"
            controlClass={FIELD_CLASS}
            tone="vidro"
            searchable
            searchPlaceholder="Buscar setor…"
          />
          <FieldError message={erros.setor} />
          {value.setor === 'OUTRO' && (
            <>
              <input
                type="text"
                value={value.setorOutro}
                onChange={(e) => onChange('setorOutro', e.target.value)}
                className={`${FIELD_CLASS} mt-2`}
                placeholder="Nome do setor"
              />
              <FieldError message={erros.setorOutro} />
            </>
          )}
        </div>

        <div className="md:col-span-2">
          <label className={labelClass}>Cargo / função *</label>
          <input
            type="text"
            value={value.cargo}
            onChange={(e) => onChange('cargo', e.target.value)}
            className={FIELD_CLASS}
            placeholder="Usado nos cadastros"
          />
          <FieldError message={erros.cargo} />
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="novo-colaborador-modelo-aplis" className={labelClass}>Copiar as permissões do apLIS de *</label>
          <input
            id="novo-colaborador-modelo-aplis"
            type="text"
            value={value.modeloAplis}
            onChange={(e) => onChange('modeloAplis', e.target.value)}
            className={FIELD_CLASS}
            placeholder="Nome de quem já tem o acesso que ele vai precisar"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            A TI copia para o novo colaborador o acesso dessa pessoa no apLIS.
          </p>
          <FieldError message={erros.modeloAplis} />
        </div>

        <div>
          <label htmlFor="novo-colaborador-ressalvas-aplis" className={labelClass}>
            Ressalvas no apLIS <span className="font-normal text-slate-400 dark:text-slate-500">(opcional)</span>
          </label>
          <textarea
            id="novo-colaborador-ressalvas-aplis"
            value={value.ressalvasAplis}
            onChange={(e) => onChange('ressalvasAplis', e.target.value)}
            rows={2}
            className={`${FIELD_CLASS} resize-none`}
            placeholder="Ex.: não dar a permissão de liberar laudo; dar também acesso ao Faturamento"
          />
        </div>
      </div>

      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value.caixaEmailPropria}
          onChange={(e) => onChange('caixaEmailPropria', e.target.checked)}
          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
        />
        <span className="text-sm text-slate-700 dark:text-slate-300">
          Precisa de caixa de e-mail própria?
          <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Se não, a TI cria um alias do e-mail do setor.
          </span>
        </span>
      </label>
    </div>
  );
};

/** Cartão verde da resolução — na conversa e no topo dos detalhes. */
const CartaoResolucao: React.FC<{
  texto: string;
  anexos?: AnexoIT[];
  autor?: string;
  quando?: string | null;
}> = ({ texto, anexos = [], autor, quando }) => (
  <div className="relative overflow-hidden rounded-2xl border border-emerald-200/80 dark:border-emerald-800/50 bg-gradient-to-br from-emerald-50/90 via-white/70 to-white/40 dark:from-emerald-900/25 dark:via-slate-900/40 dark:to-slate-900/20 p-4 sm:p-5 shadow-sm">
    <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full blur-2xl opacity-20 bg-emerald-500 pointer-events-none" />
    <div className="relative flex flex-wrap items-center gap-x-2 gap-y-1 mb-2.5">
      <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500 to-green-600 flex items-center justify-center shadow-md shadow-emerald-500/30">
        <CheckCircle2 className="w-4 h-4 text-white" />
      </div>
      <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Resolução</span>
      {(autor || quando) && (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {[autor, quando ? formatarDataHora(quando) : null].filter(Boolean).join(' · ')}
        </span>
      )}
    </div>
    <p className="relative text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">{texto}</p>
    <ListaAnexos anexos={anexos} className="relative mt-3" />
  </div>
);

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

const ITRequestManagement: React.FC = () => {
  const { userProfile } = useAuth();
  const { notification, showSuccess, showError, hideNotification } = useNotification();
  const userId = userProfile?.id || '';
  const { sendNotification } = useNotificationCenter(userId);
  const userPermissions = userProfile?.permissions || [];

  // ─── Permission layer ───────────────────────────────────────────────────────
  const isITManager =
    userProfile?.roleName === 'Desenvolvedor' ||
    hasPermission(userPermissions, 'canManageIT');

  // Prazo (SLA) é controle interno da TI: quem vê é só quem tem a permissão
  // 'Gerenciar TI' no custom_role — sem atalho pelo nome do cargo.
  const canViewSla = hasPermission(userPermissions, 'canManageIT');

  // ─── State ──────────────────────────────────────────────────────────────────
  const [requests, setRequests] = useState<ITRequest[]>([]);
  // Equipe de TI (department = 'TI', sem removidos nem desativados) e o nome de todos os usuários,
  // para a lista "Atribuir" e para mostrar quem já é responsável.
  const [equipeTI, setEquipeTI] = useState<PessoaTI[]>([]);
  const [nomesUsuarios, setNomesUsuarios] = useState<Record<string, string>>({});
  // Gravações de responsáveis, uma de cada vez por chamado: marcar duas pessoas seguidas não pode
  // deixar a primeira gravação chegar depois da segunda e desfazê-la.
  const filaAtribuicao = useRef(new Map<string, Promise<void>>());
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [selectedRequest, setSelectedRequest] = useState<ITRequest | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'chat'>('details');
  // Chamado com o modal "Resolver chamado" aberto
  const [resolvendo, setResolvendo] = useState<ITRequest | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // ─── Chamado a abrir automaticamente ────────────────────────────────────────
  // Vem do sino (state do react-router, com o código do chamado) ou do botão de
  // um email (?open=<id> na URL). Guarda o identificador até a lista carregar.
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  const pendingTabRef = useRef<ITRequestTab | null>(null);

  const [kanbanModalReq, setKanbanModalReq] = useState<{
    id: string; title: string; description: string | null;
    project_id?: string | null; sprint_id?: string | null;
    kanban_status: string; kanban_hidden: boolean;
  } | null>(null);

  // ─── Chat state ──────────────────────────────────────────────────────────────
  const [comments, setComments] = useState<ComentarioChamado[]>([]);
  const [commentText, setCommentText] = useState('');
  const [anexosMensagem, setAnexosMensagem] = useState<File[]>([]);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [arrastandoNoChat, setArrastandoNoChat] = useState(false);
  const commentsEndRef = useRef<HTMLDivElement>(null);

  // Abriu outro chamado: aba 'details' (exceto deep-link com ?tab=chat, consumido
  // uma única vez), rascunho limpo e a conversa recarregada — os detalhes também
  // mostram a resolução com os anexos dela.
  useEffect(() => {
    if (!selectedRequest) return;
    setActiveTab(pendingTabRef.current ?? 'details');
    pendingTabRef.current = null;
    setComments([]);
    setCommentText('');
    setAnexosMensagem([]);
    fetchComments(selectedRequest.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRequest?.id]);

  // Ao voltar para a conversa, busca as mensagens novas
  useEffect(() => {
    if (selectedRequest && activeTab === 'chat') fetchComments(selectedRequest.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Auto-scroll to newest message (only when chat tab is visible)
  useEffect(() => {
    if (activeTab === 'chat' && commentsEndRef.current) {
      commentsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [comments, activeTab]);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    request_type: 'suporte' as ITRequestType,
    priority: 'medium' as 'low' | 'medium' | 'high' | 'critical',
  });

  // ─── Novo colaborador ────────────────────────────────────────────────────────
  // Esse tipo troca título + descrição por campos estruturados, que viram o
  // título e a descrição no envio (ver utils/itNovoColaborador).
  const isNovoColaborador = formData.request_type === NOVO_COLABORADOR_TYPE;
  const [novoColab, setNovoColab] = useState<NovoColaboradorForm>(NOVO_COLABORADOR_VAZIO);
  const [novoColabErros, setNovoColabErros] = useState<NovoColaboradorErros>({});
  const [cpfJaCadastrado, setCpfJaCadastrado] = useState(false);

  const setNovoColabField = <K extends keyof NovoColaboradorForm>(key: K, value: NovoColaboradorForm[K]) => {
    setNovoColab((p) => ({ ...p, [key]: value }));
    setNovoColabErros((p) => ({ ...p, [key]: undefined }));
  };

  // Aviso (não bloqueia): o CPF já tem conta no FlowLab — pode ser recontratação
  // ou pedido só de apLIS/e-mail.
  useEffect(() => {
    const digits = normalizeCPF(novoColab.cpf);
    if (!isNovoColaborador || digits.length !== 11) {
      setCpfJaCadastrado(false);
      return;
    }
    let cancelled = false;
    supabase.rpc('cpf_ja_cadastrado', { p_cpf: digits }).then(({ data }) => {
      if (!cancelled) setCpfJaCadastrado(data === true);
    });
    return () => { cancelled = true; };
  }, [novoColab.cpf, isNovoColaborador]);

  // ─── Attachment state ────────────────────────────────────────────────────────
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentPreviews, setAttachmentPreviews] = useState<(string | null)[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── Dynamic description placeholder ────────────────────────────────────────
  const descriptionPlaceholder = useMemo(() => {
    if (formData.request_type === 'suporte')
      return 'Por favor, detalhe:\n1. O que você estava tentando fazer?\n2. O que aconteceu (mensagens de erro)?\n3. Como podemos reproduzir o problema?';
    if (formData.request_type === 'desenvolvimento')
      return 'Descreva a necessidade:\n1. Qual o objetivo desta nova ferramenta/funcionalidade?\n2. Quem será o usuário principal?\n3. Qual o resultado esperado?';
    return 'Como podemos ajudar? Forneça o máximo de contexto possível sobre a sua dúvida ou problema de negócio.';
  }, [formData.request_type]);

  // ─── Attachment handlers ─────────────────────────────────────────────────────
  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    const maxSize = 10 * 1024 * 1024;
    const validFiles: File[] = [];

    for (const file of files) {
      if (!allowedTypes.includes(file.type)) {
        showError('Tipo de arquivo inválido. Apenas PDF, PNG e JPEG são permitidos.');
        continue;
      }
      if (file.size > maxSize) {
        showError(`"${file.name}" excede o limite de 10MB.`);
        continue;
      }
      validFiles.push(file);
    }

    if (!validFiles.length) return;

    setAttachments((prev) => [...prev, ...validFiles]);
    validFiles.forEach((file) => {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => setAttachmentPreviews((prev) => [...prev, reader.result as string]);
        reader.readAsDataURL(file);
      } else {
        setAttachmentPreviews((prev) => [...prev, null]);
      }
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
    setAttachmentPreviews((prev) => prev.filter((_, i) => i !== index));
  };

  // ─── Fetch ──────────────────────────────────────────────────────────────────
  const fetchRequests = async () => {
    try {
      const [usersResult] = await Promise.all([
        supabase.from('user_profiles').select('id, name, department, disabled_at, deleted_at'),
      ]);
      const usuarios = (usersResult.data || []) as {
        id: string;
        name: string;
        department?: string | null;
        disabled_at?: string | null;
        deleted_at?: string | null;
      }[];
      const usersMap = Object.fromEntries(usuarios.map((u) => [u.id, u.name]));
      setNomesUsuarios(usersMap);
      setEquipeTI(
        usuarios
          .filter((u) => u.department === 'TI' && !u.disabled_at && !u.deleted_at)
          .map((u) => ({ id: u.id, name: u.name })),
      );

      let query = supabase
        .from('it_requests')
        .select('*, requester:user_profiles!requested_by(name, email)')
        .eq('is_internal', false)
        .order('created_at', { ascending: false });

      // Non-managers see only their own requests
      if (!isITManager) {
        query = query.eq('requested_by', userId);
      }

      const { data, error } = await query;
      if (error) throw error;

      const formatted: ITRequest[] = ((data || []) as LinhaChamado[]).map((r) => ({
        ...r,
        requester_name: r.requester?.name,
        requester_email: r.requester?.email,
        assignee_names: (r.assigned_to || []).map((id: string) => usersMap[id]).filter(Boolean),
      }));

      setRequests(formatted);
    } catch (error) {
      console.error('Erro ao carregar chamados:', error);
      showError('Erro ao carregar chamados de TI.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userId) fetchRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isITManager]);

  // ─── Abertura automática de um chamado ──────────────────────────────────────
  // 1) Captura o alvo a cada navegação (location.key muda mesmo quando o sino é
  //    clicado já estando nesta página, o que remonta nada mas precisa reabrir).
  useEffect(() => {
    const navState = location.state as ITRequestNavState | null;
    const target = navState?.itTicketCode ?? searchParams.get('open');
    if (!target) return;
    pendingTabRef.current =
      navState?.itTab === 'chat' || searchParams.get('tab') === 'chat' ? 'chat' : null;
    setPendingOpen(target);
  }, [location.key, location.state, searchParams]);

  // 2) Quando a lista termina de carregar, abre o modal do chamado — casando por
  //    código (sino) ou id (email) — e apaga o alvo do histórico, para que voltar
  //    ou recarregar a página não reabra o modal sozinho.
  useEffect(() => {
    if (!pendingOpen || loading) return;
    const req = requests.find((r) => r.id === pendingOpen || r.codigo === pendingOpen);
    if (req) setSelectedRequest(req);
    setPendingOpen(null);

    if (searchParams.has('open') || searchParams.has('tab')) {
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      next.delete('tab');
      setSearchParams(next, { replace: true });
    } else if (location.state) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [pendingOpen, loading, requests, searchParams, setSearchParams, location.state, location.pathname, navigate]);

  // ─── Filtered list ──────────────────────────────────────────────────────────
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        r.codigo.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        (r.requester_name || '').toLowerCase().includes(q);
      const matchesStatus = filterStatus === 'all' || r.status === filterStatus;
      const matchesType = filterType === 'all' || r.request_type === filterType;
      return matchesSearch && matchesStatus && matchesType;
    });
  }, [requests, searchQuery, filterStatus, filterType]);

  // Clique num cartão do painel: filtra a lista e rola até ela
  const filtrarPeloPainel = (status: string) => {
    setFilterStatus(status);
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ─── Create request ─────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let title = formData.title.trim();
    let description: string | null = formData.description.trim() || null;
    if (isNovoColaborador) {
      const erros = validarNovoColaborador(novoColab);
      setNovoColabErros(erros);
      if (Object.keys(erros).length) return;
      title = montarTituloNovoColaborador(novoColab);
      description = montarDescricaoNovoColaborador(novoColab);
    }
    if (!title) return;
    setIsSubmitting(true);

    try {
      // 1. Upload attachments to storage first
      const uploadedAttachments: { url: string; name: string; size: number }[] = [];

      for (const file of attachments) {
        const timestamp = Date.now();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const filePath = `${userId}/${timestamp}_${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from('it-attachments')
          .upload(filePath, file, { cacheControl: '3600', upsert: false });

        if (uploadError) throw uploadError;

        const { data: urlData } = supabase.storage
          .from('it-attachments')
          .getPublicUrl(filePath);

        uploadedAttachments.push({
          url: urlData.publicUrl,
          name: file.name,
          size: file.size,
        });
      }

      // 2. Insert the request record with attachments
      const { error } = await supabase.from('it_requests').insert({
        title,
        description,
        request_type: formData.request_type,
        priority: formData.priority,
        requested_by: userId,
        attachments: uploadedAttachments,
        kanban_hidden: true,
      });

      if (error) throw error;

      showSuccess('Chamado criado com sucesso!');
      setFormData({ title: '', description: '', request_type: 'suporte', priority: 'medium' });
      setNovoColab(NOVO_COLABORADOR_VAZIO);
      setNovoColabErros({});
      setAttachments([]);
      setAttachmentPreviews([]);
      setShowForm(false);
      await fetchRequests();
    } catch (error) {
      console.error('Erro ao criar chamado:', error);
      showError('Erro ao criar chamado. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Fetch comments ────────────────────────────────────────────────────────
  async function fetchComments(requestId: string) {
    const { data } = await supabase
      .from('it_task_comments')
      .select('*, author:user_profiles!user_id(name)')
      .eq('task_id', requestId)
      .order('created_at', { ascending: true });
    setComments(
      ((data || []) as LinhaComentario[]).map((c) => ({
        id: c.id,
        user_id: c.user_id,
        content: c.content ?? '',
        created_at: c.created_at,
        kind: c.kind === 'resolution' ? 'resolution' : 'comment',
        attachments: lerAnexos(c.attachments),
        author_name: c.author?.name,
      }))
    );
  }

  // ─── Anexos da mensagem ────────────────────────────────────────────────────
  const adicionarAnexosMensagem = (novos: File[]) => {
    const { arquivos, erros } = juntarAnexos(anexosMensagem, novos);
    setAnexosMensagem(arquivos);
    if (erros.length) showError(erros[0]);
  };

  // ─── Submit comment ────────────────────────────────────────────────────────
  const handleCommentSubmit = async () => {
    const text = commentText.trim();
    if ((!text && !anexosMensagem.length) || !userId || !selectedRequest) return;
    setIsSubmittingComment(true);
    let enviados: AnexoIT[] = [];
    try {
      enviados = await enviarAnexosIT(anexosMensagem, userId, selectedRequest.id);
      const { error } = await supabase.from('it_task_comments').insert({
        task_id: selectedRequest.id,
        user_id: userId,
        content: text,
        attachments: enviados,
      });
      if (error) throw error;
      setCommentText('');
      setAnexosMensagem([]);
      await fetchComments(selectedRequest.id);
    } catch (error) {
      await descartarAnexosIT(enviados);
      console.error('Erro ao enviar mensagem:', error);
      showError(error instanceof Error ? error.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  // ─── Status update (IT managers only) ───────────────────────────────────────
  // "Resolvido" abre o modal de resolução (texto obrigatório + anexos); os demais
  // status mudam direto e geram só a notificação in-app.
  const handleStatusChange = async (requestId: string, newStatus: string) => {
    if (!isITManager) return;
    const req = requests.find((r) => r.id === requestId);
    if (!req || newStatus === req.status) return;
    if (newStatus === 'resolved') {
      setResolvendo(req);
      return;
    }
    try {
      const { error } = await supabase
        .from('it_requests')
        .update({ status: newStatus })
        .eq('id', requestId);

      if (error) throw error;
      showSuccess('Status atualizado!');

      try {
        await sendNotification({
          userId: req.requested_by,
          title: 'Status do chamado atualizado',
          content: `O status do chamado ${req.codigo} mudou para ${STATUS_CONFIG[newStatus]?.label ?? newStatus}.`,
          module: 'IT',
          type: newStatus === 'cancelled' ? 'warning' : 'info',
          link: IT_REQUESTS_PATH,
        });
      } catch (notifyErr) {
        console.error('Erro ao notificar solicitante sobre mudança de status:', notifyErr);
      }

      await fetchRequests();
      // Reaberto: o banco limpa a resolução; o modal aberto acompanha
      setSelectedRequest((prev) =>
        prev && prev.id === requestId
          ? { ...prev, status: newStatus as ITRequest['status'], ...(prev.status === 'resolved' ? { resolution: null, resolved_at: null } : {}) }
          : prev
      );
    } catch (error) {
      console.error('Erro ao atualizar status:', error);
      showError(error instanceof Error && error.message ? error.message : 'Erro ao atualizar status.');
    }
  };

  const handleResolvido = (resultado: ResultadoResolucao) => {
    if (!resolvendo) return;
    const { id, codigo } = resolvendo;
    const patch: Partial<ITRequest> = {
      status: 'resolved',
      resolution: resultado.resolution,
      resolved_at: resultado.resolved_at,
      ...(resultado.last_status_email_at ? { last_status_email_at: resultado.last_status_email_at } : {}),
    };
    setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setSelectedRequest((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
    if (selectedRequest?.id === id) fetchComments(id);
    setResolvendo(null);
    showSuccess(`Chamado ${codigo} resolvido!`);
  };

  // ─── Assign (IT managers only) ──────────────────────────────────────────────
  // Marca ou desmarca responsáveis (it_requests.assigned_to, vários por chamado, como no Kanban).
  // A tela muda na hora e a gravação vem em seguida, uma por vez por chamado; se falhar, volta
  // ao que o banco tem. Quem entra como responsável (e não é quem atribuiu) recebe um aviso.
  const handleAtribuir = (requestId: string, novos: string[]) => {
    if (!isITManager) return;
    const req = requests.find((r) => r.id === requestId);
    if (!req) return;
    const atuais = req.assigned_to || [];
    const { adicionados, removidos, novoStatus } = calcularAtribuicao(atuais, novos, req.status, userId);
    if (!adicionados.length && !removidos.length) return;

    const aplicar = (patch: Partial<ITRequest>) => {
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...r, ...patch } : r)));
      setSelectedRequest((prev) => (prev && prev.id === requestId ? { ...prev, ...patch } : prev));
    };
    const antes: Partial<ITRequest> = {
      assigned_to: atuais,
      assignee_names: req.assignee_names,
      status: req.status,
    };
    aplicar({
      assigned_to: novos,
      assignee_names: novos.map((id) => nomesUsuarios[id]).filter(Boolean),
      ...(novoStatus ? { status: novoStatus } : {}),
    });

    const gravar = async () => {
      try {
        const { data, error } = await supabase
          .from('it_requests')
          .update({ assigned_to: novos, ...(novoStatus ? { status: novoStatus } : {}) })
          .eq('id', requestId)
          .select('id');
        if (error) throw error;
        // O RLS não dá erro quando recusa a gravação: só não altera nenhuma linha.
        if (!data?.length) throw new Error('Sem permissão para atribuir este chamado.');
      } catch (error) {
        console.error('Erro ao atribuir chamado:', error);
        showError('Não foi possível atribuir o chamado.');
        aplicar(antes);
        await fetchRequests();
        return;
      }
      for (const id of adicionados.filter((id) => id !== userId)) {
        try {
          await sendNotification({
            userId: id,
            title: 'Chamado atribuído a você',
            content: `O chamado ${req.codigo} foi atribuído a você: ${req.title}`,
            module: 'IT',
            type: 'info',
            link: IT_REQUESTS_PATH,
          });
        } catch (notifyErr) {
          console.error('Erro ao avisar o responsável do chamado:', notifyErr);
        }
      }
    };

    const anterior = filaAtribuicao.current.get(requestId) ?? Promise.resolve();
    const atual = anterior.then(gravar);
    filaAtribuicao.current.set(requestId, atual);
    void atual.finally(() => {
      if (filaAtribuicao.current.get(requestId) === atual) filaAtribuicao.current.delete(requestId);
    });
  };

  // ─── Loading ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-violet-600 border-t-transparent" />
          <span className="mt-3 text-gray-500 dark:text-gray-400 font-medium">Carregando chamados…</span>
        </div>
      </div>
    );
  }

  const temFiltro = !!searchQuery || filterStatus !== 'all' || filterType !== 'all';

  // ═══════════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════════

  return (
    <div className="space-y-8 pb-8">
      <Notification
        type={notification.type}
        title={notification.title}
        message={notification.message}
        isVisible={notification.isVisible}
        onClose={hideNotification}
      />

      {/* ─── Header ──────────────────────────────────────────────────────── */}
      <div className={`relative overflow-hidden ${GLASS} rounded-3xl p-6 sm:p-8 shadow-sm animate-fade-in-up`}>
        <div className="absolute -right-16 -top-24 w-72 h-72 rounded-full blur-3xl opacity-20 bg-violet-500 pointer-events-none" />
        <div className="absolute -left-24 -bottom-28 w-72 h-72 rounded-full blur-3xl opacity-10 bg-indigo-500 pointer-events-none" />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative flex-shrink-0">
              <div className="absolute inset-0 bg-violet-500 rounded-3xl blur-xl opacity-40" />
              <div className="relative w-14 h-14 bg-gradient-to-br from-violet-500 to-purple-600 rounded-3xl flex items-center justify-center shadow-2xl shadow-violet-500/30">
                <Headphones className="w-7 h-7 text-white" />
              </div>
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight bg-gradient-to-r from-slate-800 to-slate-600 dark:from-slate-100 dark:to-slate-300 bg-clip-text text-transparent">
                Solicitações de TI
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {isITManager
                  ? 'Gerencie todos os chamados de suporte, desenvolvimento e consultoria'
                  : 'Acompanhe seus chamados de suporte, desenvolvimento e consultoria'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowForm(!showForm)}
            className="self-start sm:self-auto flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-violet-500 to-purple-600 text-white rounded-xl hover:from-violet-600 hover:to-purple-700 hover:-translate-y-0.5 transition-all duration-200 shadow-lg shadow-violet-500/25 font-semibold text-sm"
          >
            {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm ? 'Fechar formulário' : 'Novo Chamado'}
          </button>
        </div>
      </div>

      {/* ─── New Request Form ─────────────────────────────────────────── */}
      {showForm && (
        <div className={`${GLASS} rounded-3xl shadow-xl p-6 animate-scale-in`}>
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold tracking-tight text-slate-800 dark:text-slate-100">Novo Chamado</h3>
            <button
              onClick={() => setShowForm(false)}
              aria-label="Fechar formulário"
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-all"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Type — Radio Cards */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tipo do Chamado</label>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {/* Card: Suporte */}
                <button
                  type="button"
                  onClick={() => setFormData((p) => ({ ...p, request_type: 'suporte' }))}
                  className={`relative flex flex-col items-start text-left p-4 rounded-2xl border transition-all duration-200 ${
                    formData.request_type === 'suporte'
                      ? 'bg-green-50 dark:bg-green-900/20 border-green-500 shadow-md ring-1 ring-green-500/50'
                      : 'bg-white/60 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-green-400/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${formData.request_type === 'suporte' ? 'bg-green-100 dark:bg-green-900/40' : 'bg-gray-100 dark:bg-gray-800'}`}>
                    <Wrench className={`w-5 h-5 transition-colors ${formData.request_type === 'suporte' ? 'text-green-600 dark:text-green-400' : 'text-gray-400 dark:text-gray-500'}`} />
                  </div>
                  <h3 className="font-semibold text-slate-800 dark:text-slate-100 mt-3 mb-1">Suporte</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Estou tendo um bug no meu sistema, identifiquei algum erro numa ferramenta
                    <span className="italic text-[10px] block mt-1">(Obs: não atendemos solicitações de infraestrutura)</span>
                  </p>
                </button>

                {/* Card: Desenvolvimento */}
                <button
                  type="button"
                  onClick={() => setFormData((p) => ({ ...p, request_type: 'desenvolvimento' }))}
                  className={`relative flex flex-col items-start text-left p-4 rounded-2xl border transition-all duration-200 ${
                    formData.request_type === 'desenvolvimento'
                      ? 'bg-violet-50 dark:bg-violet-900/20 border-violet-500 shadow-md ring-1 ring-violet-500/50'
                      : 'bg-white/60 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-violet-400/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${formData.request_type === 'desenvolvimento' ? 'bg-violet-100 dark:bg-violet-900/40' : 'bg-gray-100 dark:bg-gray-800'}`}>
                    <Code className={`w-5 h-5 transition-colors ${formData.request_type === 'desenvolvimento' ? 'text-violet-600 dark:text-violet-400' : 'text-gray-400 dark:text-gray-500'}`} />
                  </div>
                  <h3 className="font-semibold text-slate-800 dark:text-slate-100 mt-3 mb-1">Desenvolvimento</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Criação de ferramentas, soluções ou desenvolvimento de novas funcionalidades em ferramentas existentes.
                  </p>
                </button>

                {/* Card: Consultoria */}
                <button
                  type="button"
                  onClick={() => setFormData((p) => ({ ...p, request_type: 'consultoria' }))}
                  className={`relative flex flex-col items-start text-left p-4 rounded-2xl border transition-all duration-200 ${
                    formData.request_type === 'consultoria'
                      ? 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-500 shadow-md ring-1 ring-yellow-500/50'
                      : 'bg-white/60 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-yellow-400/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${formData.request_type === 'consultoria' ? 'bg-yellow-100 dark:bg-yellow-900/40' : 'bg-gray-100 dark:bg-gray-800'}`}>
                    <Lightbulb className={`w-5 h-5 transition-colors ${formData.request_type === 'consultoria' ? 'text-yellow-600 dark:text-yellow-400' : 'text-gray-400 dark:text-gray-500'}`} />
                  </div>
                  <h3 className="font-semibold text-slate-800 dark:text-slate-100 mt-3 mb-1">Consultoria</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Quero receber ajuda do time de TI para resolver um problema, seja ele relacionado a uma solução técnica ou não.
                  </p>
                </button>

                {/* Card: Novo colaborador */}
                <button
                  type="button"
                  onClick={() => setFormData((p) => ({ ...p, request_type: NOVO_COLABORADOR_TYPE }))}
                  className={`relative flex flex-col items-start text-left p-4 rounded-2xl border transition-all duration-200 ${
                    isNovoColaborador
                      ? 'bg-sky-50 dark:bg-sky-900/20 border-sky-500 shadow-md ring-1 ring-sky-500/50'
                      : 'bg-white/60 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-sky-400/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${isNovoColaborador ? 'bg-sky-100 dark:bg-sky-900/40' : 'bg-gray-100 dark:bg-gray-800'}`}>
                    <UserPlus className={`w-5 h-5 transition-colors ${isNovoColaborador ? 'text-sky-600 dark:text-sky-400' : 'text-gray-400 dark:text-gray-500'}`} />
                  </div>
                  <h3 className="font-semibold text-slate-800 dark:text-slate-100 mt-3 mb-1">Novo colaborador</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Pedido de acesso para quem está entrando: conta no FlowLab, e-mail do setor e apLIS.
                  </p>
                </button>
              </div>
            </div>

            {isNovoColaborador ? (
              <NovoColaboradorFields
                value={novoColab}
                erros={novoColabErros}
                cpfJaCadastrado={cpfJaCadastrado}
                onChange={setNovoColabField}
              />
            ) : (
              <>
              {/* Title */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Título *</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData((p) => ({ ...p, title: e.target.value }))}
                  required
                  className={FIELD_CLASS}
                  placeholder="Descreva brevemente o problema ou necessidade"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Descrição</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData((p) => ({ ...p, description: e.target.value }))}
                  rows={4}
                  className={`${FIELD_CLASS} resize-none min-h-[120px]`}
                  placeholder={descriptionPlaceholder}
                />
              </div>
              </>
            )}

            {/* Priority — Pill group */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Prioridade</label>
              <div className="flex gap-2 flex-wrap">
                {(Object.entries(PRIORITY_CONFIG) as [ITRequest['priority'], typeof PRIORITY_CONFIG[keyof typeof PRIORITY_CONFIG]][]).map(([key, conf]) => {
                  const isActive = formData.priority === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, priority: key }))}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl transition-all duration-200 ${
                        isActive ? conf.pillActive : conf.pill
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${conf.dot}`} />
                      {conf.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Attachments */}
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                Anexos <span className="text-slate-400 font-normal">(opcional)</span>
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg"
                className="hidden"
                onChange={handleFilesChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/30 dark:bg-slate-800/30 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-violet-400 transition-colors group cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-white dark:bg-slate-700 shadow-sm flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                  <UploadCloud className="w-5 h-5 text-violet-500" />
                </div>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Clique ou arraste arquivos aqui</p>
                <p className="text-xs text-slate-400 mt-1">Imagens, PDFs ou documentos (max. 10MB)</p>
              </button>

              {/* File list */}
              {attachments.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {attachments.map((file, idx) => (
                    <li
                      key={idx}
                      className="flex items-center gap-3 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                    >
                      {attachmentPreviews[idx] ? (
                        <img src={attachmentPreviews[idx]!} alt={file.name} className="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center flex-shrink-0">
                          <FileText className="w-4 h-4 text-violet-500" />
                        </div>
                      )}
                      <span className="flex-1 truncate text-slate-700 dark:text-slate-300">{file.name}</span>
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        {(file.size / 1024).toFixed(0)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAttachment(idx)}
                        className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100 dark:border-gray-700/60">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-5 py-2.5 text-sm text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 text-sm bg-gradient-to-r from-violet-500 to-purple-600 text-white rounded-xl hover:from-violet-600 hover:to-purple-700 disabled:opacity-50 transition-all flex items-center font-medium shadow-lg shadow-violet-500/25"
              >
                {isSubmitting ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" />
                    Criando…
                  </>
                ) : (
                  'Criar Chamado'
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ─── Dashboard ─────────────────────────────────────────────────── */}
      <ITRequestsDashboard
        chamados={requests}
        isITManager={isITManager}
        canViewSla={canViewSla}
        tipos={TYPE_CONFIG}
        filtroStatus={filterStatus}
        onFiltrarStatus={filtrarPeloPainel}
      />

      {/* ─── Chamados: filtros + lista ─────────────────────────────────── */}
      <section ref={listRef} aria-labelledby="lista-chamados-titulo" className="space-y-4 scroll-mt-6">
        <div className="flex flex-wrap items-end justify-between gap-2 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div>
            <h3 id="lista-chamados-titulo" className="text-lg font-bold tracking-tight text-slate-800 dark:text-slate-100">
              Chamados
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {filteredRequests.length === requests.length
                ? `${requests.length} no total`
                : `${filteredRequests.length} de ${requests.length}`}
            </p>
          </div>
          {temFiltro && (
            <button
              onClick={() => { setSearchQuery(''); setFilterStatus('all'); setFilterType('all'); }}
              className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 transition-colors"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className={`flex flex-col xl:flex-row gap-3 p-2 rounded-2xl ${GLASS} shadow-sm animate-fade-in-up`} style={{ animationDelay: '0.12s' }}>
          {/* Search bar */}
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código, título ou solicitante…"
              aria-label="Buscar chamados"
              className="w-full h-full min-h-[40px] pl-10 pr-10 py-2 text-sm bg-white/70 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 rounded-xl focus:outline-none focus:ring-4 focus:ring-violet-500/10 focus:border-violet-400 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-md transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div role="group" aria-label="Filtrar por status" className={`${SEGMENTED} overflow-x-auto`}>
              {STATUS_FILTER_ITEMS.map(([val, label]) => (
                <button key={val} onClick={() => setFilterStatus(val)} aria-pressed={filterStatus === val} className={segmentedItem(filterStatus === val)}>
                  {label}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Filtrar por tipo" className={`${SEGMENTED} overflow-x-auto`}>
              {TYPE_FILTER_ITEMS.map(([val, label]) => (
                <button key={val} onClick={() => setFilterType(val)} aria-pressed={filterType === val} className={segmentedItem(filterType === val)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ─── Backlog Card List ────────────────────────────────────────── */}
        <div className="flex flex-col gap-3 animate-fade-in-up" style={{ animationDelay: '0.15s' }}>
          {filteredRequests.map((req) => {
            const typeConf = TYPE_CONFIG[req.request_type];
            const prioConf = PRIORITY_CONFIG[req.priority];
            const statusConf = STATUS_CONFIG[req.status];
            const StatusIcon = statusConf.icon;
            const TypeIcon = typeConf.icon;

            return (
              <div
                key={req.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedRequest(req)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSelectedRequest(req);
                  }
                }}
                // Hover sem transform: mover um elemento com backdrop-blur faz o Chrome
                // recompor o desfoque durante a transição e deixa um rastro na borda.
                className={`group relative focus-within:z-20 ${GLASS} p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-white/80 dark:hover:bg-slate-900/80 hover:shadow-lg hover:shadow-violet-500/5 hover:border-violet-200/80 dark:hover:border-violet-700/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-[background-color,border-color,box-shadow] duration-200 cursor-pointer`}
              >
                {/* Left — Type icon + Info */}
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className={`w-10 h-10 rounded-xl ${typeConf.bg} flex items-center justify-center flex-shrink-0 mt-0.5 ring-1 ring-black/5 dark:ring-white/5`}>
                    <TypeIcon className={`w-5 h-5 ${typeConf.color}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-mono font-semibold text-violet-600 dark:text-violet-400">{req.codigo}</span>
                      <span className="text-xs text-slate-300 dark:text-slate-600">•</span>
                      <span className="text-xs text-slate-400 dark:text-slate-500">{typeConf.label}</span>
                      <OrigemChamadoBadge origem={req.origem} />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{req.title}</p>
                    {req.status === 'resolved' && req.resolution ? (
                      <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
                        <CheckCircle2 className="w-3 h-3 flex-shrink-0" />
                        <span className="truncate">{req.resolution}</span>
                      </p>
                    ) : (
                      req.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{req.description}</p>
                      )
                    )}
                    {/* Requester info */}
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <User className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {isITManager ? (req.requester_name || '—') : 'Você'}
                      </span>
                      {(req.assignee_names?.length ?? 0) > 0 && (
                        <>
                          <span className="text-xs text-slate-300 dark:text-slate-600 mx-1">→</span>
                          <UserCheck className="w-3 h-3 text-violet-500 dark:text-violet-400" />
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {req.assignee_names!.length === 1
                              ? req.assignee_names![0]
                              : `${req.assignee_names![0]} +${req.assignee_names!.length - 1}`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right — Badges + Date + Actions */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
                  {/* Priority badge */}
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg ${prioConf.badge}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${prioConf.dot}`} />
                    {prioConf.label}
                  </span>

                  {/* Status badge (o seletor ao lado já mostra o status para a TI) */}
                  {!isITManager && (
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg ${statusConf.badge}`}>
                      <StatusIcon className="w-3.5 h-3.5" />
                      {statusConf.label}
                    </span>
                  )}

                  {/* SLA badge — controle interno da TI, escondido do solicitante */}
                  {canViewSla && (
                    <SLABadge
                      createdAt={req.created_at}
                      priority={req.priority}
                      status={req.status}
                      kanbanStatus={req.kanban_status}
                      kanbanHidden={req.kanban_hidden}
                      variant="pill"
                      size="list"
                    />
                  )}

                  {/* Date */}
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap">
                    <Calendar className="w-3 h-3" />
                    {new Date(req.created_at).toLocaleDateString('pt-BR')}
                  </span>

                  {/* Manager actions */}
                  {isITManager && (
                    <div
                      className="flex items-center gap-2 sm:ml-1 sm:pl-3 sm:border-l sm:border-slate-200 sm:dark:border-slate-700"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <MultiSelect
                        value={req.assigned_to || []}
                        onChange={(ids) => handleAtribuir(req.id, ids)}
                        options={opcoesResponsavel({
                          equipe: equipeTI,
                          meuId: userId,
                          meuNome: userProfile?.name ?? '',
                          nomes: nomesUsuarios,
                          atribuidos: req.assigned_to || [],
                        })}
                        rotulo="Atribuir"
                        alinhar="direita"
                        tone="vidro"
                        ariaLabel={`Atribuir o chamado ${req.codigo}`}
                        searchPlaceholder="Buscar pessoa…"
                        emptyText="Ninguém encontrado."
                        controlClass="px-3 py-1.5 text-xs font-semibold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-all whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                      />

                      <Select
                        value={req.status}
                        onChange={(v) => handleStatusChange(req.id, v)}
                        options={STATUS_OPTIONS}
                        ariaLabel={`Status do chamado ${req.codigo}`}
                        tone="vidro"
                        controlClass={`min-w-[8.75rem] pl-3 pr-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all focus:outline-none focus:ring-2 focus:ring-violet-500/30 ${statusConf.badge} border-transparent hover:border-violet-300/70 dark:hover:border-violet-600/60`}
                      />

                      {/* Kanban control */}
                      <button
                        onClick={() => setKanbanModalReq({
                          id: req.id,
                          title: req.title,
                          description: req.description,
                          project_id: req.project_id,
                          sprint_id: req.sprint_id,
                          kanban_status: req.kanban_status,
                          kanban_hidden: req.kanban_hidden,
                        })}
                        className={`px-2.5 py-1.5 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap ${
                          req.kanban_hidden === false
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                            : 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50'
                        }`}
                      >
                        Kanban
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Empty state */}
          {filteredRequests.length === 0 && (
            <div className={`${GLASS} rounded-3xl p-12 text-center`}>
              <div className="w-16 h-16 mx-auto mb-4 rounded-3xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <Headphones className="w-8 h-8 text-slate-400 dark:text-slate-500" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1">
                {requests.length === 0 ? 'Nenhum chamado encontrado' : 'Nenhum resultado para os filtros aplicados'}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {requests.length === 0
                  ? 'Clique em "Novo Chamado" para abrir sua primeira solicitação de TI.'
                  : 'Tente ajustar a busca ou os filtros acima.'}
              </p>
              {temFiltro && (
                <button
                  onClick={() => { setSearchQuery(''); setFilterStatus('all'); setFilterType('all'); }}
                  className="mt-4 px-4 py-2 text-sm font-medium text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30 rounded-xl hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-all"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ─── Modal de Detalhamento do Chamado (Portal) ────────────────────────────── */}
      {ReactDOM.createPortal(
        <AnimatePresence>
          {selectedRequest && (() => {
            const modalTypeConf   = TYPE_CONFIG[selectedRequest.request_type];
            const modalPrioConf   = PRIORITY_CONFIG[selectedRequest.priority];
            const modalStatusConf = STATUS_CONFIG[selectedRequest.status];
            const ModalStatusIcon = modalStatusConf.icon;
            const ModalTypeIcon   = modalTypeConf.icon;
            const isClosed = selectedRequest.status === 'resolved' || selectedRequest.status === 'cancelled';
            const ultimaResolucao = [...comments].reverse().find((c) => c.kind === 'resolution');
            const qtdMensagens = comments.length;
            return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedRequest(null)}
                className="fixed inset-0 z-50 bg-slate-900/20 dark:bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
              >
                {/* Modal */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 20 }}
                  onClick={(e) => e.stopPropagation()}
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Chamado ${selectedRequest.codigo}`}
                  className="relative w-full max-w-4xl h-[90vh] bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl border border-white/50 dark:border-slate-700/50 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
                >
                  <div className="absolute -right-20 -top-24 w-72 h-72 rounded-full blur-3xl opacity-[0.12] bg-violet-500 pointer-events-none" />

                  {/* ── Header ─────────────────────────────────────────────── */}
                  <div className="relative flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-slate-900/40 flex-shrink-0">
                    {/* Left: type icon + title stack */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-11 h-11 rounded-2xl ${modalTypeConf.bg} flex items-center justify-center flex-shrink-0 ring-1 ring-black/5 dark:ring-white/5`}>
                        <ModalTypeIcon className={`w-5 h-5 ${modalTypeConf.color}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-bold text-violet-600 dark:text-violet-400">{selectedRequest.codigo}</span>
                          {/* Status badge */}
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-md ${modalStatusConf.badge}`}>
                            <ModalStatusIcon className="w-3 h-3" />
                            {modalStatusConf.label}
                          </span>
                          {/* Priority badge */}
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-md ${modalPrioConf.badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${modalPrioConf.dot}`} />
                            {modalPrioConf.label}
                          </span>
                          <OrigemChamadoBadge origem={selectedRequest.origem} />
                          {/* SLA badge — controle interno da TI, escondido do solicitante */}
                          {canViewSla && (
                            <SLABadge
                              createdAt={selectedRequest.created_at}
                              priority={selectedRequest.priority}
                              status={selectedRequest.status}
                              kanbanStatus={selectedRequest.kanban_status}
                              kanbanHidden={selectedRequest.kanban_hidden}
                              variant="pill"
                              size="header"
                            />
                          )}
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5 truncate">{selectedRequest.title}</h3>
                      </div>
                    </div>
                    {/* Right: resolver + close */}
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {isITManager && !isClosed && (
                        <button
                          onClick={() => setResolvendo(selectedRequest)}
                          aria-label="Resolver chamado"
                          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-white rounded-xl bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-600 hover:to-green-700 shadow-lg shadow-emerald-500/25 transition-all"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Resolver</span>
                        </button>
                      )}
                      <button
                        onClick={() => setSelectedRequest(null)}
                        aria-label="Fechar"
                        className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {/* ── Tab Switcher ────────────────────────────────────────── */}
                  <div role="tablist" className="relative flex gap-8 px-6 border-b border-slate-200/50 dark:border-slate-800/50 bg-white/30 dark:bg-slate-900/30 backdrop-blur-md flex-shrink-0">
                    {([
                      { id: 'details', label: 'Detalhes Técnicos', icon: FileText },
                      { id: 'chat',    label: 'Conversa com TI',   icon: Headphones },
                    ] as const).map((tab) => (
                      <button
                        key={tab.id}
                        role="tab"
                        aria-selected={activeTab === tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-2 py-4 text-sm font-medium border-b-2 transition-all ${
                          activeTab === tab.id
                            ? 'border-violet-500 text-violet-600 dark:text-violet-400'
                            : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                        }`}
                      >
                        <tab.icon className="w-4 h-4" />
                        {tab.label}
                        {tab.id === 'chat' && qtdMensagens > 0 && (
                          <span className="min-w-[1.25rem] px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 tabular-nums">
                            {qtdMensagens}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* ── Body ───────────────────────────────────────────────── */}
                  <div className="relative flex-1 overflow-y-auto custom-scrollbar">
                    {activeTab === 'details' ? (
                      <div className="p-6 space-y-6">
                        {/* Resolução vigente (some quando o chamado é reaberto) */}
                        {selectedRequest.status === 'resolved' && selectedRequest.resolution && (
                          <CartaoResolucao
                            texto={selectedRequest.resolution}
                            anexos={ultimaResolucao?.attachments}
                            autor={ultimaResolucao?.author_name}
                            quando={selectedRequest.resolved_at ?? ultimaResolucao?.created_at}
                          />
                        )}

                        {/* Meta row */}
                        {/* 5ª célula (Prazo/SLA) só existe para a TI — sem ela a linha volta a 4 colunas */}
                        <div className={`grid grid-cols-2 gap-4 ${canViewSla ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
                          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4">
                            <p className="text-xs text-slate-400 dark:text-slate-500 mb-1">Tipo</p>
                            <p className={`text-sm font-semibold ${modalTypeConf.color}`}>{modalTypeConf.label}</p>
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4">
                            <p className="text-xs text-slate-400 dark:text-slate-500 mb-1">Solicitante</p>
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {selectedRequest.requester_name || 'Você'}
                            </p>
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4">
                            <p className="text-xs text-slate-400 dark:text-slate-500 mb-1">Responsável</p>
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {(selectedRequest.assignee_names?.length ?? 0) > 0
                              ? selectedRequest.assignee_names!.join(', ')
                              : '—'}
                            </p>
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4">
                            <p className="text-xs text-slate-400 dark:text-slate-500 mb-1">Aberto em</p>
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                              {new Date(selectedRequest.created_at).toLocaleDateString('pt-BR')}
                            </p>
                          </div>
                          {canViewSla && (
                            <SLABadge
                              createdAt={selectedRequest.created_at}
                              priority={selectedRequest.priority}
                              status={selectedRequest.status}
                              kanbanStatus={selectedRequest.kanban_status}
                              kanbanHidden={selectedRequest.kanban_hidden}
                              variant="cell"
                            />
                          )}
                        </div>

                        {/* Description */}
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-3">Descrição</h4>
                          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-5">
                            {selectedRequest.description ? (
                              <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                {selectedRequest.description}
                              </p>
                            ) : (
                              <p className="text-sm text-slate-400 dark:text-slate-500 italic">Nenhuma descrição fornecida.</p>
                            )}
                          </div>
                        </div>

                        {/* Attachments */}
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-3">Anexos</h4>
                          {selectedRequest.attachments && selectedRequest.attachments.length > 0 ? (
                            <ul className="space-y-2">
                              {selectedRequest.attachments.map((att, idx) => (
                                <li key={idx} className="flex items-center gap-3 px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl">
                                  <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center flex-shrink-0">
                                    <FileText className="w-4 h-4 text-violet-500" />
                                  </div>
                                  <span className="flex-1 text-sm text-slate-700 dark:text-slate-300 truncate">{att.name}</span>
                                  <span className="text-xs text-slate-400 whitespace-nowrap">{(att.size / 1024).toFixed(0)} KB</span>
                                  <a
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Baixar ${att.name}`}
                                    className="p-1.5 text-slate-400 hover:text-violet-500 hover:bg-violet-50 dark:hover:bg-violet-900/20 rounded-lg transition-colors"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="flex items-center gap-3 px-4 py-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                              <FileText className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                              <p className="text-sm text-slate-400 dark:text-slate-500">Nenhum anexo enviado.</p>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`flex flex-col h-full transition-colors ${arrastandoNoChat ? 'bg-violet-50/60 dark:bg-violet-500/5' : ''}`}
                        onDragOver={(e) => {
                          if (isClosed) return;
                          e.preventDefault();
                          setArrastandoNoChat(true);
                        }}
                        onDragLeave={() => setArrastandoNoChat(false)}
                        onDrop={(e) => {
                          if (isClosed) return;
                          e.preventDefault();
                          setArrastandoNoChat(false);
                          adicionarAnexosMensagem(Array.from(e.dataTransfer.files));
                        }}
                      >
                        {/* Messages list */}
                        <div className="flex-1 p-6 space-y-4 pb-6">
                          {comments.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full gap-3 py-12">
                              <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                                <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600" />
                              </div>
                              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Nenhuma mensagem ainda</p>
                              <p className="text-xs text-slate-400 dark:text-slate-500">Seja o primeiro a comentar neste chamado</p>
                            </div>
                          ) : (
                            comments.map((c) => {
                              if (c.kind === 'resolution') {
                                return (
                                  <CartaoResolucao
                                    key={c.id}
                                    texto={c.content}
                                    anexos={c.attachments}
                                    autor={c.user_id === userId ? 'Você' : c.author_name}
                                    quando={c.created_at}
                                  />
                                );
                              }
                              const isOwn = c.user_id === userId;
                              const initials = (c.author_name || '?')[0].toUpperCase();
                              return (
                                <div key={c.id} className={`flex gap-2.5 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                                  {/* Avatar */}
                                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold text-white shadow-sm ${
                                    isOwn
                                      ? 'bg-gradient-to-br from-violet-500 to-purple-600 shadow-violet-500/20'
                                      : 'bg-gradient-to-br from-slate-500 to-slate-600'
                                  }`}>
                                    {initials}
                                  </div>
                                  {/* Bubble */}
                                  <div className={`max-w-[72%] ${isOwn ? 'items-end' : 'items-start'} flex flex-col gap-1`}>
                                    <div className={`flex items-baseline gap-2 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                        {isOwn ? 'Você' : (c.author_name || '—')}
                                      </span>
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">{formatarDataHora(c.created_at)}</span>
                                    </div>
                                    <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed break-words shadow-sm space-y-2 ${
                                      isOwn
                                        ? 'bg-gradient-to-br from-violet-500 to-purple-600 text-white rounded-tr-md shadow-violet-500/20'
                                        : 'bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-tl-md'
                                    }`}>
                                      {c.content && <p className="whitespace-pre-wrap">{c.content}</p>}
                                      <ListaAnexos anexos={c.attachments} tom={isOwn ? 'invertido' : 'padrao'} />
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                          <div ref={commentsEndRef} />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ── Chat Footer (visible only on chat tab) ───────────────────── */}
                  {activeTab === 'chat' && (
                    <div className="relative flex-shrink-0 px-4 py-3 border-t border-slate-200/50 dark:border-slate-800/50 bg-white/50 dark:bg-slate-900/50">
                      {isClosed ? (
                        <div className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-slate-100/50 dark:bg-slate-800/50 rounded-xl border border-slate-200/50 dark:border-slate-700/50">
                          <Lock className="w-4 h-4 text-slate-400" />
                          <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                            Este chamado foi encerrado. A conversa encontra-se em modo de leitura.
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <AnexosPendentes
                            arquivos={anexosMensagem}
                            onRemover={(i) => setAnexosMensagem((atuais) => atuais.filter((_, j) => j !== i))}
                            disabled={isSubmittingComment}
                          />
                          <div className="flex items-end gap-1 bg-slate-100 dark:bg-slate-800 rounded-2xl pl-1.5 pr-2 py-1.5 border border-transparent focus-within:border-violet-300 dark:focus-within:border-violet-700 focus-within:ring-4 focus-within:ring-violet-500/10 transition-all">
                            <BotaoAnexar onArquivos={adicionarAnexosMensagem} disabled={isSubmittingComment} />
                            {isITManager && (
                              <ModelosResposta
                                variante="icone"
                                chamado={selectedRequest}
                                disabled={isSubmittingComment}
                                onUsar={(texto) => setCommentText((atual) => juntarNoTexto(atual, texto))}
                              />
                            )}
                            <textarea
                              value={commentText}
                              onChange={(e) => setCommentText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  handleCommentSubmit();
                                }
                              }}
                              onPaste={(e) => {
                                const colados = nomearCapturasColadas(Array.from(e.clipboardData.files));
                                if (colados.length) {
                                  e.preventDefault();
                                  adicionarAnexosMensagem(colados);
                                }
                              }}
                              placeholder="Escreva uma mensagem… (Enter envia · cole prints com Ctrl+V)"
                              aria-label="Mensagem"
                              rows={1}
                              className="flex-1 bg-transparent resize-none text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none py-2 max-h-32"
                              style={{ fieldSizing: 'content' } as React.CSSProperties}
                            />
                            <button
                              onClick={handleCommentSubmit}
                              disabled={isSubmittingComment || (!commentText.trim() && !anexosMensagem.length)}
                              aria-label="Enviar mensagem"
                              className="p-2 mb-0.5 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl shadow-md shadow-violet-500/25 transition-all flex-shrink-0"
                            >
                              {isSubmittingComment
                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                : <Send className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>,
        document.body
      )}

      <ITResolucaoModal
        chamado={resolvendo}
        onClose={() => setResolvendo(null)}
        onResolvido={handleResolvido}
      />

      {kanbanModalReq && (
        <KanbanPromoteModal
          request={kanbanModalReq}
          userId={userId}
          onClose={() => setKanbanModalReq(null)}
          onSuccess={async () => {
            setKanbanModalReq(null);
            await fetchRequests();
          }}
        />
      )}
    </div>
  );
};

export default ITRequestManagement;
