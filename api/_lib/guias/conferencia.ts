// api/_lib/guias/conferencia.ts
// Conferência das guias pelo Faturamento (specs situacao-guias-conferencia e -tarefas-aplis):
// o status muda pela RPC (commit) e só depois o apLIS é chamado, para criar a tarefa de
// devolução/não recebimento ou concluir a que estava aberta. Falha no apLIS nunca desfaz o status.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  destinoPadrao,
  ehOcorrencia,
  ROTULO_STATUS,
  SETORES_DESTINO,
  TIPO_TAREFA,
  type EscolhaDestino,
  type StatusGuia,
} from '../../../src/modules/guias/utils/dominio.js';
import { montarMensagemTarefa, montarObsConclusao } from '../../../src/modules/guias/utils/mensagemTarefa.js';
import { SessaoAplisSite } from '../aplisSite/sessao.js';
import { getSupabaseAdminClient } from '../supabase.js';
import type { OperadorGuias } from './autorizacao.js';
import { dependenciasPadrao as dependenciasRegistro, entraNaFila, lerFontesExcluidas, registrarAdmissoes } from './registrarAdmissoes.js';
import {
  criarTarefaGuia,
  finalizarTarefaGuia,
  type DependenciasTarefas,
  type DestinoTarefa,
  type ResultadoTarefa,
  dependenciasPadrao as dependenciasTarefasPadrao,
} from './tarefasAplis.js';

export interface GuiaLinha {
  id: string;
  cod_requisicao: string;
  paciente_nome: string | null;
  id_fonte_pagadora: number | null;
  convenio_nome: string | null;
  fonte_pagadora_nome: string | null;
  admitida_em: string | null;
  admitida_por_login: string | null;
  admitida_por_nome: string | null;
  status: StatusGuia;
  motivo: string | null;
  conferida_em: string | null;
  conferida_por_nome: string | null;
  tarefa_situacao: string;
  tarefa_cod_aplis: string | null;
  clinica_nome: string | null;
  setor: 'admissao' | 'atendimento' | null;
  envio_id: string | null;
  enviada_em: string | null;
  enviada_por_nome: string | null;
}

/** Erro com status HTTP, para o handler devolver direto. */
export class ErroConferencia extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

/** SQLSTATE das RPCs guia_* → HTTP. */
export function erroDaRpc(error: { code?: string; message?: string }, generica = 'Não foi possível gravar a conferência.'): ErroConferencia {
  const status = { PT409: 409, '42501': 403, P0002: 404, '22023': 422 }[error.code ?? ''] ?? 500;
  const mensagem = status === 500 ? generica : (error.message ?? 'Erro');
  if (status === 500) console.error('[guias/conferencia] RPC:', error.code, error.message);
  return new ErroConferencia(status, mensagem);
}

export interface DependenciasConferencia {
  cliente: SupabaseClient;
  tarefas: DependenciasTarefas;
  /** Ficha da requisição ao vivo no apLIS (bipagem de guia fora da fila). */
  fichaAoVivo(codRequisicao: string): Promise<FichaAplis>;
}

export interface FichaAplis {
  idRequisicao: number | null;
  codRequisicao: string;
  paciente: string | null;
  idFontePagadora: number | null;
  fontePagadora: string | null;
  idConvenio: number | null;
  convenio: string | null;
  clinicaId: number | null;
  clinica: string | null;
}

export function dependenciasPadrao(cliente: SupabaseClient = getSupabaseAdminClient()): DependenciasConferencia {
  return { cliente, tarefas: dependenciasTarefasPadrao(cliente), fichaAoVivo };
}

export const COLUNAS = 'id, cod_requisicao, paciente_nome, id_fonte_pagadora, convenio_nome, fonte_pagadora_nome, admitida_em, admitida_por_login, admitida_por_nome, status, motivo, conferida_em, conferida_por_nome, tarefa_situacao, tarefa_cod_aplis, clinica_nome, setor, envio_id, enviada_em, enviada_por_nome, data_referencia';

async function lerGuia(cliente: SupabaseClient, filtro: { id?: string; cod?: string }): Promise<GuiaLinha | null> {
  let q = cliente.from('guias').select(COLUNAS);
  q = filtro.id ? q.eq('id', filtro.id) : q.eq('cod_requisicao', filtro.cod!);
  const { data, error } = await q.maybeSingle();
  if (error) throw new ErroConferencia(500, 'Não foi possível ler a guia.');
  return (data as GuiaLinha | null) ?? null;
}

