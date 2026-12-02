// api/_lib/aplisSite/usuario.ts
// Cria um usuário no apLIS copiando grupos, funcionalidades, setores e horário de um usuário-modelo.
// Port do app `pacientes_duplicados` (app/usuarios/criacao.py e modelo.py), que é a referência do comportamento.
//
// GRAVAÇÃO no site: `usuario-ajax.php?f=salvar` com IdUsuario=0 (HAR de 27/11/2026). Uma chamada, nunca repetida.
// O corpo só leva o que a tela pede (login, nome, e-mail, CPF, senha inicial) mais o que vem do modelo. Os marcadores
// pessoais (assinar e liberar laudo, certificado, CRM, unidade de CRM) ficam desligados, mas as funcionalidades do modelo,
// diretas e dos grupos, vêm junto. A senha inicial nunca é registrada, logada nem devolvida.
//
// Este arquivo é só regra e montagem do corpo (sem banco e sem Supabase): o que lê o modelo está em usuarioModelo.ts,
// a trava e o rastro em usuarioAuditoria.ts e a ordem das etapas em criarUsuarioAplis.ts.

import { SessaoAplisSite, ErroAplisSite } from './sessao.js';
import { normalizeCPF, validateCPF, cpfComMascara } from '../cpf.js';

export const USUARIO_AJAX = '/areas/cadastro/usuario-ajax.php';
export const SENHA_MIN = 8;

const LOGIN = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** [dia, entrada, saida] como o site grava. */
export type Horario = [string, string, string];

/** O que a tela grava por padrão: 7 dias, o dia todo. */
export const HORARIO_LIVRE: Horario[] = [1, 2, 3, 4, 5, 6, 7].map((d): Horario => [String(d), '00:00', '23:59']);

// Sufixos de chave que gravam, apagam ou mudam estado (docs do perfil de consulta do apLIS).
const SUFIXOS_GRAVAM = ['_I', '_A', '_E', '_C', '_D', '_In', '_Ina', '_DA', '_EX', '_EDT', '_R'];
// Pedaços de chave que dão poder além de gravar: liberar ou assinar laudo, isentar de revisão, mexer em usuário, grupo,
// funcionalidade, parâmetro (guarda credencial de integração), tabela de códigos ou senha.
const PEDACOS_ATENCAO = ['libera', 'assina', 'isento', 'cad_usuario', 'cad_grupo', 'cad_funcionalidade', 'cad_param', 'cad_tabela', 'senha'];

export const gravaChave = (chave: string): boolean => SUFIXOS_GRAVAM.some((s) => chave.endsWith(s));

/** Chave que grava, ou que libera, assina ou mexe em acesso e segredo. Na dúvida, entra (lado seguro). */
export function exigeAtencao(chave: string): boolean {
  const baixa = chave.toLowerCase();
  return gravaChave(chave) || PEDACOS_ATENCAO.some((p) => baixa.includes(p));
}

export interface ModeloAplis {
  id: number;
  login: string;
  nome: string;
  inativo: boolean;
  assina: boolean;
  libera: boolean;
  unidade: number | null;
  grupos: { id: number; nome: string }[];
  /** Diretas: é o que o corpo do salvar leva. */
  funcionalidades: { id: number; chave: string }[];
  /** Vindas dos grupos ativos. */
  chavesGrupos: { id: number; chave: string }[];
  setores: { id: number; nome: string }[];
  laboratorios: number[];
  /** null = horário preenchido fora do padrão: não se adivinha. */
  horario: Horario[] | null;
}

/** As funcionalidades que o usuário novo passa a poder: as diretas mais as dos grupos, sem contar duas vezes. */
export function efetivas(m: ModeloAplis): Map<number, string> {
  return new Map([...m.chavesGrupos.map((f) => [f.id, f.chave] as const), ...m.funcionalidades.map((f) => [f.id, f.chave] as const)]);
}

export interface ResumoModelo {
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
  /** Marcadores pessoais que o modelo tem e o usuário novo NÃO herda. */
  naoHerda: string[];
}

