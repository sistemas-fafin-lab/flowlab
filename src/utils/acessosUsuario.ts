// src/utils/acessosUsuario.ts
// "Esta pessoa já existe?" no modal Novo Usuário: tipos da resposta do modo `consultar` do POST /api/users/create
// (api/_lib/consultaAcessos.ts) e a lógica que decide, para cada sistema (Flow, apLIS, LabPoints), o selo, o texto e
// se dá para marcar "criar". Sem React: o formulário só desenha o que sai daqui.
//
// Regra de ouro: a consulta ajuda a decidir, quem manda é o servidor. Ele confere tudo de novo ao cadastrar, então
// uma consulta que falhou ou ficou velha nunca abre uma brecha: no pior caso o servidor recusa com "Nada foi criado".

export type MotivoBusca = 'login' | 'cpf' | 'email' | 'nome';

export interface ConsultaFlow {
  status: 'ok' | 'erro';
  mensagem?: string;
  existe: boolean;
  conta?: { nome: string; email: string; desativada: boolean; removida: boolean };
  conflito?: string;
}

export interface UsuarioAplisAchado {
  login: string;
  nome: string;
  inativo: boolean;
  por: MotivoBusca[];
  /** Quase certo que é a mesma pessoa (mesmo login, ou mesmo CPF de usuário ativo). */
  forte: boolean;
}

export interface ConsultaAplis {
  status: 'ok' | 'indisponivel';
  mensagem?: string;
  encontrados: UsuarioAplisAchado[];
}

export interface ConsultaLabpoints {
  status: 'ok' | 'indisponivel' | 'nao_configurado';
  mensagem?: string;
  existe: boolean;
  setor?: string | null;
}

export interface ConsultaAcessos {
  flow: ConsultaFlow;
  aplis: ConsultaAplis;
  labpoints: ConsultaLabpoints;
}

/** `idle`: ainda não há e-mail válido para consultar. `erro`: a consulta inteira falhou (rede, sessão). */
export type StatusConsulta = 'idle' | 'carregando' | 'ok' | 'erro';

export type TomDestino = 'consultando' | 'livre' | 'existe' | 'aviso' | 'incerto';

export interface EstadoDestino {
  tom: TomDestino;
  /** Texto curto do selo. */
  selo: string;
  /** Explicação por baixo do título do cartão. */
  detalhe?: string;
  /** Já existe (ou não dá para criar aqui): o "criar" fica desmarcado e travado. */
  bloqueado: boolean;
}

const CONSULTANDO: EstadoDestino = { tom: 'consultando', selo: 'Conferindo…', bloqueado: false };

const NAO_CONFERIDO: EstadoDestino = {
  tom: 'incerto',
  selo: 'Não conferido',
  detalhe: 'Não foi possível conferir. O servidor confere de novo ao cadastrar e recusa se já existir.',
  bloqueado: false,
};

const ROTULO_MOTIVO: Record<MotivoBusca, string> = {
  login: 'mesmo login',
  cpf: 'mesmo CPF',
  email: 'mesmo e-mail',
  nome: 'mesmo nome',
};

/** "mesmo CPF e mesmo e-mail" */
export function textoMotivos(por: MotivoBusca[]): string {
  const rotulos = por.map((m) => ROTULO_MOTIVO[m]);
  return rotulos.length > 1 ? `${rotulos.slice(0, -1).join(', ')} e ${rotulos[rotulos.length - 1]}` : rotulos[0] ?? '';
}

/** "maria.silva (Maria da Silva, inativo): mesmo CPF e mesmo e-mail" */
export function textoUsuarioAplis(u: UsuarioAplisAchado): string {
  const nome = u.nome ? `${u.nome}${u.inativo ? ', inativo' : ''}` : u.inativo ? 'inativo' : '';
  return `${u.login}${nome ? ` (${nome})` : ''}: ${textoMotivos(u.por)}`;
}