function mensagemDaTarefa(g: GuiaLinha, status: 'devolvido' | 'nao_recebido'): string {
  return montarMensagemTarefa({
    status,
    codRequisicao: g.cod_requisicao,
    paciente: g.paciente_nome,
    convenio: g.convenio_nome ?? g.fonte_pagadora_nome,
    motivo: g.motivo ?? '',
    admitidaPor: g.admitida_por_nome,
    admitidaEm: g.admitida_em,
    conferidaPor: g.conferida_por_nome,
    conferidaEm: g.conferida_em,
  });
}

/** Escolha da tela → destino da tarefa. "Quem admitiu" exige o login do apLIS na guia. */
export function destinoDaEscolha(escolha: EscolhaDestino, guia: Pick<GuiaLinha, 'admitida_por_login' | 'admitida_por_nome'>): DestinoTarefa {
  switch (escolha.tipo) {
    case 'admissao':
    case 'atendimento':
      return { ...SETORES_DESTINO[escolha.tipo] };
    case 'usuario':
      return { idDestinatario: escolha.idUsuario, nome: escolha.nome };
    case 'admitiu': {
      const login = guia.admitida_por_login?.trim();
      if (!login) throw new ErroConferencia(422, 'Esta guia não tem o login de quem a admitiu: escolha um setor ou outra pessoa.');
      return { loginAplis: login, nome: guia.admitida_por_nome ?? login };
    }
  }
}

export interface ResultadoMarcacao {
  guia: GuiaLinha;
  statusAnterior: StatusGuia;
  tarefa: ResultadoTarefa | null;
}

/** Depois do commit do status: cria a tarefa (ocorrência) ou conclui a aberta (recebido). */
async function efeitosNoAplis(
  deps: DependenciasConferencia,
  operador: OperadorGuias,
  guia: GuiaLinha,
  eventoId: number,
  tarefaAnterior: string,
  codAnterior: string | null,
  destino: DestinoTarefa,
): Promise<ResultadoTarefa | null> {
  if (ehOcorrencia(guia.status)) {
    return criarTarefaGuia(
      { guiaId: guia.id, eventoId, codRequisicao: guia.cod_requisicao, tipo: TIPO_TAREFA[guia.status], mensagem: mensagemDaTarefa(guia, guia.status), usuarioId: operador.id, destino },
      deps.tarefas,
    );
  }
  if (guia.status === 'recebido' && tarefaAnterior === 'criada' && codAnterior) {
    return finalizarTarefaGuia(
      { guiaId: guia.id, codTarefa: codAnterior, observacao: montarObsConclusao(guia.conferida_em ?? new Date(), operador.nome), usuarioId: operador.id },
      deps.tarefas,
    );
  }
  return null;
}

export async function marcarStatus(
  operador: OperadorGuias,
  pedido: { guiaId: string; statusEsperado: StatusGuia; statusNovo: StatusGuia; motivo?: string | null; destino?: EscolhaDestino | null },
  deps: DependenciasConferencia = dependenciasPadrao(),
): Promise<ResultadoMarcacao> {
  // Destino resolvido antes de mudar o status: "Quem admitiu" sem login é recusado aqui.
  let destino: DestinoTarefa = { ...SETORES_DESTINO.admissao };
  if (ehOcorrencia(pedido.statusNovo)) {
    const atual = await lerGuia(deps.cliente, { id: pedido.guiaId });
    if (!atual) throw new ErroConferencia(404, 'Guia não encontrada.');
    destino = destinoDaEscolha(pedido.destino ?? destinoPadrao(atual), atual);
  }
  const { data, error } = await deps.cliente.rpc('guia_marcar_status', {
    p_usuario_id: operador.id,
    p_guia_id: pedido.guiaId,
    p_status_esperado: pedido.statusEsperado,
    p_status_novo: pedido.statusNovo,
    p_motivo: pedido.motivo ?? null,
  });
  if (error) throw erroDaRpc(error);
  const r = data as { guia: GuiaLinha; evento_id: number; status_anterior: StatusGuia; tarefa_anterior: string; tarefa_cod_anterior: string | null };
  const tarefa = await efeitosNoAplis(deps, operador, r.guia, r.evento_id, r.tarefa_anterior, r.tarefa_cod_anterior, destino);
  const guia = (await lerGuia(deps.cliente, { id: pedido.guiaId })) ?? r.guia;
  return { guia, statusAnterior: r.status_anterior, tarefa };
}

