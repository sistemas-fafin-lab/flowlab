// api/_lib/guias/tarefasAplis.ts
// Tarefas do apLIS da Situação de Guias (design D5): criar a 43 "Guia Devolvida" / 32 "Guia Não
// recebida no Faturamento" e concluí-la quando a guia chega. Destino padrão: quem admitiu a
// requisição (sem esse registro, o setor Admissão); quem confere pode mandar para a Admissão (2),
// o Atendimento (24) ou outra pessoa. O setor 37 (Protocolo) deixou de ser destino em 08/12/2026.
//
// GRAVA no apLIS, com a conta "Automação Faturamento" (APLIS_AUTOMACAO_FAT_USUARIO/_SENHA; sem
// elas, a conta do site, APLIS_USUARIO/APLIS_SENHA).
// Mesmo rastro de aplis_usuario_criacao, em guia_tarefas_aplis:
//   1. reserva PENDENTE antes de falar com o site (índice único = trava contra duplicidade);
//   2. uma chamada ao site;
//   3. desfecho: CRIADO, RECUSADO_SITE (o site disse não), NAO_ENVIADO (nada saiu) ou
//      INCERTO (o pedido saiu e a resposta se perdeu: não repete sozinho).
// Falha aqui nunca desfaz o status da guia: vira a situação da tarefa na guia e um evento.
//
// Endpoints (HAR Tarefas.har, 2026-12): tarefas-ajax.php?f=listarTipo (IdDestinatario, CodSetor,
// LabRede → [{CodTarefaTipo, DesTarefaTipo, TarClassifica}]), f=salvar (cmd=nova, …, MsgTarefa
// → {sucesso, msg, codTarefa}) e f=finalizar (CodTarefa[], ObsConclusao → {sucesso, msg}).

import type { SupabaseClient } from '@supabase/supabase-js';
import { formatarData } from '../../../src/modules/guias/utils/datas.js';
import { SessaoAplisSite } from '../aplisSite/sessao.js';
import { getSupabaseAdminClient } from '../supabase.js';

const CAMINHO = '/areas/tarefas/tarefas-ajax.php';
const UNIQUE_VIOLATION = '23505';

export type EstadoTarefa = 'PENDENTE' | 'CRIADO' | 'RECUSADO_SITE' | 'NAO_ENVIADO' | 'INCERTO';
export type Desfecho = Exclude<EstadoTarefa, 'PENDENTE'> | 'BLOQUEADO' | 'SEM_AUDITORIA';

export interface ResultadoTarefa {
  desfecho: Desfecho;
  codTarefa: string | null;
  mensagem: string;
}

/** Já houve tentativa PENDENTE, CRIADO ou INCERTO para este evento/tarefa. */
export class TentativaAnterior extends Error {}
/** O rastro não pôde ser gravado: nada é enviado ao site sem ele. */
export class AuditoriaIndisponivel extends Error {}
/** Recusa antes do envio (ex.: tipo de tarefa não permitido): nada saiu. */
class NaoEnviado extends Error {}

/** O mínimo da sessão do site que este módulo usa (facilita o teste). */
export interface SessaoTarefas {
  post(caminho: string, funcao: string | null, form: Record<string, string> | [string, string][]): Promise<Response>;
  get(caminho: string, query: Record<string, string>): Promise<Response>;
}

export interface ReservaTarefa {
  guiaId: string;
  eventoId: number | null;
  acao: 'criar' | 'finalizar';
  tipoTarefa: number | null;
  codTarefa: string | null;
  mensagem: string;
  usuarioId: string | null;
  /** Destino pedido (para o "Tentar de novo" repetir o mesmo); só na criação. */
  destino?: DestinoTarefa | null;
}

