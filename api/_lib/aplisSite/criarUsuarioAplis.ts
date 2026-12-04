// api/_lib/aplisSite/criarUsuarioAplis.ts
// Ordem das etapas da criação de usuário no apLIS (a parte "apLIS" do Novo Usuário do Flow).
//
//   prepararAplis   TUDO que dá para conferir sem gravar: formato, modelo e login no backup, tentativa anterior,
//                   confirmação das funcionalidades de atenção. Só lê. Roda ANTES de criar a conta do Flow.
//   executarAplis   o irreversível, por último: reserva o login (PENDENTE), UMA chamada ao site, registra o desfecho.
//
// As dependências entram por parâmetro para o teste não precisar de banco, de Supabase nem de rede.

import { SessaoAplisSite, ErroAplisSite, aplisSiteConfigurado } from './sessao.js';
import {
  DadosInvalidosAplis,
  efetivas,
  montarCorpoUsuario,
  resumoModelo,
  salvarUsuarioAplis,
  validarNovoUsuarioAplis,
  type ModeloAplis,
  type NovoUsuarioAplis,
  type RespostaSalvar,
  type ResumoModelo,
} from './usuario.js';
import {
  consultarContatos,
  consultarModeloELogin,
  type BuscaContato,
  type ErroBanco,
  type UsuarioAplisEncontrado,
} from './usuarioModelo.js';
import {
  AuditoriaIndisponivel,
  TentativaAnterior,
  registrarDesfecho,
  reservar,
  tentativaAnterior,
  type BaseTentativa,
  type Bloqueio,
  type Resultado,
} from './usuarioAuditoria.js';

export interface DependenciasAplis {
  siteConfigurado(): boolean;
  consultarModeloELogin(loginModelo: string, loginNovo: string): Promise<{ modelo: ModeloAplis | null; existe: boolean } | ErroBanco>;
  tentativaAnterior(login: string): Promise<Bloqueio | null>;
  reservar(base: BaseTentativa): Promise<{ id: number }>;
  registrarDesfecho(
    id: number,
    resultado: Exclude<Resultado, 'PENDENTE'>,
    extras?: { idUsuarioAplis?: number | null; mensagem?: string },
  ): Promise<void>;
  comSessao<T>(fn: (s: SessaoAplisSite) => Promise<T>): Promise<T>;
  salvar(s: SessaoAplisSite, corpo: [string, string][]): Promise<RespostaSalvar>;
  /**
   * Quem do backup casa com login, CPF, e-mail ou nome (só leitura). Opcional: sem ela a busca de duplicados
   * simplesmente não acontece, nunca vira recusa.
   */
  buscarContatos?(busca: BuscaContato): Promise<UsuarioAplisEncontrado[] | ErroBanco>;
}

// Usa a conta do apLIS do Flow (APLIS_USUARIO/APLIS_SENHA). Ela precisa ter as permissões apl_cad_usuario e
// apl_cad_usuario_I no apLIS; sem elas o site não grava o usuário.
export const dependenciasPadrao: DependenciasAplis = {
  siteConfigurado: aplisSiteConfigurado,
  consultarModeloELogin,
  tentativaAnterior: (login) => tentativaAnterior(login),
  reservar: (base) => reservar(base),
  registrarDesfecho: (id, resultado, extras) => registrarDesfecho(id, resultado, extras),
  comSessao: (fn) => SessaoAplisSite.com(fn),
  salvar: salvarUsuarioAplis,
  buscarContatos: consultarContatos,
};

export interface PedidoAplis {
  login?: string;
  modelo?: string;
  senhaInicial?: string;
  confirmoAtencao?: boolean;
  nome?: string;
  email?: string;
  cpf?: string;
}

export type Preparado =
  | { ok: true; novo: NovoUsuarioAplis; modelo: ModeloAplis; resumo: ResumoModelo; avisos: string[] }
  | { ok: false; status: number; problemas: string[] };

const falha = (status: number, ...problemas: string[]): Preparado => ({ ok: false, status, problemas });

/**
 * Só lê. `paraGravar` = false (prévia): tentativa anterior vira aviso e a confirmação das funcionalidades de atenção
 * não é exigida (a tela mostra a lista para a pessoa confirmar). `paraGravar` = true: os dois recusam.
 */
