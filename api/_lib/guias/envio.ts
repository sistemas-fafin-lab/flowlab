// api/_lib/guias/envio.ts
// Envio bipado (Situação das guias → "Enviar ao Faturamento"): cada bipe passa
// pela prévia (a guia pode entrar? paciente, convênio e clínica para a lista), e o "Enviar" grava
// tudo de uma vez pela RPC guia_registrar_envio, com um envio_id só. A RPC repete as regras da
// prévia (avaliarEnvio): a prévia é só para a tela. O setor do envio é o de quem bipa: Admissão se
// a pessoa aparece no sistema de Admissão, senão Atendimento (setores.ts, setorDoEnvio).

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avaliarEnvio, ehCodRequisicao, type SetorGuia, type StatusGuia } from '../../../src/modules/guias/utils/dominio.js';
import { getSupabaseAdminClient } from '../supabase.js';
import type { OperadorGuias } from './autorizacao.js';
import { COLUNAS, erroDaRpc, ErroConferencia, fichasAoVivo, type FichaAplis, type GuiaLinha } from './conferencia.js';
import { entraNaFila, lerFontesExcluidas } from './registrarAdmissoes.js';
import { setorDoEnvio } from './setores.js';

export const MAX_ENVIO = 300;

export interface DependenciasEnvio {
  cliente: SupabaseClient;
  fichas(cods: string[]): Promise<Map<string, FichaAplis | Error>>;
  fontesExcluidas(): Promise<Set<number>>;
  setorDoEnvio(usuarioId: string): Promise<SetorGuia>;
}

export function dependenciasPadrao(cliente: SupabaseClient = getSupabaseAdminClient()): DependenciasEnvio {
  return { cliente, fichas: fichasAoVivo, fontesExcluidas: () => lerFontesExcluidas(cliente), setorDoEnvio: (id) => setorDoEnvio(id, cliente) };
}

export interface PreviaEnvio {
  cod: string;
  paciente: string | null;
  convenio: string | null;
  clinica: string | null;
  reenvio: boolean;
}

export type ResultadoPrevia = { ok: true; previa: PreviaEnvio } | { ok: false; mensagem: string };

async function guiasPorCod(cliente: SupabaseClient, cods: string[]): Promise<Map<string, GuiaLinha>> {
  if (!cods.length) return new Map();
  const { data, error } = await cliente.from('guias').select(COLUNAS).in('cod_requisicao', cods);
  if (error) throw new ErroConferencia(500, 'Não foi possível ler as guias.');
  return new Map(((data ?? []) as GuiaLinha[]).map((g) => [g.cod_requisicao, g]));
}

/** Uma ficha do apLIS serve para entrar no envio? Devolve o motivo da recusa, ou null. */
function recusaDaFicha(cod: string, ficha: FichaAplis | Error | undefined, excluidas: Set<number>): string | null {
  if (!ficha || ficha instanceof Error) return `Não encontramos a requisição ${cod} no apLIS (ou ele não respondeu). Confira o número.`;
  if (!entraNaFila(ficha.idFontePagadora, excluidas)) {
    return `A requisição ${cod}${ficha.fontePagadora ? ` (${ficha.fontePagadora})` : ''} não precisa de guia: a fonte pagadora não exige.`;
  }
  return null;
}

