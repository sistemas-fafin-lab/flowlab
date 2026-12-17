// api/_lib/aplisSite/usuarioModelo.ts
// Usuário-modelo do apLIS: lê no backup (MySQL, SOMENTE LEITURA) o que um usuário novo herdaria dele.
// Port de `app/usuarios/modelo.py` do app pacientes_duplicados.
//
// Só colunas sem segredo de `autusuario` (nunca `Senha`, `Assinatura`, `TokenGPT`) e as tabelas de vínculo
// `autgrupousuario`, `autfuncionalidadeusuario`, `autfuncionalidadegrupo`, `autusuariosetor` e `autusuariolaboratorio`.
// O backup atrasa ~1 dia: quem foi criado ou mudou hoje ainda não aparece aqui.

import { comConexao } from '../faturamento/bdLab/conexao.js';
import { lerHorario, type ModeloAplis } from './usuario.js';

/** O que o código usa da conexão MySQL (facilita o teste com uma conexão falsa). */
export interface Conexao {
  execute(sql: string, params?: unknown[]): Promise<[unknown, unknown]>;
}

type Linha = Record<string, unknown>;

async function linhas(conn: Conexao, sql: string, params: unknown[]): Promise<Linha[]> {
  const [rows] = await conn.execute(sql, params);
  return rows as Linha[];
}

/** Usuário do backup pelo login exato (sem diferença de maiúscula), ou null. */
export async function lerModelo(conn: Conexao, login: string): Promise<ModeloAplis | null> {
  const [u] = await linhas(
    conn,
    'SELECT IdUsuario, LoginUsuario, NomUsuario, Inativo, Assina, Libera, IdUnidade, Horario ' +
      'FROM autusuario WHERE LoginUsuario = ?',
    [login.trim()],
  );
  if (!u) return null;
  const uid = Number(u.IdUsuario);

  const grupos = await linhas(
    conn,
    'SELECT g.IdGrupo, g.NomGrupo FROM autgrupousuario gu JOIN autgrupo g ON g.IdGrupo = gu.IdGrupo ' +
      'WHERE gu.IdUsuario = ? AND g.Inativo = 0 ORDER BY g.IdGrupo',
    [uid],
  );
  const diretas = await linhas(
    conn,
    'SELECT fu.IdFuncionalidade, f.Chave FROM autfuncionalidadeusuario fu ' +
      'JOIN autfuncionalidade f ON f.IdFuncionalidade = fu.IdFuncionalidade ' +
      'WHERE fu.IdUsuario = ? ORDER BY fu.IdFuncionalidade',
    [uid],
  );
  const dosGrupos = await linhas(
    conn,
    'SELECT DISTINCT f.IdFuncionalidade, f.Chave FROM autgrupousuario gu ' +
      'JOIN autgrupo g ON g.IdGrupo = gu.IdGrupo AND g.Inativo = 0 ' +
      'JOIN autfuncionalidadegrupo fg ON fg.IdGrupo = gu.IdGrupo ' +
      'JOIN autfuncionalidade f ON f.IdFuncionalidade = fg.IdFuncionalidade ' +
      'WHERE gu.IdUsuario = ? ORDER BY f.IdFuncionalidade',
    [uid],
  );
  const setores = await linhas(
    conn,
    'SELECT s.CodSetor, s.NomSetor FROM autusuariosetor us JOIN setor s ON s.CodSetor = us.IdSetor ' +
      'WHERE us.IdUsuario = ? ORDER BY s.CodSetor',
    [uid],
  );
  const laboratorios = await linhas(
    conn,
    'SELECT IdLaboratorio FROM autusuariolaboratorio WHERE IdUsuario = ? ORDER BY IdLaboratorio',
    [uid],
  );

  return {
    id: uid,
    login: String(u.LoginUsuario),
    nome: String(u.NomUsuario ?? ''),
    inativo: Boolean(Number(u.Inativo)),
    assina: Boolean(Number(u.Assina)),
    libera: Boolean(Number(u.Libera)),
    unidade: u.IdUnidade === null || u.IdUnidade === undefined ? null : Number(u.IdUnidade),
    horario: lerHorario(u.Horario as string | null),
    grupos: grupos.map((r) => ({ id: Number(r.IdGrupo), nome: String(r.NomGrupo ?? '') })),
    funcionalidades: diretas.map((r) => ({ id: Number(r.IdFuncionalidade), chave: String(r.Chave) })),
    chavesGrupos: dosGrupos.map((r) => ({ id: Number(r.IdFuncionalidade), chave: String(r.Chave) })),
    setores: setores.map((r) => ({ id: Number(r.CodSetor), nome: String(r.NomSetor ?? '') })),
    laboratorios: laboratorios.map((r) => Number(r.IdLaboratorio)),
  };
}