export interface ResultadoLote {
  marcadas: number;
  tarefasConcluidas: number;
  tarefasComFalha: number;
}

export async function marcarRecebidas(
  operador: OperadorGuias,
  ids: string[],
  deps: DependenciasConferencia = dependenciasPadrao(),
): Promise<ResultadoLote> {
  const { data, error } = await deps.cliente.rpc('guia_marcar_recebidas', { p_usuario_id: operador.id, p_ids: ids });
  if (error) throw erroDaRpc(error);
  const mudadas = (data ?? []) as { id: string; tarefa_anterior: string; tarefa_cod_anterior: string | null }[];
  const resultado: ResultadoLote = { marcadas: mudadas.length, tarefasConcluidas: 0, tarefasComFalha: 0 };
  const agora = new Date();
  for (const m of mudadas) {
    if (m.tarefa_anterior !== 'criada' || !m.tarefa_cod_anterior) continue;
    const t = await finalizarTarefaGuia(
      { guiaId: m.id, codTarefa: m.tarefa_cod_anterior, observacao: montarObsConclusao(agora, operador.nome), usuarioId: operador.id },
      deps.tarefas,
    );
    if (t.desfecho === 'CRIADO') resultado.tarefasConcluidas += 1;
    else resultado.tarefasComFalha += 1;
  }
  return resultado;
}

export type ResultadoBipagem =
  | { tipo: 'recebida'; guia: GuiaLinha; statusAnterior: StatusGuia; tarefa: ResultadoTarefa | null; incluida: boolean; mensagem: string }
  | { tipo: 'ja_recebida'; guia: GuiaLinha; mensagem: string }
  | { tipo: 'nao_elegivel'; mensagem: string }
  | { tipo: 'aplis_indisponivel'; mensagem: string };

const resumoGuia = (g: { cod_requisicao: string; paciente_nome: string | null; convenio_nome: string | null; fonte_pagadora_nome?: string | null; clinica_nome?: string | null }) =>
  [g.cod_requisicao, g.paciente_nome, g.convenio_nome ?? g.fonte_pagadora_nome, g.clinica_nome].filter(Boolean).join(' · ');

function mensagemRecebida(guia: GuiaLinha, anterior: StatusGuia, incluida: boolean, tarefa: ResultadoTarefa | null): string {
  let m = `${resumoGuia(guia)}: marcada como Recebido.`;
  if (incluida) m = `${resumoGuia(guia)}: incluída na hora e marcada como Recebido.`;
  else if (anterior === 'devolvido') m = `${resumoGuia(guia)}: a guia voltou corrigida e foi marcada como Recebido.`;
  else if (anterior === 'nao_recebido') m = `${resumoGuia(guia)}: a guia chegou e foi marcada como Recebido.`;
  if (tarefa && tarefa.desfecho !== 'CRIADO') m += ` A tarefa do apLIS não foi concluída: ${tarefa.mensagem}`;
  return m;
}