/** O que a tela mostra para a pessoa conferir antes de criar. Sem nada de segredo. */
export function resumoModelo(m: ModeloAplis): ResumoModelo {
  const todas = efetivas(m);
  const atencao = [...todas.values()].filter(exigeAtencao).sort();
  return {
    id: m.id,
    login: m.login,
    nome: m.nome,
    inativo: m.inativo,
    grupos: m.grupos,
    setores: m.setores,
    laboratorios: m.laboratorios,
    qtdFuncionalidades: todas.size,
    qtdDiretas: m.funcionalidades.length,
    qtdAtencao: atencao.length,
    chavesAtencao: atencao,
    horarioRestrito: m.horario !== null && JSON.stringify(m.horario) !== JSON.stringify(HORARIO_LIVRE),
    unidade: m.unidade,
    naoHerda: ([['assina laudos', m.assina], ['libera laudos', m.libera]] as const).filter(([, ativo]) => ativo).map(([t]) => t),
  };
}

/** '1^00:00^23:59|2^...' (coluna `Horario`) -> lista. Vazio: horário livre. Preenchido mas fora do padrão: null. */
export function lerHorario(texto: string | null | undefined): Horario[] | null {
  if (!(texto ?? '').trim()) return HORARIO_LIVRE.map((h) => [...h] as Horario);
  const itens = (texto as string).split('|').filter(Boolean).map((p) => p.split('^'));
  const ok =
    itens.length === 7 &&
    itens.every((i) => i.length === 3 && /^\d+$/.test(i[0]) && i[1].length === 5 && i[2].length === 5);
  return ok ? (itens as Horario[]) : null;
}

export class DadosInvalidosAplis extends Error {
  constructor(readonly problemas: string[]) {
    super(problemas.join(' '));
  }
}

export interface NovoUsuarioAplis {
  login: string;
  nome: string;
  email: string;
  /** Só dígitos, ou ''. */
  cpf: string;
  /** Inicial; o site pede a troca no primeiro acesso (AlterarSenha=1). */
  senha: string;
}

/** Normaliza e valida. Levanta DadosInvalidosAplis com TODOS os problemas de uma vez. */
export function validarNovoUsuarioAplis(entrada: {
  login?: string;
  nome?: string;
  email?: string;
  cpf?: string;
  senha?: string;
}): NovoUsuarioAplis {
  const problemas: string[] = [];
  const login = (entrada.login ?? '').trim().toLowerCase();
  const nome = (entrada.nome ?? '').replace(/\s+/g, ' ').trim();
  const email = (entrada.email ?? '').trim();
  const senha = entrada.senha ?? '';
  const cpf = normalizeCPF(entrada.cpf ?? '');
  if (!LOGIN.test(login)) {
    problemas.push('Login do apLIS: de 3 a 40 caracteres, só letras minúsculas, números, ponto, hífen e sublinhado (ex.: maria.silva).');
  }
  if (nome.length < 3 || nome.length > 255) problemas.push('Nome: informe o nome completo.');
  if (!EMAIL.test(email) || email.length > 255) problemas.push('E-mail: informe um e-mail válido.');
  if (cpf && !validateCPF(cpf)) problemas.push('CPF: inválido (confira os dígitos) ou deixe em branco.');
  if (senha.length < SENHA_MIN) problemas.push(`Senha inicial do apLIS: no mínimo ${SENHA_MIN} caracteres.`);
  if (problemas.length) throw new DadosInvalidosAplis(problemas);
  return { login, nome, email, cpf, senha };
}

/**
 * Corpo do `salvar` na ordem do HAR (sem `au`; `SessaoAplisSite.post` o coloca na frente). Lista de pares: a ordem vale.
 * Recusa modelo sem nada para copiar e horário fora do padrão, antes de qualquer chamada ao site.
 */