export function estadoFlow(consulta: ConsultaFlow | null | undefined, status: StatusConsulta): EstadoDestino | null {
  if (status === 'idle') return null;
  if (status === 'carregando') return CONSULTANDO;
  if (status === 'erro' || !consulta || consulta.status === 'erro') return NAO_CONFERIDO;
  if (!consulta.existe) return { tom: 'livre', selo: 'Não existe', bloqueado: false };

  if (consulta.conflito) {
    return { tom: 'existe', selo: 'Já existe', detalhe: consulta.conflito, bloqueado: true };
  }
  const c = consulta.conta;
  const quem = c ? `${c.nome} (${c.email})` : 'esta pessoa';
  if (c?.removida) return { tom: 'existe', selo: 'Conta removida', detalhe: `A conta de ${quem} foi removida do Flow.`, bloqueado: true };
  return {
    tom: 'existe',
    selo: 'Já existe',
    detalhe: `${quem}${c?.desativada ? ', desativada' : ''}. Sem conta nova no Flow: o CPF informado precisa ser o dela.`,
    bloqueado: true,
  };
}

export function estadoAplis(consulta: ConsultaAplis | null | undefined, status: StatusConsulta): EstadoDestino | null {
  if (status === 'idle') return null;
  if (status === 'carregando') return CONSULTANDO;
  if (status === 'erro' || !consulta || consulta.status !== 'ok') {
    return { ...NAO_CONFERIDO, detalhe: consulta?.mensagem || NAO_CONFERIDO.detalhe };
  }

  const fortes = consulta.encontrados.filter((u) => u.forte);
  if (fortes.length > 0) {
    return { tom: 'existe', selo: 'Já existe', detalhe: fortes.map(textoUsuarioAplis).join(' · '), bloqueado: true };
  }
  if (consulta.encontrados.length > 0) {
    return {
      tom: 'aviso',
      selo: 'Possível duplicado',
      detalhe: `Confira antes de criar: ${consulta.encontrados.map(textoUsuarioAplis).join(' · ')}.`,
      bloqueado: false,
    };
  }
  return {
    tom: 'livre',
    selo: 'Não encontrado',
    detalhe: 'Backup com 1 dia de atraso: quem foi criado hoje não aparece.',
    bloqueado: false,
  };
}

export function estadoLabpoints(consulta: ConsultaLabpoints | null | undefined, status: StatusConsulta): EstadoDestino | null {
  if (status === 'idle') return null;
  if (status === 'carregando') return CONSULTANDO;
  if (status === 'erro' || !consulta) return NAO_CONFERIDO;
  if (consulta.status === 'nao_configurado') {
    return { tom: 'incerto', selo: 'Não configurado', detalhe: 'Integração com o LabPoints não configurada neste ambiente.', bloqueado: true };
  }
  if (consulta.status !== 'ok') return { ...NAO_CONFERIDO, detalhe: consulta.mensagem || NAO_CONFERIDO.detalhe };
  if (consulta.existe) {
    return {
      tom: 'existe',
      selo: 'Já existe',
      detalhe: consulta.setor ? `Já há conta com este e-mail (setor ${consulta.setor}). Nada será alterado lá.` : 'Já há conta com este e-mail. Nada será alterado lá.',
      bloqueado: true,
    };
  }
  return { tom: 'livre', selo: 'Não existe', bloqueado: false };
}

/** A chave que identifica "de quem é esta consulta": só vale para o e-mail e o CPF que a geraram. */
export const chaveConsulta = (email: string, cpf: string): string => `${email.trim().toLowerCase()}|${cpf.replace(/\D/g, '')}`;

/** Tira dos avisos os que o servidor põe para um destino pendente; some quando ele é refeito com sucesso. */
export const semAvisosPendentes = (avisos: string[], prefixos: string[]): string[] =>
  avisos.filter((a) => !prefixos.some((p) => a.startsWith(p)));

/**
 * Sem conta nova no Flow e sem nenhum acesso criado (os destinos escolhidos falharam): não há sucesso para avisar.
 * Quem fecha o painel parcial nesse caso só fecha, sem o aviso verde de "acessos criados".
 */
export const nadaFoiCriado = (parcial: { semFlow?: boolean; extras: string[] }): boolean =>
  Boolean(parcial.semFlow) && parcial.extras.length === 0;