export async function loginExiste(conn: Conexao, login: string): Promise<boolean> {
  return (await linhas(conn, 'SELECT 1 FROM autusuario WHERE LoginUsuario = ? LIMIT 1', [login.trim()])).length > 0;
}

/** Por que um usuário do apLIS foi tido como "possivelmente a mesma pessoa". */
export type MotivoBusca = 'login' | 'cpf' | 'email' | 'nome';

export interface UsuarioAplisEncontrado {
  login: string;
  nome: string;
  inativo: boolean;
  por: MotivoBusca[];
}

export interface BuscaContato {
  /** E-mail já em minúsculas. */
  email?: string;
  /** Só dígitos. */
  cpf?: string;
  login?: string;
  nome?: string;
}

const LIMITE_ENCONTRADOS = 10;

/**
 * Quem já está no backup do apLIS com este login, CPF, e-mail ou nome. Só LÊ, e as colunas EMail e CPF ficam só no
 * SQL (viram os marcadores PorEmail/PorCpf): o que volta é login, nome, se está inativo e por que casou. Os critérios
 * vazios não casam com nada. O CPF no apLIS pode estar com ou sem máscara, por isso a comparação tira os separadores.
 * Atenção: o backup atrasa cerca de 1 dia, então quem foi criado hoje ainda não aparece.
 */
export async function buscarPorContato(conn: Conexao, busca: BuscaContato): Promise<UsuarioAplisEncontrado[]> {
  const email = (busca.email ?? '').trim().toLowerCase();
  const cpf = (busca.cpf ?? '').replace(/\D/g, '');
  const login = (busca.login ?? '').trim().toLowerCase();
  const nome = (busca.nome ?? '').replace(/\s+/g, ' ').trim();
  if (!email && !cpf && !login && !nome) return [];

  const rows = await linhas(
    conn,
    'SELECT t.LoginUsuario, t.NomUsuario, t.Inativo, t.PorLogin, t.PorCpf, t.PorEmail, t.PorNome FROM (' +
      'SELECT LoginUsuario, NomUsuario, Inativo, ' +
      "(? <> '' AND LOWER(LoginUsuario) = ?) AS PorLogin, " +
      "(? <> '' AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(CPF, '')), '.', ''), '-', ''), '/', ''), ' ', '') = ?) AS PorCpf, " +
      "(? <> '' AND LOWER(TRIM(COALESCE(EMail, ''))) = ?) AS PorEmail, " +
      "(? <> '' AND TRIM(COALESCE(NomUsuario, '')) = ?) AS PorNome " +
      'FROM autusuario) t ' +
      'WHERE t.PorLogin = 1 OR t.PorCpf = 1 OR t.PorEmail = 1 OR t.PorNome = 1 ' +
      'ORDER BY t.Inativo, t.LoginUsuario LIMIT ' +
      LIMITE_ENCONTRADOS,
    [login, login, cpf, cpf, email, email, nome, nome],
  );

  return rows.map((r) => {
    const por: MotivoBusca[] = [];
    if (Number(r.PorLogin)) por.push('login');
    if (Number(r.PorCpf)) por.push('cpf');
    if (Number(r.PorEmail)) por.push('email');
    if (Number(r.PorNome)) por.push('nome');
    return {
      login: String(r.LoginUsuario),
      nome: String(r.NomUsuario ?? ''),
      inativo: Boolean(Number(r.Inativo)),
      por,
    };
  });
}

export type ErroBanco = { erro: { status: number; mensagem: string } };

/** `buscarPorContato` numa conexão do pool. `erro` quando o banco não responde ou não está configurado. */
export async function consultarContatos(busca: BuscaContato): Promise<UsuarioAplisEncontrado[] | ErroBanco> {
  return comConexao('consultarContatos', async (conn) => buscarPorContato(conn as unknown as Conexao, busca));
}

/** O modelo e se o login novo já existe, numa conexão só. `erro` quando o banco não responde ou não está configurado. */
export async function consultarModeloELogin(
  loginModelo: string,
  loginNovo: string,
): Promise<{ modelo: ModeloAplis | null; existe: boolean } | ErroBanco> {
  return comConexao('consultarModeloELogin', async (conn) => {
    const c = conn as unknown as Conexao;
    return { modelo: await lerModelo(c, loginModelo), existe: await loginExiste(c, loginNovo) };
  });
}