export function montarCorpoUsuario(novo: NovoUsuarioAplis, m: ModeloAplis): [string, string][] {
  if (!m.grupos.length && !m.funcionalidades.length) {
    throw new DadosInvalidosAplis(['O usuário-modelo não tem grupo nem funcionalidade para copiar.']);
  }
  if (m.horario === null) {
    throw new DadosInvalidosAplis([
      'O horário de acesso do modelo está fora do padrão conhecido; não dá para copiá-lo sem adivinhar. ' +
        'Use outro modelo ou crie o usuário direto no apLIS.',
    ]);
  }
  const ids = (itens: { id: number }[]): string => itens.map((i) => String(i.id)).join(',');
  const corpo: [string, string][] = [
    ['IdUsuario', '0'], ['LoginUsuario', novo.login], ['NomUsuario', novo.nome], ['Iniciais', ''], ['DesUsuario', ''],
    ['EMail', novo.email], ['AlterarSenha', '1'], ['Inativo', '0'], ['Senha', novo.senha],
    ['IdUnidade', m.unidade === null ? '' : String(m.unidade)], ['SUS', ''],
    ['CPF', cpfComMascara(novo.cpf)], ['JustificativaCPF', ''], ['TissCRM', ''], ['IdCBO', ''],
    ['Assina', '0'], ['Libera', '0'], ['Titulo', ''], ['CRM', ''], ['CRMUF', ''], ['Certificado', '0'],
    ['Funcionalidades', ids(m.funcionalidades)], ['Grupos', ids(m.grupos)],
    ['Laboratorios', m.laboratorios.join(',')], ['Setores', ids(m.setores)],
  ];
  m.horario.forEach(([dia, entrada, saida], i) => {
    corpo.push([`Horario[${i}][Dia]`, dia], [`Horario[${i}][Entrada]`, entrada], [`Horario[${i}][Saida]`, saida]);
  });
  corpo.push(['DtaCertificadoValidade', ''], ['OAuth2', '0'], ['DePara', '']);
  return corpo;
}

export interface RespostaSalvar {
  sucesso: boolean;
  msg: string;
  idUsuario: number | null;
}

/** O site devolve a mensagem com HTML; o operador lê texto. */
const textoDaMsg = (msg: unknown): string => String(msg ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * GRAVAÇÃO. Envia o `salvar` do cadastro de USUÁRIO (IdUsuario=0 cria). NÃO repete: quem chama decide.
 * Resposta perdida: conferir no apLIS se o login existe antes de qualquer nova tentativa (repetir criaria um segundo usuário).
 */
export async function salvarUsuarioAplis(sessao: SessaoAplisSite, corpo: [string, string][]): Promise<RespostaSalvar> {
  const resp = await sessao.post(USUARIO_AJAX, 'salvar', corpo);
  const texto = await resp.text().catch(() => '');
  let r: { sucesso?: unknown; msg?: unknown; idUsuario?: unknown } | null = null;
  try {
    // o site pode mandar BOM (U+FEFF) antes do JSON; .trim() não o tira em todos os motores
    r = JSON.parse((texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto).trim());
  } catch {
    r = null;
  }
  if (!r || typeof r !== 'object' || !('sucesso' in r)) {
    // O pedido JÁ saiu: o usuário pode ter sido criado. Só o formato da resposta, sem o corpo, vai para o log do servidor.
    const inicio = texto.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    console.error(
      `[aplis/usuario] resposta inesperada do salvar: HTTP ${resp.status}, ${resp.headers.get('content-type') ?? 'sem content-type'}, ` +
        `${texto.length} caracteres, início: "${inicio}"`,
    );
    throw new ErroAplisSite(
      `usuario-ajax.php?f=salvar: resposta sem 'sucesso' (HTTP ${resp.status}, ${texto.length} caracteres) — o site mudou?`,
    );
  }
  const id = Number(r.idUsuario);
  return {
    sucesso: Boolean(r.sucesso),
    msg: textoDaMsg(r.msg),
    idUsuario: Number.isInteger(id) && id > 0 ? id : null,
  };
}
