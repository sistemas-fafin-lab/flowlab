import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserPlus, X, Loader2, ChevronDown, Check, AlertCircle, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { CustomRole } from '../types';
import { DEPARTMENTS } from '../utils/permissions';
import { formatCPF, validateCPF } from '../utils/cpf';
import {
  podeRepetirAplis,
  sugerirLoginAplis,
  textoCriadoNoAplis,
  type PreviaAplis,
  type ResultadoAplis,
} from '../utils/aplisUsuario';
import {
  AVISO_LABPOINTS_PENDENTE,
  TEXTO_CRIADO_NO_LABPOINTS,
  TEXTO_CRIADO_NO_LABPOINTS_DEPOIS,
  podeRepetirLabpoints,
  sugerirSetorLabpoints,
  type ResultadoLabpoints,
  type SetorLabpoints,
} from '../utils/labpointsUsuario';
import NewUserAplisSection, { type StatusPrevia } from './NewUserAplisSection';
import NewUserLabpointsSection, { type StatusSetoresLabpoints } from './NewUserLabpointsSection';

interface NewUserFormProps {
  customRoles: CustomRole[];
  onClose: () => void;
  /**
   * Chamado ao terminar o cadastro; recebe avisos não-fatais (e-mail, Slack) e, se o usuário do apLIS e/ou
   * a conta do LabPoints foram criados junto, a frase de sucesso deles (já unidas numa string).
   */
  onCreated: (warnings: string[], criadosJunto?: string | null) => void;
}

interface RespostaApi {
  success?: boolean;
  error?: string;
  problemas?: string[];
  warnings?: string[];
  aplis?: ResultadoAplis | PreviaAplis;
  labpoints?: ResultadoLabpoints;
  setores?: SetorLabpoints[];
}

/** Aviso que o servidor põe quando o Flow foi criado e o apLIS não; some quando o apLIS é refeito com sucesso. */
const AVISO_APLIS_PENDENTE = 'A conta do Flow foi criada, mas o usuário do apLIS não';

/**
 * Cadastro que terminou com a conta do Flow criada mas com algo pendente num sistema externo (apLIS e/ou LabPoints).
 * O modal fica aberto com o motivo e, quando seguro, a opção de repetir só o que faltou. `extras` guarda as frases de
 * sucesso do que já deu certo (por exemplo, o apLIS criado enquanto o LabPoints falhou).
 */
interface Parcial {
  aplis?: ResultadoAplis;
  labpoints?: ResultadoLabpoints;
  warnings: string[];
  extras: string[];
}

type ResultadoChamada = { ok: boolean; status: number; data: RespostaApi } | 'sem-sessao';

// Uma só porta para a API de cadastro: o token da sessão do admin vai no Authorization. Não depende de estado do componente.
const chamarApi = async (corpo: Record<string, unknown>): Promise<ResultadoChamada> => {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return 'sem-sessao';
  const res = await fetch('/api/users/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  });
  const data: RespostaApi = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
};

const FIELD_BASE =
  'w-full px-4 py-2.5 border rounded-xl focus:ring-2 transition-all duration-200 bg-white dark:bg-gray-900/50 text-slate-800 dark:text-gray-100 placeholder:text-slate-400 dark:placeholder:text-gray-400';
const FIELD_DEFAULT_BORDER =
  'border-slate-300 dark:border-gray-600 hover:border-slate-400 dark:hover:border-gray-500 focus:ring-blue-500/30 focus:border-blue-500';
const inputClass = `${FIELD_BASE} ${FIELD_DEFAULT_BORDER}`;
const labelClass = 'block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1.5';

const isValidEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

// Borda conforme estado de validação (erro tem prioridade sobre válido).
const borderFor = (error: boolean, valid: boolean): string =>
  error
    ? 'border-red-400 dark:border-red-500 focus:ring-red-500/30 focus:border-red-500'
    : valid
      ? 'border-emerald-400 dark:border-emerald-500 focus:ring-emerald-500/30 focus:border-emerald-500'
      : FIELD_DEFAULT_BORDER;

interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  options: SelectOption[];
  placeholder: string;
  error?: boolean;
  valid?: boolean;
  /** Abre o painel acima do input (em vez de abaixo). */
  openUp?: boolean;
  onSelect: (value: string) => void;
}