export async function bipar(
  operador: OperadorGuias,
  codRequisicao: string,
  deps: DependenciasConferencia = dependenciasPadrao(),
): Promise<ResultadoBipagem> {
  const cod = codRequisicao.trim();
  if (!/^\d{13}$/.test(cod)) throw new ErroConferencia(422, 'O nº da requisição tem 13 dígitos.');

  let guia = await lerGuia(deps.cliente, { cod });
  let incluida = false;
  if (!guia) {
    let ficha: FichaAplis;
    try {
      ficha = await deps.fichaAoVivo(cod);
    } catch (e) {
      console.error('[guias/bipar] apLIS:', e instanceof Error ? e.message : e);
      return { tipo: 'aplis_indisponivel', mensagem: `A requisição ${cod} não está na fila e o apLIS não respondeu. Tente de novo em instantes.` };
    }
    const excluidas = await lerFontesExcluidas(deps.cliente);
    if (!entraNaFila(ficha.idFontePagadora, excluidas)) {
      const fonte = ficha.fontePagadora ? ` (${ficha.fontePagadora})` : '';
      return { tipo: 'nao_elegivel', mensagem: `A requisição ${cod}${fonte} não precisa de conferência de guia: a fonte pagadora não exige.` };
    }
    await registrarAdmissoes(
      [{
        codRequisicao: cod,
        idRequisicaoAplis: ficha.idRequisicao,
        pacienteNome: ficha.paciente,
        idFontePagadora: ficha.idFontePagadora,
        fontePagadoraNome: ficha.fontePagadora,
        idConvenio: ficha.idConvenio,
        convenioNome: ficha.convenio,
        admitidaEm: null,
        admitidaPorLogin: null,
        admitidaPorNome: null,
        clinicaId: ficha.clinicaId,
        clinicaNome: ficha.clinica,
      }],
      'bipagem',
      dependenciasRegistro(deps.cliente),
    );
    guia = await lerGuia(deps.cliente, { cod });
    if (!guia) throw new ErroConferencia(500, 'Não foi possível incluir a guia.');
    incluida = guia.status === 'aguardando';
  }

  if (guia.status === 'recebido') {
    return { tipo: 'ja_recebida', guia, mensagem: `${resumoGuia(guia)}: já estava como Recebido.` };
  }
  const r = await marcarStatus(operador, { guiaId: guia.id, statusEsperado: guia.status, statusNovo: 'recebido' }, deps);
  return {
    tipo: 'recebida',
    guia: r.guia,
    statusAnterior: r.statusAnterior,
    tarefa: r.tarefa,
    incluida,
    mensagem: mensagemRecebida(r.guia, r.statusAnterior, incluida, r.tarefa),
  };
}

/**
 * "Tentar de novo": cria a tarefa que falhou (ou ficou pendente) ou conclui a que ficou aberta.
 * Tarefa INCERTA só com `confirmoNoAplis` (a pessoa conferiu que ela não existe no apLIS).
 */
export async function retentarTarefa(
  operador: OperadorGuias,
  guiaId: string,
  confirmoNoAplis: boolean,
  deps: DependenciasConferencia = dependenciasPadrao(),
): Promise<{ guia: GuiaLinha; tarefa: ResultadoTarefa }> {
  const guia = await lerGuia(deps.cliente, { id: guiaId });
  if (!guia) throw new ErroConferencia(404, 'Guia não encontrada.');

  if (guia.status === 'recebido' && guia.tarefa_situacao === 'criada' && guia.tarefa_cod_aplis) {
    const tarefa = await finalizarTarefaGuia(
      { guiaId, codTarefa: guia.tarefa_cod_aplis, observacao: montarObsConclusao(guia.conferida_em ?? new Date(), operador.nome), usuarioId: operador.id },
      deps.tarefas,
    );
    return { guia: (await lerGuia(deps.cliente, { id: guiaId })) ?? guia, tarefa };
  }

  if (!ehOcorrencia(guia.status)) throw new ErroConferencia(409, `A guia está como ${ROTULO_STATUS[guia.status]}: não há tarefa a criar.`);
  const pode = guia.tarefa_situacao === 'falhou' || guia.tarefa_situacao === 'pendente' || (guia.tarefa_situacao === 'incerta' && confirmoNoAplis);
  if (!pode) {
    throw new ErroConferencia(
      409,
      guia.tarefa_situacao === 'incerta'
        ? 'Confira no apLIS se a tarefa foi criada antes de tentar de novo.'
        : 'Esta guia não tem tarefa para tentar de novo.',
    );
  }

  const { data: ev, error: evErr } = await deps.cliente
    .from('guia_eventos')
    .select('id')
    .eq('guia_id', guiaId)
    .eq('tipo', 'status')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (evErr || !ev) throw new ErroConferencia(500, 'Não foi possível ler o histórico da guia.');
  const eventoId = Number((ev as { id: number }).id);

  if (guia.tarefa_situacao === 'incerta') {
    // A pessoa conferiu no apLIS: a tentativa incerta deixa de travar (fica registrado quem liberou).
    const { error } = await deps.cliente
      .from('guia_tarefas_aplis')
      .update({ estado: 'NAO_ENVIADO', erro: `Liberada por ${operador.nome} após conferir no apLIS que a tarefa não existe.` })
      .eq('evento_id', eventoId)
      .eq('acao', 'criar')
      .eq('estado', 'INCERTO');
    if (error) throw new ErroConferencia(500, 'Não foi possível liberar a tentativa anterior.');
  }

  // Repete o destino da última tentativa deste evento (sem registro, ou o setor 37 descontinuado:
  // o padrão da guia).
  const { data: ultima } = await deps.cliente
    .from('guia_tarefas_aplis')
    .select('destino')
    .eq('evento_id', eventoId)
    .eq('acao', 'criar')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  const destino = destinoGravado((ultima as { destino?: unknown } | null)?.destino) ?? destinoDaEscolha(destinoPadrao(guia), guia);

  const tarefa = await criarTarefaGuia(
    { guiaId, eventoId, codRequisicao: guia.cod_requisicao, tipo: TIPO_TAREFA[guia.status], mensagem: mensagemDaTarefa(guia, guia.status), usuarioId: operador.id, destino },
    deps.tarefas,
  );
  return { guia: (await lerGuia(deps.cliente, { id: guiaId })) ?? guia, tarefa };
}

