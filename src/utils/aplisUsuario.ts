// src/utils/aplisUsuario.ts
// Tipos e helpers da criação do usuário do apLIS junto com o do Flow (modal "Novo Usuário").
// Os tipos espelham o que `POST /api/users/create` devolve (api/_lib/aplisSite/criarUsuarioAplis.ts).

export interface ResumoModeloAplis {
  id: number;
  login: string;
  nome: string;
  inativo: boolean;
  grupos: { id: number; nome: string }[];
  setores: { id: number; nome: string }[];
  laboratorios: number[];
  qtdFuncionalidades: number;
  qtdDiretas: number;
  qtdAtencao: number;
  chavesAtencao: string[];
  horarioRestrito: boolean;
  unidade: number | null;
  naoHerda: string[];
}

export interface PreviaAplis {
  novo: { login: string; nome: string; email: string; cpfInformado: boolean };
  modelo: ResumoModeloAplis;
  avisos: string[];
}

export type StatusAplis = 'criado' | 'recusado' | 'incerto' | 'nao_enviado' | 'bloqueado' | 'sem_auditoria';

export interface ResultadoAplis {
  status: StatusAplis;
  mensagem: string;
  idUsuario: number | null;
  login: string;
  modelo: string;
  copiado: { grupos: number; funcionalidades: number; setores: number };
}

/** O que dá para tentar de novo sem risco de criar dois usuários: o site recusou ou nada chegou a sair. */
export const podeRepetirAplis = (r: ResultadoAplis): boolean =>
  r.status === 'recusado' || r.status === 'nao_enviado' || r.status === 'sem_auditoria';

const LIGACOES = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/** "Maria da Silva" -> "maria.silva". Só letras e números, sem acento. Vazio se não der para sugerir (menos de 3 letras). */
export function sugerirLoginAplis(nome: string): string {
  const palavras = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p && !LIGACOES.has(p));
  if (palavras.length === 0) return '';
  const login = palavras.length === 1 ? palavras[0] : `${palavras[0]}.${palavras[palavras.length - 1]}`;
  return login.length >= 3 ? login.slice(0, 40) : '';
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** Frase de sucesso: "Criado no apLIS (maria.silva) com 1 grupo, 12 funcionalidades e 2 setores de ana.modelo." */
export function textoCriadoNoAplis(r: ResultadoAplis): string {
  const { grupos, funcionalidades, setores } = r.copiado;
  return (
    `Criado no apLIS (${r.login}) com ${plural(grupos, 'grupo', 'grupos')}, ` +
    `${plural(funcionalidades, 'funcionalidade', 'funcionalidades')} e ${plural(setores, 'setor', 'setores')} de ${r.modelo}.`
  );
}