export interface DependenciasTarefas {
  configurado(): boolean;
  hoje(): Date;
  reservar(r: ReservaTarefa): Promise<{ id: number }>;
  registrarDesfecho(id: number, estado: Exclude<EstadoTarefa, 'PENDENTE'>, extras: { codTarefa?: string | null; erro?: string }): Promise<void>;
  registrarNaGuia(
    guiaId: string,
    situacao: 'pendente' | 'criada' | 'falhou' | 'incerta' | 'concluida',
    codTarefa: string | null,
    tipoEvento: 'tarefa_criada' | 'tarefa_falhou' | 'tarefa_incerta' | 'tarefa_concluida' | 'tarefa_conclusao_falhou',
    usuarioId: string | null,
    dados: Record<string, unknown>,
  ): Promise<void>;
  comSessao<T>(fn: (s: SessaoTarefas) => Promise<T>): Promise<T>;
}

/** Destino que o apLIS entende: um setor ou um usuário. */
export type DestinoResolvido = { codSetor: number } | { idDestinatario: number };

/**
 * Destino pedido. `loginAplis` (quem admitiu) vira `idDestinatario` na hora do envio, pelo
 * autocomplete de usuários do apLIS. `nome` só serve para mensagens e para o rastro.
 */
export type DestinoTarefa =
  | { codSetor: number; nome?: string }
  | { idDestinatario: number; nome?: string }
  | { loginAplis: string; nome?: string };

export function rotuloDestino(d: DestinoTarefa): string {
  if ('codSetor' in d) return `o setor ${d.nome ?? d.codSetor}`;
  if ('idDestinatario' in d) return d.nome ?? `o usuário ${d.idDestinatario}`;
  return d.nome ?? d.loginAplis;
}

const AUTOCOMPLETE = '/areas/shared/autocomplete.php';

export interface UsuarioAplis {
  id: number;
  nome: string;
  login: string;
}

/** Autocomplete de usuários do apLIS (só leitura): [{id, value, login}]. */
export async function buscarUsuarios(s: SessaoTarefas, termo: string): Promise<UsuarioAplis[]> {
  const corpo = await lerJson(await s.get(AUTOCOMPLETE, { f: 'usuario', term: termo }));
  if (!Array.isArray(corpo)) return [];
  return corpo
    .map((u) => {
      const o = u as { id?: unknown; value?: unknown; login?: unknown };
      return { id: Number(o.id), nome: String(o.value ?? '').trim(), login: String(o.login ?? '').trim() };
    })
    .filter((u) => Number.isInteger(u.id) && u.id > 0 && u.nome);
}

/** Login → usuário do apLIS; sem correspondência exata, recusa antes de enviar. */
async function resolverDestino(s: SessaoTarefas, d: DestinoTarefa): Promise<DestinoResolvido> {
  if ('codSetor' in d) return { codSetor: d.codSetor };
  if ('idDestinatario' in d) return { idDestinatario: d.idDestinatario };
  const login = d.loginAplis.trim().toLowerCase();
  const achado = (await buscarUsuarios(s, login)).find((u) => u.login.toLowerCase() === login);
  if (!achado) throw new NaoEnviado(`Não encontrei no apLIS o usuário "${d.loginAplis}" que admitiu a requisição. Escolha outro destino.`);
  return { idDestinatario: achado.id };
}

/** Conta que grava as tarefas: a "Automação Faturamento" se configurada; senão a do site. */
export function credenciaisAutomacao(): { usuario: string; senha: string; nomeEnv: string } {
  const usuario = (process.env.APLIS_AUTOMACAO_FAT_USUARIO ?? '').trim();
  const senha = (process.env.APLIS_AUTOMACAO_FAT_SENHA ?? '').trim();
  if (usuario && senha) return { usuario, senha, nomeEnv: 'APLIS_AUTOMACAO_FAT_USUARIO/APLIS_AUTOMACAO_FAT_SENHA' };
  return { usuario: (process.env.APLIS_USUARIO ?? '').trim(), senha: (process.env.APLIS_SENHA ?? '').trim(), nomeEnv: 'APLIS_USUARIO/APLIS_SENHA' };
}

export function automacaoConfigurada(): boolean {
  const c = credenciaisAutomacao();
  return Boolean(c.usuario && c.senha);
}

async function lerJson(resp: Response): Promise<Record<string, unknown> | unknown[] | null> {
  const texto = await resp.text();
  try {
    return JSON.parse(texto) as Record<string, unknown> | unknown[];
  } catch {
    return null;
  }
}