/** Setor 37 (Protocolo): destino descontinuado em 08/12/2026; tentativas antigas usam o padrão. */
const SETOR_PROTOCOLO_DESCONTINUADO = 37;

/** Destino guardado em guia_tarefas_aplis.destino; inválido, ausente ou setor 37 = null (usar o padrão). */
export function destinoGravado(v: unknown): DestinoTarefa | null {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const nome = typeof o.nome === 'string' ? o.nome : undefined;
  if (Number(o.codSetor) === SETOR_PROTOCOLO_DESCONTINUADO) return null;
  if (Number.isInteger(o.codSetor) && Number(o.codSetor) > 0) return { codSetor: Number(o.codSetor), nome };
  if (Number.isInteger(o.idDestinatario) && Number(o.idDestinatario) > 0) return { idDestinatario: Number(o.idDestinatario), nome };
  if (typeof o.loginAplis === 'string' && o.loginAplis.trim()) return { loginAplis: o.loginAplis.trim(), nome };
  return null;
}

async function lerFicha(s: SessaoAplisSite, codRequisicao: string): Promise<FichaAplis> {
  const resp = await s.post('/areas/admissao/admissao-ajax.php', 'dadosRequisicao', { codBarra: codRequisicao, pesqID: '' });
  const corpo = (await resp.json().catch(() => null)) as { sucesso?: boolean; msg?: string; dados?: Record<string, unknown> } | null;
  if (!corpo?.sucesso || !corpo.dados) throw new Error(`dadosRequisicao: ${String(corpo?.msg ?? 'sem dados').slice(0, 200)}`);
  return fichaDosDados(codRequisicao, corpo.dados);
}

/** admissao-ajax?f=dadosRequisicao com a conta de serviço do site (só leitura). */
export async function fichaAoVivo(codRequisicao: string): Promise<FichaAplis> {
  return SessaoAplisSite.com((s) => lerFicha(s, codRequisicao));
}

/** Várias fichas numa sessão só; a que falhar volta como Error (as outras seguem). */
export async function fichasAoVivo(cods: string[]): Promise<Map<string, FichaAplis | Error>> {
  return SessaoAplisSite.com(async (s) => {
    const saida = new Map<string, FichaAplis | Error>();
    for (const cod of cods) {
      saida.set(cod, await lerFicha(s, cod).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))));
    }
    return saida;
  });
}

export function fichaDosDados(codRequisicao: string, d: Record<string, unknown>): FichaAplis {
  const n = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const t = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
  return {
    idRequisicao: n(d.IdRequisicao),
    codRequisicao: t(d.CodRequisicao) ?? codRequisicao,
    paciente: t(d.NomPaciente),
    idFontePagadora: n(d.IdFontePagadora),
    fontePagadora: t(d.NomFontePagadora),
    idConvenio: n(d.IdConvenio),
    convenio: t(d.NomConvenio),
    clinicaId: n(d.IdLocalOrigem) || null,
    clinica: t(d.NomLocalOrigem),
  };
}