export async function prepararAplis(
  pedido: PedidoAplis,
  paraGravar: boolean,
  deps: DependenciasAplis = dependenciasPadrao,
): Promise<Preparado> {
  const problemas: string[] = [];
  let novo: NovoUsuarioAplis | null = null;
  try {
    novo = validarNovoUsuarioAplis({
      login: pedido.login,
      nome: pedido.nome,
      email: pedido.email,
      cpf: pedido.cpf,
      senha: pedido.senhaInicial,
    });
  } catch (e) {
    if (e instanceof DadosInvalidosAplis) problemas.push(...e.problemas);
    else throw e;
  }
  const loginModelo = (pedido.modelo ?? '').trim();
  if (!loginModelo) problemas.push('Usuário-modelo: informe o login de quem tem as permissões a copiar.');
  if (!novo || problemas.length) return falha(422, ...problemas);

  if (paraGravar && !deps.siteConfigurado()) {
    return falha(503, 'O servidor não tem as credenciais da conta do apLIS (APLIS_USUARIO e APLIS_SENHA).');
  }

  const lido = await deps.consultarModeloELogin(loginModelo, novo.login);
  if ('erro' in lido) return falha(lido.erro.status, lido.erro.mensagem);
  const { modelo, existe } = lido;
  if (!modelo) return falha(422, 'Usuário-modelo não encontrado no backup (ele atrasa cerca de 1 dia).');
  if (modelo.inativo) return falha(422, `O usuário-modelo ${modelo.login} está inativo.`);
  if (modelo.login.toLowerCase() === novo.login) return falha(422, 'O login novo não pode ser o do modelo.');
  if (existe) return falha(409, `O login ${novo.login} já existe no apLIS.`);
  try {
    montarCorpoUsuario(novo, modelo); // recusa modelo sem nada para copiar ou com horário fora do padrão, antes de qualquer chamada
  } catch (e) {
    if (e instanceof DadosInvalidosAplis) return falha(422, ...e.problemas);
    throw e;
  }

  const resumo = resumoModelo(modelo);
  const avisos: string[] = [];
  if (resumo.naoHerda.length) {
    avisos.push(`O modelo ${resumo.naoHerda.join(' e ')}; o usuário novo não herda isso. Marque no apLIS, se precisar.`);
  }

  let anterior: Bloqueio | null = null;
  try {
    anterior = await deps.tentativaAnterior(novo.login);
  } catch (e) {
    if (paraGravar) {
      if (e instanceof AuditoriaIndisponivel) {
        // A causa real (tabela inexistente, RLS, rede) vai só para o log do servidor; a tela recebe a mensagem genérica.
        console.error('[aplis/usuario] não foi possível consultar o rastro:', e.message);
        return falha(503, 'Não foi possível consultar o rastro das criações no apLIS (a tabela aplis_usuario_criacao existe neste banco?).');
      }
      throw e;
    }
  }
  if (anterior) {
    const texto = `Já houve uma tentativa de criar ${novo.login} no apLIS por esta tela (${anterior}). Confira no apLIS antes de tentar de novo.`;
    if (paraGravar) return falha(409, texto);
    avisos.push(texto);
  }

  if (paraGravar && resumo.qtdAtencao > 0 && !pedido.confirmoAtencao) {
    return falha(
      422,
      `O modelo tem ${resumo.qtdAtencao} funcionalidades que gravam, liberam ou mexem em acesso e segredo, ` +
        'e o usuário novo as recebe. Marque a confirmação.',
    );
  }
  return { ok: true, novo, modelo, resumo, avisos };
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

/**
 * GRAVA no apLIS, uma vez. Nunca lança: o chamador já pode ter criado a conta do Flow e precisa devolver o resultado.
 * `INCERTO` = o pedido saiu e a resposta se perdeu; só `NAO_ENVIADO` (falha antes de enviar) libera o login.
 */
export async function executarAplis(
  preparado: Extract<Preparado, { ok: true }>,
  adminId: string,
  deps: DependenciasAplis = dependenciasPadrao,
): Promise<ResultadoAplis> {
  const { novo, modelo } = preparado;
  const copiado = { grupos: modelo.grupos.length, funcionalidades: efetivas(modelo).size, setores: modelo.setores.length };
  const base = { status: 'bloqueado' as StatusAplis, idUsuario: null, login: novo.login, modelo: modelo.login, copiado };

  let linha: { id: number };
  try {
    linha = await deps.reservar({
      userId: adminId,
      loginAplis: novo.login,
      modeloLogin: modelo.login,
      idModelo: modelo.id,
      ...copiado,
    });
  } catch (e) {
    if (e instanceof TentativaAnterior) {
      return {
        ...base,
        mensagem: `Já houve uma tentativa de criar ${novo.login} no apLIS por esta tela. Confira no apLIS antes de tentar de novo.`,
      };
    }
    console.error('[aplis/usuario] reservar:', e instanceof Error ? e.message : e);
    return { ...base, status: 'sem_auditoria', mensagem: 'Não foi possível gravar o rastro da criação. Nada foi enviado ao apLIS.' };
  }

  const corpo = montarCorpoUsuario(novo, modelo);
  let enviou = false;
  try {
    const resp = await deps.comSessao(async (sessao) => {
      enviou = true; // daqui em diante o pedido pode ter chegado ao site
      return deps.salvar(sessao, corpo);
    });
    if (resp.sucesso) {
      await deps.registrarDesfecho(linha.id, 'CRIADO', { idUsuarioAplis: resp.idUsuario, mensagem: resp.msg });
      return { ...base, status: 'criado', idUsuario: resp.idUsuario, mensagem: resp.msg };
    }
    await deps.registrarDesfecho(linha.id, 'RECUSADO_SITE', { mensagem: resp.msg });
    return { ...base, status: 'recusado', mensagem: resp.msg || 'O site do apLIS recusou o cadastro.' };
  } catch (e) {
    // ErroAplisSite só carrega o que nós mesmos escrevemos (caminho, HTTP, motivo): seguro para o log, a auditoria e a tela.
    // Qualquer outro erro (rede, TypeError) pode trazer detalhe interno: só o nome.
    const nome = e instanceof Error ? e.constructor.name : 'Erro';
    const detalhe = e instanceof ErroAplisSite ? e.message : nome;
    console.error(`[aplis/usuario] ${enviou ? 'depois de enviar' : 'antes de enviar'}:`, detalhe);
    if (!enviou) {
      const mensagem = e instanceof ErroAplisSite ? e.message : 'Não foi possível entrar no site do apLIS.';
      await deps.registrarDesfecho(linha.id, 'NAO_ENVIADO', { mensagem: detalhe });
      return { ...base, status: 'nao_enviado', mensagem };
    }
    await deps.registrarDesfecho(linha.id, 'INCERTO', { mensagem: detalhe });
    return {
      ...base,
      status: 'incerto',
      mensagem:
        `Sem resposta válida do site do apLIS (${detalhe}). Confira no apLIS se o login ${novo.login} existe ` +
        'antes de tentar de novo: repetir pode criar um segundo usuário.',
    };
  }
}
