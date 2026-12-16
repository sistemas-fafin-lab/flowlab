// Ações da Situação de Guias: POST /api/faturamento/guias-* com o token da sessão.
// A leitura das guias é direta no Supabase (RLS); toda escrita passa por aqui.

import { supabase } from '../../../lib/supabase';
import type { Guia } from '../types';
import type { EscolhaDestino, SetorGuia, StatusGuia } from '../utils/dominio';

/** Disparado depois de cada ação, para as telas e os contadores do menu recarregarem. */
export const EVENTO_GUIAS_ALTERADAS = 'flowlab:guias-alteradas';

export class ErroApiGuias extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

async function postar<T>(acao: string, corpo: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new ErroApiGuias(401, 'Sessão expirada. Faça login novamente.');
  const res = await fetch(`/api/faturamento/${acao}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (!res.ok || !body.success) throw new ErroApiGuias(res.status, body.error || 'Não foi possível concluir a ação.');
  return body;
}

const avisar = () => window.dispatchEvent(new Event(EVENTO_GUIAS_ALTERADAS));

export interface ResultadoTarefa {
  desfecho: 'CRIADO' | 'RECUSADO_SITE' | 'NAO_ENVIADO' | 'INCERTO' | 'BLOQUEADO' | 'SEM_AUDITORIA';
  codTarefa: string | null;
  mensagem: string;
}

export interface ResumoSincronizacao {
  status: 'ok' | 'recente' | 'nao_configurado' | 'erro';
  importadas: number;
  atualizadas: number;
  erro?: string;
}

export async function sincronizarGuias(): Promise<ResumoSincronizacao> {
  const r = await postar<{ resumo: ResumoSincronizacao }>('guias-sincronizar', {});
  return r.resumo;
}

export async function marcarGuia(
  guia: Pick<Guia, 'id' | 'status'>,
  statusNovo: StatusGuia,
  motivo?: string,
  destino?: EscolhaDestino,
): Promise<{ guia: Guia; tarefa: ResultadoTarefa | null }> {
  const r = await postar<{ guia: Guia; tarefa: ResultadoTarefa | null }>('guias-marcar', {
    guiaId: guia.id,
    statusEsperado: guia.status,
    statusNovo,
    motivo: motivo ?? null,
    destino: destino ?? null,
  });
  avisar();
  return r;
}

export interface UsuarioAplis {
  id: number;
  nome: string;
  login: string;
}

/** Usuários do apLIS para receber a tarefa (autocomplete do site; mínimo 3 letras). */
export async function buscarUsuariosAplis(termo: string): Promise<UsuarioAplis[]> {
  const r = await postar<{ usuarios: UsuarioAplis[] }>('guias-usuarios-aplis', { termo });
  return r.usuarios;
}

export async function marcarRecebidas(ids: string[]): Promise<{ marcadas: number; tarefasConcluidas: number; tarefasComFalha: number }> {
  const r = await postar<{ marcadas: number; tarefasConcluidas: number; tarefasComFalha: number }>('guias-marcar-recebidas', { ids });
  avisar();
  return r;
}

export type ResultadoBipagem =
  | { tipo: 'recebida'; guia: Guia; mensagem: string; tarefa: ResultadoTarefa | null; incluida: boolean }
  | { tipo: 'ja_recebida'; guia: Guia; mensagem: string }
  | { tipo: 'nao_elegivel' | 'aplis_indisponivel'; mensagem: string };

export async function biparGuia(codRequisicao: string): Promise<ResultadoBipagem> {
  const r = await postar<{ resultado: ResultadoBipagem }>('guias-bipar', { codRequisicao });
  if (r.resultado.tipo === 'recebida') avisar();
  return r.resultado;
}

export async function retentarTarefa(guiaId: string, confirmoNoAplis = false): Promise<{ guia: Guia; tarefa: ResultadoTarefa }> {
  const r = await postar<{ guia: Guia; tarefa: ResultadoTarefa }>('guias-tarefa-retentar', { guiaId, confirmoNoAplis });
  avisar();
  return r;
}

export async function importarGuias(desde: string, ate: string) {
  const r = await postar<{ resumos: (ResumoSincronizacao & { fonte: string; lidas: number })[] }>('guias-importar', { desde, ate });
  avisar();
  return r.resumos;
}

export interface PreviaEnvio {
  cod: string;
  paciente: string | null;
  convenio: string | null;
  clinica: string | null;
  reenvio: boolean;
}

/** Um bipe no envio do Atendimento: a guia pode entrar? Não grava nada. */
/** Prévia de um bipe e o setor do envio de quem bipa (Admissão se a pessoa usa o sistema de Admissão). */
export async function previaEnvio(
  codRequisicao: string,
): Promise<{ resultado: { ok: true; previa: PreviaEnvio } | { ok: false; mensagem: string }; setor: SetorGuia }> {
  return postar('guias-envio-previa', { codRequisicao });
}

/** Setor dos envios de quem está logado (prévia sem requisição). */
export async function setorDoMeuEnvio(): Promise<SetorGuia> {
  const r = await postar<{ setor: SetorGuia }>('guias-envio-previa', {});
  return r.setor;
}

export async function enviarGuias(codsRequisicao: string[]): Promise<{ setor: SetorGuia; enviadas: number; reenviadas: number; recusadas: { cod: string; motivo: string }[] }> {
  const r = await postar<{ setor: SetorGuia; enviadas: number; reenviadas: number; recusadas: { cod: string; motivo: string }[] }>('guias-enviar', { codsRequisicao });
  avisar();
  return r;
}

export interface ComparacaoSetor {
  login: string;
  nomeAplis: string | null;
  setoresAplis: string[];
  nomeFlow: string | null;
  cargoFlow: string | null;
  setorAplis: SetorGuia | null;
  setorFlow: SetorGuia | null;
  setor: SetorGuia | null;
  diverge: boolean;
}

export async function compararSetores(): Promise<{ usuarios: ComparacaoSetor[]; aplisDisponivel: boolean }> {
  return postar<{ usuarios: ComparacaoSetor[]; aplisDisponivel: boolean }>('guias-setores-usuarios', {});
}