export async function previaEnvio(cod: string, deps: DependenciasEnvio = dependenciasPadrao()): Promise<ResultadoPrevia> {
  if (!ehCodRequisicao(cod)) throw new ErroConferencia(400, 'O nº da requisição tem 13 dígitos.');
  const guia = (await guiasPorCod(deps.cliente, [cod])).get(cod) ?? null;
  if (guia) {
    const a = avaliarEnvio({ status: guia.status as StatusGuia, setor: guia.setor as SetorGuia | null, envio_id: guia.envio_id, enviada_por_nome: guia.enviada_por_nome });
    if ('motivo' in a) return { ok: false, mensagem: `A requisição ${cod}: ${a.motivo}` };
    return { ok: true, previa: { cod, paciente: guia.paciente_nome, convenio: guia.convenio_nome ?? guia.fonte_pagadora_nome, clinica: guia.clinica_nome, reenvio: a.reenvio } };
  }
  const [fichas, excluidas] = await Promise.all([deps.fichas([cod]).catch(() => new Map<string, FichaAplis | Error>()), deps.fontesExcluidas()]);
  const ficha = fichas.get(cod);
  const recusa = recusaDaFicha(cod, ficha, excluidas);
  if (recusa || !ficha || ficha instanceof Error) return { ok: false, mensagem: recusa ?? '' };
  return { ok: true, previa: { cod, paciente: ficha.paciente, convenio: ficha.convenio ?? ficha.fontePagadora, clinica: ficha.clinica, reenvio: false } };
}

export interface ResultadoEnvio {
  envioId: string;
  setor: SetorGuia;
  enviadas: number;
  reenviadas: number;
  recusadas: { cod: string; motivo: string }[];
}

export async function enviar(operador: OperadorGuias, codsPedidos: string[], deps: DependenciasEnvio = dependenciasPadrao()): Promise<ResultadoEnvio> {
  const cods = [...new Set(codsPedidos.map((c) => c.trim()))].filter(ehCodRequisicao);
  if (!cods.length) throw new ErroConferencia(400, 'Bipe ao menos uma requisição.');
  if (cods.length > MAX_ENVIO) throw new ErroConferencia(400, `No máximo ${MAX_ENVIO} guias por envio.`);

  const existentes = await guiasPorCod(deps.cliente, cods);
  const novas = cods.filter((c) => !existentes.has(c));
  const [fichas, excluidas] = novas.length
    ? await Promise.all([deps.fichas(novas).catch(() => new Map<string, FichaAplis | Error>()), deps.fontesExcluidas()])
    : [new Map<string, FichaAplis | Error>(), new Set<number>()];

  const recusadas: ResultadoEnvio['recusadas'] = [];
  const linhas: Record<string, unknown>[] = [];
  for (const cod of cods) {
    if (existentes.has(cod)) {
      linhas.push({ cod_requisicao: cod });
      continue;
    }
    const ficha = fichas.get(cod);
    const recusa = recusaDaFicha(cod, ficha, excluidas);
    if (recusa || !ficha || ficha instanceof Error) {
      recusadas.push({ cod, motivo: recusa ?? '' });
      continue;
    }
    linhas.push({
      cod_requisicao: cod,
      id_requisicao_aplis: ficha.idRequisicao,
      paciente_nome: ficha.paciente,
      id_fonte_pagadora: ficha.idFontePagadora,
      fonte_pagadora_nome: ficha.fontePagadora,
      id_convenio: ficha.idConvenio,
      convenio_nome: ficha.convenio,
      clinica_id: ficha.clinicaId,
      clinica_nome: ficha.clinica,
    });
  }

  const envioId = randomUUID();
  const setor = await deps.setorDoEnvio(operador.id);
  const r: ResultadoEnvio = { envioId, setor, enviadas: 0, reenviadas: 0, recusadas };
  if (!linhas.length) return r;
  const { data, error } = await deps.cliente.rpc('guia_registrar_envio', { p_usuario_id: operador.id, p_envio_id: envioId, p_linhas: linhas, p_setor: setor });
  if (error) throw erroDaRpc(error, 'Não foi possível registrar o envio. Nada foi enviado: tente de novo ou avise o suporte.');
  for (const l of (data ?? []) as { cod_requisicao: string; resultado: string; motivo: string | null }[]) {
    if (l.resultado === 'enviada') r.enviadas += 1;
    else if (l.resultado === 'reenviada') r.reenviadas += 1;
    else recusadas.push({ cod: l.cod_requisicao, motivo: l.motivo ?? 'Recusada.' });
  }
  return r;
}