// Dropdown customizado (mesma estrutura do seletor de departamento do Auth.tsx):
// botão + painel animado via AnimatePresence + fechamento ao clicar fora.
// O botão NÃO leva `text-sm` (ao contrário do Auth.tsx) de propósito: `text-sm`
// fixa line-height 1.25rem e deixaria o campo 4px mais baixo que os inputs ao
// lado, que herdam 16px/1.5. Sem ele, botão e input fecham em 46px.
const CustomSelect: React.FC<CustomSelectProps> = ({
  id,
  value,
  options,
  placeholder,
  error = false,
  valid = false,
  openUp = false,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedLabel = options.find((o) => o.value === value)?.label;

  const borderState = error
    ? 'border-red-400 dark:border-red-500 ring-2 ring-red-500/30'
    : open
      ? 'border-blue-500 ring-2 ring-blue-500/30'
      : valid
        ? 'border-emerald-400 dark:border-emerald-500'
        : 'border-slate-300 dark:border-gray-600 hover:border-slate-400 dark:hover:border-gray-500';

  return (
    <div ref={ref} className="relative">
      <button
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center justify-between pl-4 pr-3 py-2.5 border rounded-xl transition-all duration-200 bg-white dark:bg-gray-900/50 text-left cursor-pointer ${borderState}`}
      >
        <span className={value ? 'text-slate-800 dark:text-gray-100' : 'text-slate-400 dark:text-gray-500'}>
          {selectedLabel || placeholder}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18 }}
          className="flex-shrink-0 ml-2"
        >
          <ChevronDown className="h-4 w-4 text-slate-400 dark:text-gray-500" />
        </motion.span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: openUp ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUp ? 6 : -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.25, 0.46, 0.45, 0.94] }}
            className={`absolute z-50 left-0 right-0 bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 rounded-xl shadow-xl shadow-slate-900/10 dark:shadow-black/30 overflow-hidden ${
              openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            }`}
          >
            <div className="max-h-52 overflow-y-auto custom-scrollbar py-1">
              {options.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { onSelect(opt.value); setOpen(false); }}
                  className={`w-full text-left px-4 py-2.5 text-sm transition-colors duration-100 ${
                    value === opt.value
                      ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                      : 'text-slate-700 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-gray-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const NewUserForm: React.FC<NewUserFormProps> = ({ customRoles, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [cpf, setCpf] = useState('');
  const [department, setDepartment] = useState('');
  const [customRoleId, setCustomRoleId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailTouched, setEmailTouched] = useState(false);
  const [cpfTouched, setCpfTouched] = useState(false);
  const [deptTouched, setDeptTouched] = useState(false);
  const [roleTouched, setRoleTouched] = useState(false);

  // Criar também o usuário no apLIS (a senha inicial fica só aqui, em memória: nunca em storage nem em log)
  const [aplisOn, setAplisOn] = useState(false);
  const [aplisLogin, setAplisLogin] = useState('');
  const [aplisLoginEditado, setAplisLoginEditado] = useState(false);
  const [aplisModelo, setAplisModelo] = useState('');
  const [aplisSenha, setAplisSenha] = useState('');
  const [confirmoAtencao, setConfirmoAtencao] = useState(false);
  const [previa, setPrevia] = useState<PreviaAplis | null>(null);
  const [statusPrevia, setStatusPrevia] = useState<StatusPrevia>('idle');
  const [problemasPrevia, setProblemasPrevia] = useState<string[]>([]);
  // Criar também a conta no LabPoints (marcado por padrão): mesmo e-mail e mesma senha temporária, num e-mail só.
  // O setor é o do LabPoints, escolhido entre os que o próprio LabPoints informa.
  const [labpointsOn, setLabpointsOn] = useState(true);
  const [labpointsSetor, setLabpointsSetor] = useState('');
  const [labpointsSetorEditado, setLabpointsSetorEditado] = useState(false);
  const [setoresLabpoints, setSetoresLabpoints] = useState<SetorLabpoints[]>([]);
  const [statusSetores, setStatusSetores] = useState<StatusSetoresLabpoints>('carregando');
  const [mensagemSetores, setMensagemSetores] = useState('');
  const [tentativaSetores, setTentativaSetores] = useState(0);
  const [setorLabpointsTouched, setSetorLabpointsTouched] = useState(false);

  // Flow criado e algo externo (apLIS e/ou LabPoints) não: o modal fica aberto com o motivo e, quando seguro, a opção de repetir só isso.
  const [parcial, setParcial] = useState<Parcial | null>(null);
  const [repetindo, setRepetindo] = useState(false);

  const emailValid = isValidEmail(email);
  const cpfValid = validateCPF(cpf);
  const deptValid = department !== '';
  const roleValid = customRoleId !== '';

  const emailError = emailTouched && email.length > 0 && !emailValid;
  const cpfError = cpfTouched && cpf.length > 0 && !cpfValid;
  const deptError = deptTouched && !deptValid;
  const roleError = roleTouched && !roleValid;

  // Qualquer mudança no que a prévia leu invalida a prévia e a confirmação: o que foi conferido não é mais o que vai.
  // `versaoPrevia` sobe a cada invalidação: uma resposta que volta depois de a pessoa mexer nos campos é descartada.
  const versaoPrevia = useRef(0);
  useEffect(() => {
    versaoPrevia.current += 1;
    setPrevia(null);
    setStatusPrevia('idle');
    setProblemasPrevia([]);
    setConfirmoAtencao(false);
  }, [name, email, cpf, aplisOn, aplisLogin, aplisModelo, aplisSenha]);

  const podeConferir =
    name.trim().length > 0 && emailValid && cpfValid && aplisLogin.trim().length > 0 && aplisModelo.trim().length > 0 && aplisSenha.length >= 8;
  const faltaConferirAplis =
    aplisOn && (!previa || (previa.modelo.qtdAtencao > 0 && !confirmoAtencao));

  const handleName = (valor: string) => {
    setName(valor);
    if (!aplisLoginEditado) setAplisLogin(sugerirLoginAplis(valor));
  };

  // Lê os setores do LabPoints (o segredo da integração fica no servidor: a tela passa por /api/users/create).
  // `tentativaSetores` sobe quando a pessoa clica em "Tentar de novo".
  useEffect(() => {
    let cancelado = false;
    setStatusSetores('carregando');
    setMensagemSetores('');
    (async () => {
      try {
        const r = await chamarApi({ modo: 'setores_labpoints' });
        if (cancelado) return;
        if (r === 'sem-sessao') {
          setStatusSetores('erro');
          setMensagemSetores('Sessão expirada. Faça login novamente.');
          return;
        }
        if (r.ok && r.data.success && Array.isArray(r.data.setores)) {
          setSetoresLabpoints(r.data.setores);
          setStatusSetores('ok');
          return;
        }
        if (r.status === 503) {
          // Integração desligada neste ambiente: o cadastro segue só no Flow, sem travar a tela.
          setLabpointsOn(false);
          setStatusSetores('nao-configurado');
          return;
        }
        setStatusSetores('erro');
        setMensagemSetores(r.data.error || 'Não foi possível consultar os setores do LabPoints.');
      } catch {
        if (cancelado) return;
        setStatusSetores('erro');
        setMensagemSetores('Erro de rede ao consultar os setores do LabPoints.');
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [tentativaSetores]);

  // Sugere o setor do LabPoints a partir do setor do Flow (só se casar com um que existe lá). Depois que a pessoa
  // escolhe o setor do LabPoints à mão, a sugestão para de mexer.
  useEffect(() => {
    if (labpointsSetorEditado) return;
    setLabpointsSetor(sugerirSetorLabpoints(department, setoresLabpoints));
  }, [department, setoresLabpoints, labpointsSetorEditado]);

  const blocoAplis = () => ({
    login: aplisLogin,
    modelo: aplisModelo,
    senhaInicial: aplisSenha,
    confirmoAtencao,
  });

  const conferirModelo = async () => {
    const versao = versaoPrevia.current;
    const desatualizada = () => versao !== versaoPrevia.current;
    setStatusPrevia('loading');
    setProblemasPrevia([]);
    try {
      const r = await chamarApi({ modo: 'previa', name, email, cpf, aplis: blocoAplis() });
      if (desatualizada()) return;
      if (r === 'sem-sessao') {
        setProblemasPrevia(['Sessão expirada. Faça login novamente.']);
        setStatusPrevia('erro');
        return;
      }
      if (r.ok && r.data.success && r.data.aplis) {
        setPrevia(r.data.aplis as PreviaAplis);
        setStatusPrevia('idle');
        return;
      }
      setProblemasPrevia(r.data.problemas?.length ? r.data.problemas : [r.data.error || 'Não foi possível conferir o modelo.']);
      setStatusPrevia('erro');
    } catch {
      if (desatualizada()) return;
      setProblemasPrevia(['Erro de rede ao conferir o modelo. Tente novamente.']);
      setStatusPrevia('erro');
    }
  };

  // Fecha o modal quando não sobrou nada pendente; senão mantém o painel com o que falta.
  const concluirOuManter = (novo: Parcial) => {
    if (!novo.aplis && !novo.labpoints) onCreated(novo.warnings, novo.extras.join(' ') || null);
    else setParcial(novo);
  };

  // "Fechar" no painel parcial: entrega os avisos e as frases de sucesso do que já deu certo.
  const fecharParcial = () => {
    if (parcial) onCreated(parcial.warnings, parcial.extras.join(' ') || null);
  };

  const tentarAplisDeNovo = async () => {
    if (!parcial) return;
    setRepetindo(true);
    setError(null);
    try {
      const r = await chamarApi({ modo: 'somente_aplis', name, email, cpf, aplis: blocoAplis() });
      if (r === 'sem-sessao') {
        setError('Sessão expirada. Faça login novamente.');
        return;
      }
      const aplis = r.data.aplis as ResultadoAplis | undefined;
      if (r.ok && r.data.success && aplis?.status === 'criado') {
        concluirOuManter({
          ...parcial,
          aplis: undefined,
          warnings: parcial.warnings.filter((w) => !w.startsWith(AVISO_APLIS_PENDENTE)),
          extras: [...parcial.extras, textoCriadoNoAplis(aplis)],
        });
        return;
      }
      if (aplis) setParcial({ ...parcial, aplis });
      else setError(r.data.error || 'Não foi possível criar o usuário do apLIS.');
    } catch {
      setError('Erro de rede. Confira no apLIS se o login existe antes de tentar de novo.');
    } finally {
      setRepetindo(false);
    }
  };

  // Repete só o LabPoints. O servidor gera uma NOVA senha temporária (a do Flow só existe no e-mail original) e manda
  // um e-mail curto só com o acesso do LabPoints. Se a conta já existir lá, ele recusa sem mexer em nada.
  const tentarLabpointsDeNovo = async () => {
    if (!parcial) return;
    setRepetindo(true);
    setError(null);
    try {
      const r = await chamarApi({ modo: 'somente_labpoints', name, email, cpf, labpoints: { department: labpointsSetor } });
      if (r === 'sem-sessao') {
        setError('Sessão expirada. Faça login novamente.');
        return;
      }
      const lp = r.data.labpoints;
      if (r.ok && r.data.success && lp?.status === 'criado') {
        const restantes = parcial.warnings.filter((w) => !w.startsWith(AVISO_LABPOINTS_PENDENTE));
        concluirOuManter({
          ...parcial,
          labpoints: undefined,
          warnings: [...restantes, ...(Array.isArray(r.data.warnings) ? r.data.warnings : [])],
          extras: [...parcial.extras, TEXTO_CRIADO_NO_LABPOINTS_DEPOIS],
        });
        return;
      }
      if (lp) setParcial({ ...parcial, labpoints: lp });
      else setError(r.data.error || 'Não foi possível criar a conta do LabPoints.');
    } catch {
      setError('Erro de rede. Confira no Admin do LabPoints se a conta existe antes de tentar de novo.');
    } finally {
      setRepetindo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidEmail(email)) {
      setEmailTouched(true);
      setError('Email inválido. Verifique e tente novamente.');
      return;
    }
    if (!validateCPF(cpf)) {
      setCpfTouched(true);
      setError('CPF inválido. Verifique e tente novamente.');
      return;
    }
    if (!department) {
      setDeptTouched(true);
      setError('Selecione o setor/departamento.');
      return;
    }
    if (!customRoleId) {
      setRoleTouched(true);
      setError('Selecione o cargo/função.');
      return;
    }
    if (labpointsOn && !labpointsSetor) {
      setSetorLabpointsTouched(true);
      setError(
        statusSetores === 'ok'
          ? 'Selecione o setor do LabPoints.'
          : 'Os setores do LabPoints não carregaram. Tente de novo ou desmarque "Criar também no LabPoints".',
      );
      return;
    }
    if (faltaConferirAplis) {
      setError(
        previa
          ? 'Confirme que o usuário novo do apLIS recebe as funcionalidades listadas.'
          : 'Confira o modelo do apLIS antes de cadastrar.',
      );
      return;
    }

    setLoading(true);
    try {
      const r = await chamarApi({
        name,
        email,
        cpf,
        department,
        customRoleId: customRoleId || null,
        ...(aplisOn ? { aplis: blocoAplis() } : {}),
        ...(labpointsOn ? { labpoints: { department: labpointsSetor } } : {}),
      });
      if (r === 'sem-sessao') {
        setError('Sessão expirada. Faça login novamente.');
        setLoading(false);
        return;
      }
      const { ok, data } = r;

      if (!ok || !data.success) {
        setError(data.error || 'Erro ao cadastrar usuário. Tente novamente.');
        setLoading(false);
        return;
      }

      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      const aplis = data.aplis as ResultadoAplis | undefined;
      const labpoints = data.labpoints;
      const aplisPendente = aplis && aplis.status !== 'criado' ? aplis : undefined;
      const labpointsPendente = labpoints && labpoints.status !== 'criado' ? labpoints : undefined;

      // Frases de sucesso do que deu certo junto com a conta do Flow.
      const extras: string[] = [];
      if (aplis && !aplisPendente) extras.push(textoCriadoNoAplis(aplis));
      if (labpoints && !labpointsPendente) extras.push(TEXTO_CRIADO_NO_LABPOINTS);

      if (aplisPendente || labpointsPendente) {
        // A conta do Flow existe; só o apLIS e/ou o LabPoints ficaram para trás. Não fecha: a pessoa precisa ler o motivo.
        setParcial({ aplis: aplisPendente, labpoints: labpointsPendente, warnings, extras });
        setLoading(false);
        return;
      }
      onCreated(warnings, extras.join(' ') || null);
    } catch {
      setError(
        aplisOn || labpointsOn
          ? 'Erro de rede ao cadastrar. O cadastro pode ter sido feito: confira em Usuários, no apLIS e no LabPoints antes de tentar de novo.'
          : 'Erro de rede ao cadastrar usuário. Tente novamente.',
      );
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={loading || repetindo ? undefined : parcial ? fecharParcial : onClose}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"
      />

      {/* Wrapper que centraliza e rola (sem cortar os dropdowns) */}
      <div className="relative flex min-h-full items-center justify-center p-4">
        {/* Card */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className={`relative w-full ${aplisOn && !parcial ? 'max-w-4xl' : 'max-w-lg'} transition-[max-width] duration-300 bg-white dark:bg-gray-800 rounded-3xl shadow-2xl border border-slate-200/60 dark:border-gray-700 p-6 sm:p-8`}
        >
        <button
          type="button"
          onClick={parcial ? fecharParcial : onClose}
          disabled={loading || repetindo}
          className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 dark:text-gray-500 hover:text-slate-600 dark:hover:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700 transition-all duration-200 disabled:opacity-50"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-4 flex items-center gap-3 pr-10">
          <div className="flex-shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-500 text-white shadow-md shadow-blue-500/25">
            <UserPlus className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold leading-tight text-slate-800 dark:text-gray-100">Novo Usuário</h2>
            <p className="text-sm text-slate-500 dark:text-gray-400">Cria o acesso e envia o e-mail de boas-vindas.</p>
          </div>
        </div>

        <AnimatePresence>
          {error && !parcial && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="mb-4 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-sm flex items-center gap-2"
            >
              <span className="flex-shrink-0 w-5 h-5 bg-red-100 dark:bg-red-800 rounded-full flex items-center justify-center text-red-500 dark:text-red-300 font-bold text-xs">
                !
              </span>
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        {parcial && (
          <div className="space-y-4" aria-live="polite">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
              <Check className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>A conta do Flow de <b>{name}</b> foi criada.</span>
            </div>
            {parcial.aplis && (
              <div role="alert" className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-sm text-amber-900 dark:text-amber-100 space-y-2">
                <p className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>
                    O usuário <span className="font-mono">{parcial.aplis.login}</span> <b>não</b> foi criado no apLIS.
                  </span>
                </p>
                <p>{parcial.aplis.mensagem}</p>
                <p className="text-xs">
                  {podeRepetirAplis(parcial.aplis)
                    ? 'Nada foi criado no apLIS. Você pode tentar só o apLIS de novo: a conta do Flow não será duplicada.'
                    : 'Não tente de novo antes de conferir no apLIS se o login já existe: repetir pode criar um segundo usuário.'}
                </p>
              </div>
            )}
            {parcial.labpoints && (
              <div role="alert" className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-sm text-amber-900 dark:text-amber-100 space-y-2">
                <p className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>
                    A conta do <b>LabPoints</b> <b>não</b> foi criada.
                  </span>
                </p>
                <p>{parcial.labpoints.mensagem}</p>
                <p className="text-xs">
                  {parcial.labpoints.status === 'ja_existe'
                    ? 'Nada foi alterado no LabPoints. Se precisar mudar algo nessa conta, use o Admin do LabPoints.'
                    : parcial.labpoints.status === 'incerto'
                      ? 'Você pode tentar só o LabPoints de novo: se a conta já existir, o LabPoints recusa sem alterar nada. Uma nova tentativa gera uma nova senha temporária, enviada por e-mail separado.'
                      : 'Você pode tentar só o LabPoints de novo: a conta do Flow não será duplicada. Uma nova tentativa gera uma nova senha temporária, enviada por e-mail separado.'}
                </p>
              </div>
            )}
            {error && (
              <div role="alert" className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={fecharParcial}
                disabled={repetindo}
                className="px-4 py-2.5 text-slate-700 dark:text-gray-300 bg-slate-100 dark:bg-gray-700 rounded-xl hover:bg-slate-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium disabled:opacity-50"
              >
                Fechar
              </button>
              {parcial.aplis && podeRepetirAplis(parcial.aplis) && (
                <button
                  type="button"
                  onClick={tentarAplisDeNovo}
                  disabled={repetindo}
                  className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white font-medium rounded-xl shadow-md shadow-blue-500/25 hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center"
                >
                  {repetindo ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Tentando…
                    </>
                  ) : (
                    'Tentar o apLIS de novo'
                  )}
                </button>
              )}
              {parcial.labpoints && podeRepetirLabpoints(parcial.labpoints) && (
                <button
                  type="button"
                  onClick={tentarLabpointsDeNovo}
                  disabled={repetindo}
                  className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white font-medium rounded-xl shadow-md shadow-blue-500/25 hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center"
                >
                  {repetindo ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Tentando…
                    </>
                  ) : (
                    'Tentar o LabPoints de novo'
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {!parcial && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Com o apLIS marcado o modal se alarga e o card do apLIS vai para a segunda coluna (a partir de md): menos altura. */}
          <div className={aplisOn ? 'space-y-4 md:grid md:grid-cols-2 md:gap-6 md:space-y-0 md:items-start' : 'space-y-4'}>
          <div className="space-y-4">
          <div>
            <label htmlFor="nu-name" className={labelClass}>Nome Completo</label>
            <input
              id="nu-name"
              type="text"
              value={name}
              onChange={(e) => handleName(e.target.value)}
              required
              className={inputClass}
              placeholder="Nome completo do colaborador"
            />
          </div>

          <div>
            <label htmlFor="nu-email" className={labelClass}>Email (contato / login)</label>
            <div className="relative">
              <input
                id="nu-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmailTouched(true)}
                required
                className={`${FIELD_BASE} pr-10 ${borderFor(emailError, emailTouched && email.length > 0 && emailValid)}`}
                placeholder="email.pessoal@exemplo.com"
              />
              {emailTouched && email.length > 0 && (
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                  {emailValid
                    ? <Check className="w-4 h-4 text-emerald-500" />
                    : <AlertCircle className="w-4 h-4 text-red-500" />}
                </span>
              )}
            </div>
            {emailError && (
              <p className="mt-1 text-xs text-red-500 dark:text-red-400">Endereço de email inválido.</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="nu-cpf" className={labelClass}>CPF</label>
              <div className="relative">
                <input
                  id="nu-cpf"
                  type="text"
                  value={cpf}
                  onChange={(e) => setCpf(formatCPF(e.target.value))}
                  onBlur={() => setCpfTouched(true)}
                  required
                  maxLength={14}
                  className={`${FIELD_BASE} pr-10 ${borderFor(cpfError, cpfTouched && cpf.length > 0 && cpfValid)}`}
                  placeholder="000.000.000-00"
                />
                {cpfTouched && cpf.length > 0 && (
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                    {cpfValid
                      ? <Check className="w-4 h-4 text-emerald-500" />
                      : <AlertCircle className="w-4 h-4 text-red-500" />}
                  </span>
                )}
              </div>
              {cpfError && (
                <p className="mt-1 text-xs text-red-500 dark:text-red-400">CPF inválido.</p>
              )}
            </div>
            <div>
              <label htmlFor="nu-dept" className={labelClass}>Setor / Departamento</label>
              <CustomSelect
                id="nu-dept"
                value={department}
                placeholder="Selecione o setor"
                error={deptError}
                valid={deptValid}
                onSelect={setDepartment}
                options={DEPARTMENTS.map((dept) => ({ value: dept, label: dept }))}
              />
              {deptError && (
                <p className="mt-1 text-xs text-red-500 dark:text-red-400">Selecione um setor.</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="nu-role" className={labelClass}>Cargo / Função</label>
            <CustomSelect
              id="nu-role"
              value={customRoleId}
              placeholder="Selecione o cargo"
              error={roleError}
              valid={roleValid}
              openUp
              onSelect={setCustomRoleId}
              options={customRoles.map((role) => ({ value: role.id, label: role.name }))}
            />
            {roleError && (
              <p className="mt-1 text-xs text-red-500 dark:text-red-400">Selecione um cargo.</p>
            )}
          </div>

          <NewUserLabpointsSection
            ativo={labpointsOn}
            onAtivo={setLabpointsOn}
            setor={labpointsSetor}
            onSetor={(v) => {
              setLabpointsSetor(v);
              setLabpointsSetorEditado(true);
            }}
            setores={setoresLabpoints}
            status={statusSetores}
            mensagem={mensagemSetores}
            onRecarregar={() => setTentativaSetores((n) => n + 1)}
            travado={loading}
            erroSetor={setorLabpointsTouched && !labpointsSetor}
          />
          </div>

          <NewUserAplisSection
            ativo={aplisOn}
            onAtivo={setAplisOn}
            login={aplisLogin}
            onLogin={(v) => {
              setAplisLogin(v);
              setAplisLoginEditado(true);
            }}
            modelo={aplisModelo}
            onModelo={setAplisModelo}
            senha={aplisSenha}
            onSenha={setAplisSenha}
            previa={previa}
            statusPrevia={statusPrevia}
            problemas={problemasPrevia}
            confirmo={confirmoAtencao}
            onConfirmo={setConfirmoAtencao}
            podeConferir={podeConferir}
            onConferir={conferirModelo}
            travado={loading}
          />
          </div>

          {faltaConferirAplis && (
            <p className="text-xs text-slate-500 dark:text-gray-400 text-right">
              {previa ? 'Marque a confirmação do apLIS para liberar o cadastro.' : 'Confira o modelo do apLIS para liberar o cadastro.'}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 text-slate-700 dark:text-gray-300 bg-slate-100 dark:bg-gray-700 rounded-xl hover:bg-slate-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || faltaConferirAplis}
              className="px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white font-medium rounded-xl shadow-md shadow-blue-500/25 hover:from-blue-600 hover:to-indigo-600 hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {aplisOn ? 'Cadastrando no Flow e no apLIS...' : 'Cadastrando...'}
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4 mr-2" />
                  {aplisOn ? 'Cadastrar no Flow e no apLIS' : 'Cadastrar Usuário'}
                </>
              )}
            </button>
          </div>
        </form>
        )}
        </motion.div>
      </div>
    </div>
  );
};

export default NewUserForm;