const limpar = (msg: unknown) => String(msg ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Tipos de tarefa que o destino (setor ou usuário) aceita (só leitura). */
export async function listarTipos(s: SessaoTarefas, destino: DestinoResolvido): Promise<number[]> {
  const resp = await s.post(CAMINHO, 'listarTipo', {
    IdDestinatario: 'idDestinatario' in destino ? String(destino.idDestinatario) : '',
    CodSetor: 'codSetor' in destino ? String(destino.codSetor) : '',
    LabRede: '',
  });
  const corpo = await lerJson(resp);
  if (!Array.isArray(corpo)) return [];
  return corpo.map((t) => Number((t as { CodTarefaTipo?: unknown }).CodTarefaTipo)).filter((n) => Number.isInteger(n));
}

/** Corpo do `salvar` de uma tarefa nova para o setor (ou usuário), vinculada à requisição. */
export function montarCorpoTarefa(p: { codRequisicao: string; tipo: number; mensagem: string; prazo: Date; destino: DestinoResolvido }): [string, string][] {
  return [
    ['cmd', 'nova'],
    ['CodTarefa', ''],
    ['IdRequisicao', ''],
    ['CodRequisicao', p.codRequisicao],
    ['DtaLimite', formatarData(p.prazo)],
    ['Prioridade', '1'],
    ['IdDestinatario', 'idDestinatario' in p.destino ? String(p.destino.idDestinatario) : ''],
    ['CodSetor', 'codSetor' in p.destino ? String(p.destino.codSetor) : ''],
    ['LabRede', ''],
    ['UsrRede', ''],
    ['CodTarefaTipo', String(p.tipo)],
    ['CodTarefaClassifica', ''],
    ['MsgTarefa', p.mensagem],
    ['Anexos', ''],
  ];
}

async function reservarOuDesfecho(
  deps: DependenciasTarefas,
  r: ReservaTarefa,
): Promise<{ id: number } | ResultadoTarefa> {
  try {
    return await deps.reservar(r);
  } catch (e) {
    if (e instanceof TentativaAnterior) {
      return { desfecho: 'BLOQUEADO', codTarefa: null, mensagem: 'Já existe uma tentativa para esta tarefa no apLIS. Confira no apLIS antes de tentar de novo.' };
    }
    console.error('[guias/tarefas] rastro indisponível:', e instanceof Error ? e.message : e);
    return { desfecho: 'SEM_AUDITORIA', codTarefa: null, mensagem: 'Não foi possível registrar a tentativa; nada foi enviado ao apLIS.' };
  }
}

export interface PedidoCriacao {
  guiaId: string;
  eventoId: number;
  codRequisicao: string;
  tipo: number;
  mensagem: string;
  usuarioId: string | null;
  /** Para quem vai (a conferência resolve o padrão: quem admitiu, ou o setor Admissão). */
  destino: DestinoTarefa;
}

/** Cria a tarefa no apLIS. Nunca lança. */
export async function criarTarefaGuia(p: PedidoCriacao, deps: DependenciasTarefas = dependenciasPadrao()): Promise<ResultadoTarefa> {
  const destinoPedido = p.destino;
  const reserva = await reservarOuDesfecho(deps, {
    guiaId: p.guiaId, eventoId: p.eventoId, acao: 'criar', tipoTarefa: p.tipo, codTarefa: null, mensagem: p.mensagem, usuarioId: p.usuarioId,
    destino: destinoPedido,
  });
  if ('desfecho' in reserva) {
    if (reserva.desfecho === 'SEM_AUDITORIA') {
      await deps.registrarNaGuia(p.guiaId, 'falhou', null, 'tarefa_falhou', p.usuarioId, { erro: reserva.mensagem }).catch(() => undefined);
    }
    return reserva;
  }

  let enviado = false;
  let resultado: ResultadoTarefa;
  try {
    if (!deps.configurado()) throw new NaoEnviado('A conta "Automação Faturamento" do apLIS não está configurada no servidor.');
    const resp = await deps.comSessao(async (s) => {
      const destino = await resolverDestino(s, destinoPedido);
      const tipos = await listarTipos(s, destino);
      if (!tipos.includes(p.tipo)) {
        throw new NaoEnviado(
          `O apLIS não oferece o tipo de tarefa ${p.tipo} para ${rotuloDestino(destinoPedido)}. ` +
            'Peça ao administrador do apLIS para liberar esse tipo no cadastro do setor (ou do usuário); até lá, escolha outro destino ou use "Copiar texto" e abra a tarefa à mão.',
        );
      }
      enviado = true;
      const r = await s.post(CAMINHO, 'salvar', montarCorpoTarefa({
        codRequisicao: p.codRequisicao, tipo: p.tipo, mensagem: p.mensagem, prazo: deps.hoje(), destino,
      }));
      return lerJson(r);
    });
    const corpo = (resp && !Array.isArray(resp) ? resp : null) as { sucesso?: unknown; msg?: unknown; codTarefa?: unknown } | null;
    const cod = corpo?.codTarefa !== undefined && corpo?.codTarefa !== null ? String(corpo.codTarefa).trim() : '';
    if (corpo?.sucesso === true && cod) {
      resultado = { desfecho: 'CRIADO', codTarefa: cod, mensagem: `Tarefa ${cod} criada no apLIS para ${rotuloDestino(destinoPedido)}.` };
    } else if (corpo && corpo.sucesso === false) {
      resultado = { desfecho: 'RECUSADO_SITE', codTarefa: null, mensagem: limpar(corpo.msg) || 'O apLIS recusou a tarefa.' };
    } else {
      resultado = { desfecho: 'INCERTO', codTarefa: null, mensagem: 'O apLIS não confirmou a criação. Confira no apLIS antes de tentar de novo.' };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    resultado = enviado
      ? { desfecho: 'INCERTO', codTarefa: null, mensagem: 'O pedido saiu, mas a resposta do apLIS se perdeu. Confira no apLIS antes de tentar de novo.' }
      : { desfecho: 'NAO_ENVIADO', codTarefa: null, mensagem: msg };
  }

  await deps.registrarDesfecho(reserva.id, resultado.desfecho as Exclude<EstadoTarefa, 'PENDENTE'>, {
    codTarefa: resultado.codTarefa, erro: resultado.desfecho === 'CRIADO' ? undefined : resultado.mensagem,
  });
  const naGuia = {
    CRIADO: ['criada', 'tarefa_criada'],
    INCERTO: ['incerta', 'tarefa_incerta'],
    RECUSADO_SITE: ['falhou', 'tarefa_falhou'],
    NAO_ENVIADO: ['falhou', 'tarefa_falhou'],
  } as const;
  const [situacao, evento] = naGuia[resultado.desfecho as keyof typeof naGuia];
  await deps.registrarNaGuia(p.guiaId, situacao, resultado.codTarefa, evento, p.usuarioId, {
    tipo_tarefa: p.tipo, desfecho: resultado.desfecho, mensagem: resultado.mensagem, destino: destinoPedido,
  }).catch((e) => console.error('[guias/tarefas] situação na guia:', e instanceof Error ? e.message : e));
  return resultado;
}

export interface PedidoConclusao {
  guiaId: string;
  codTarefa: string;
  observacao: string;
  usuarioId: string | null;
}

/** Conclui a tarefa no apLIS. Nunca lança; falha não mexe no status da guia. */
export async function finalizarTarefaGuia(p: PedidoConclusao, deps: DependenciasTarefas = dependenciasPadrao()): Promise<ResultadoTarefa> {
  const reserva = await reservarOuDesfecho(deps, {
    guiaId: p.guiaId, eventoId: null, acao: 'finalizar', tipoTarefa: null, codTarefa: p.codTarefa, mensagem: p.observacao, usuarioId: p.usuarioId,
  });
  if ('desfecho' in reserva) return reserva;

  let enviado = false;
  let resultado: ResultadoTarefa;
  try {
    if (!deps.configurado()) throw new NaoEnviado('A conta "Automação Faturamento" do apLIS não está configurada no servidor.');
    const corpo = await deps.comSessao(async (s) => {
      enviado = true;
      return lerJson(await s.post(CAMINHO, 'finalizar', [['CodTarefa[]', p.codTarefa], ['ObsConclusao', p.observacao]]));
    });
    const c = (corpo && !Array.isArray(corpo) ? corpo : null) as { sucesso?: unknown; msg?: unknown } | null;
    if (c?.sucesso === true) resultado = { desfecho: 'CRIADO', codTarefa: p.codTarefa, mensagem: `Tarefa ${p.codTarefa} concluída no apLIS.` };
    else if (c && c.sucesso === false) resultado = { desfecho: 'RECUSADO_SITE', codTarefa: p.codTarefa, mensagem: limpar(c.msg) || 'O apLIS recusou a conclusão.' };
    else resultado = { desfecho: 'INCERTO', codTarefa: p.codTarefa, mensagem: 'O apLIS não confirmou a conclusão. Confira no apLIS.' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    resultado = enviado
      ? { desfecho: 'INCERTO', codTarefa: p.codTarefa, mensagem: 'O pedido de conclusão saiu, mas a resposta se perdeu. Confira no apLIS.' }
      : { desfecho: 'NAO_ENVIADO', codTarefa: p.codTarefa, mensagem: msg };
  }

  await deps.registrarDesfecho(reserva.id, resultado.desfecho as Exclude<EstadoTarefa, 'PENDENTE'>, {
    codTarefa: p.codTarefa, erro: resultado.desfecho === 'CRIADO' ? undefined : resultado.mensagem,
  });
  const concluida = resultado.desfecho === 'CRIADO';
  await deps.registrarNaGuia(
    p.guiaId,
    concluida ? 'concluida' : 'criada',
    p.codTarefa,
    concluida ? 'tarefa_concluida' : 'tarefa_conclusao_falhou',
    p.usuarioId,
    { cod_tarefa: p.codTarefa, desfecho: resultado.desfecho, mensagem: resultado.mensagem },
  ).catch((e) => console.error('[guias/tarefas] situação na guia:', e instanceof Error ? e.message : e));
  return resultado;
}

export function dependenciasPadrao(cliente: SupabaseClient = getSupabaseAdminClient()): DependenciasTarefas {
  return {
    configurado: automacaoConfigurada,
    hoje: () => new Date(),
    async reservar(r) {
      const { data, error } = await cliente
        .from('guia_tarefas_aplis')
        .insert({
          guia_id: r.guiaId,
          evento_id: r.eventoId,
          acao: r.acao,
          tipo_tarefa: r.tipoTarefa,
          cod_tarefa: r.codTarefa,
          mensagem: r.mensagem,
          usuario_id: r.usuarioId,
          destino: r.destino ?? null,
          estado: 'PENDENTE',
        })
        .select('id')
        .single();
      if (error) {
        if (error.code === UNIQUE_VIOLATION) throw new TentativaAnterior(r.guiaId);
        throw new AuditoriaIndisponivel(error.message);
      }
      return { id: Number((data as { id: number }).id) };
    },
    async registrarDesfecho(id, estado, extras) {
      const { error } = await cliente
        .from('guia_tarefas_aplis')
        .update({ estado, cod_tarefa: extras.codTarefa ?? null, erro: (extras.erro ?? '').slice(0, 500) || null })
        .eq('id', id);
      // O PENDENTE já gravado segue travando (lado seguro): só registra no log do servidor.
      if (error) console.error(`[guias/tarefas] desfecho ${estado} (linha ${id}):`, error.message);
    },
    async registrarNaGuia(guiaId, situacao, codTarefa, tipoEvento, usuarioId, dados) {
      const { error } = await cliente.rpc('guia_registrar_tarefa', {
        p_guia_id: guiaId,
        p_situacao: situacao,
        p_cod_tarefa: codTarefa,
        p_tipo_evento: tipoEvento,
        p_usuario_id: usuarioId,
        p_dados: dados,
      });
      if (error) throw new Error(`guia_registrar_tarefa: ${error.message}`);
    },
    comSessao: (fn) => SessaoAplisSite.com(fn, credenciaisAutomacao()),
  };
}
