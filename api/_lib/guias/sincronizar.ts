// api/_lib/guias/sincronizar.ts
// Leituras que alimentam a fila de guias, com log em guia_importacoes:
//   reconciliarBackup     backup do apLIS (bdlab, ~1 dia de atraso), DESLIGADO (BACKUP_APLIS_ATIVO):
//                         devolve 'nao_configurado' sem ler nada;
//   sincronizarAdmissao   banco do sistema de Admissão, DESLIGADO (bancoAdmissao.ts, ADMISSAO_ATIVA):
//                         devolve 'nao_configurado' sem ler nada.
// Com as duas desligadas, a única entrada da fila é o envio bipado (envio.ts). Religadas, as telas
// disparam e a trava do banco limita a uma leitura a cada 5 min. Falha de leitura nunca derruba a tela: vira `erro` no resumo e no log,
// e a próxima leitura recomeça da mesma marca d'água.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrigemGuia } from '../../../src/modules/guias/utils/dominio.js';
import { describeError } from '../errors.js';
import { getSupabaseAdminClient } from '../supabase.js';
import { bancoAdmissaoConfigurado, inicioDaLeitura, lerAdmissoes, type LeituraAdmissao } from './bancoAdmissao.js';
import { completarClinicas } from './clinicas.js';
import { lerBackupAplis, SOBREPOSICAO_DIAS, type LeituraBackup } from './backupAplis.js';
import { registrarAdmissoes, type AdmissaoLida, type ResumoRegistro } from './registrarAdmissoes.js';

export type Fonte = 'admissao' | 'aplis';
export type Disparo = 'tela' | 'rotina' | 'manual';

/** Leitura do backup do apLIS desligada em 17/12/2026: a fila só recebe guias pelo bipe. */
export const BACKUP_APLIS_ATIVO = false;

export const INTERVALO_TELA_S = 5 * 60;
const DIA_MS = 24 * 60 * 60 * 1000;
/** A fila do apLIS começa nas admissões de 11/12/2026 (Brasília): nada antes disso é lido. */
export const INICIO_FILA_APLIS = new Date('2026-12-11T00:00:00-03:00');
/** Primeira leitura do banco da Admissão, sem marca d'água: os últimos 2 dias. */
const PRIMEIRA_LEITURA_MS = 2 * DIA_MS;

export interface ResumoSincronizacao extends ResumoRegistro {
  fonte: Fonte;
  status: 'ok' | 'recente' | 'nao_configurado' | 'erro';
  erro?: string;
  truncado?: boolean;
}

export interface DependenciasSincronizacao {
  agora(): Date;
  configurado(fonte: Fonte): boolean;
  reservar(fonte: Fonte, intervaloSegundos: number): Promise<{ reservado: boolean; marcaDagua: string | null }>;
  concluir(fonte: Fonte, marcaDagua: string | null): Promise<void>;
  abrirLog(fonte: Fonte, disparo: Disparo, usuarioId: string | null, de: Date, ate: Date): Promise<number | null>;
  fecharLog(id: number | null, resumo: ResumoSincronizacao): Promise<void>;
  lerAdmissoes(desde: Date, ate: Date): Promise<LeituraAdmissao>;
  lerBackup(desde: Date, ate: Date): Promise<LeituraBackup>;
  registrar(admissoes: AdmissaoLida[], origem: OrigemGuia): Promise<ResumoRegistro>;
  /** Preenche a Clínica das guias sem nome (backup do apLIS); devolve quantas preencheu. */
  completarClinicas?(): Promise<number>;
}

/** Falha aqui não derruba a leitura: a próxima tenta de novo. */
async function completarSemFalhar(deps: DependenciasSincronizacao): Promise<void> {
  if (!deps.completarClinicas || !deps.configurado('aplis')) return;
  try {
    await deps.completarClinicas();
  } catch (e) {
    console.error('[guias/completarClinicas]', describeError(e));
  }
}

const vazio = (fonte: Fonte, status: ResumoSincronizacao['status'], erro?: string): ResumoSincronizacao => ({
  fonte, status, lidas: 0, importadas: 0, atualizadas: 0, readmissoes: 0, ignoradas: 0, ...(erro ? { erro } : {}),
});

function somar(a: ResumoRegistro, b: ResumoRegistro): ResumoRegistro {
  return {
    lidas: a.lidas + b.lidas,
    importadas: a.importadas + b.importadas,
    atualizadas: a.atualizadas + b.atualizadas,
    readmissoes: a.readmissoes + b.readmissoes,
    ignoradas: a.ignoradas + b.ignoradas,
  };
}

export interface OpcoesSincronizacao {
  disparo: Disparo;
  usuarioId?: string | null;
  /** Intervalo mínimo entre leituras; 0 força. Padrão: 5 min para a tela, 0 para rotina/manual. */
  intervaloSegundos?: number;
  /** Intervalo explícito (reprocessamento manual); sem ele, a leitura parte da marca d'água. */
  desde?: Date;
  ate?: Date;
}

export async function sincronizarAdmissao(
  opcoes: OpcoesSincronizacao,
  deps: DependenciasSincronizacao = dependenciasPadrao(),
): Promise<ResumoSincronizacao> {
  if (!deps.configurado('admissao')) return vazio('admissao', 'nao_configurado');
  const intervalo = opcoes.intervaloSegundos ?? (opcoes.disparo === 'tela' ? INTERVALO_TELA_S : 0);
  const reserva = await deps.reservar('admissao', intervalo);
  if (!reserva.reservado) return vazio('admissao', 'recente');

  const agora = deps.agora();
  const ate = opcoes.ate ?? agora;
  const desde = opcoes.desde ?? inicioDaLeitura(reserva.marcaDagua, new Date(agora.getTime() - PRIMEIRA_LEITURA_MS), agora);
  const log = await deps.abrirLog('admissao', opcoes.disparo, opcoes.usuarioId ?? null, desde, ate);
  let resumo: ResumoSincronizacao;
  try {
    const leitura = await deps.lerAdmissoes(desde, ate);
    const registro = await deps.registrar(leitura.admissoes, 'admissao');
    await deps.concluir('admissao', leitura.novaMarca);
    resumo = { fonte: 'admissao', status: 'ok', ...registro, truncado: leitura.truncado };
    await completarSemFalhar(deps);
  } catch (e) {
    console.error('[guias/sincronizarAdmissao]', describeError(e));
    resumo = vazio('admissao', 'erro', 'Não foi possível ler o banco do sistema de Admissão.');
  }
  await deps.fecharLog(log, resumo);
  return resumo;
}

export async function reconciliarBackup(
  opcoes: OpcoesSincronizacao,
  deps: DependenciasSincronizacao = dependenciasPadrao(),
): Promise<ResumoSincronizacao> {
  if (!deps.configurado('aplis')) return vazio('aplis', 'nao_configurado');
  const intervalo = opcoes.intervaloSegundos ?? (opcoes.disparo === 'tela' ? INTERVALO_TELA_S : 0);
  const reserva = await deps.reservar('aplis', intervalo);
  if (!reserva.reservado) return vazio('aplis', 'recente');

  const agora = deps.agora();
  const ate = opcoes.ate ?? agora;
  const base = reserva.marcaDagua ? new Date(reserva.marcaDagua) : agora;
  const pedido = opcoes.desde ?? new Date(base.getTime() - SOBREPOSICAO_DIAS * DIA_MS);
  const desde = pedido < INICIO_FILA_APLIS ? INICIO_FILA_APLIS : pedido;
  const log = await deps.abrirLog('aplis', opcoes.disparo, opcoes.usuarioId ?? null, desde, ate);
  let resumo: ResumoSincronizacao;
  try {
    const leitura = await deps.lerBackup(desde, ate);
    if ('erro' in leitura) throw new Error(leitura.erro.mensagem);
    const adm = await deps.registrar(leitura.admissoes, 'aplis');
    const ext = await deps.registrar(leitura.pedidosExternos, 'pedido_externo');
    await deps.concluir('aplis', leitura.dadoAte);
    resumo = { fonte: 'aplis', status: 'ok', ...somar(adm, ext) };
    await completarSemFalhar(deps);
  } catch (e) {
    console.error('[guias/reconciliarBackup]', describeError(e));
    resumo = vazio('aplis', 'erro', 'Não foi possível ler o backup do apLIS.');
  }
  await deps.fecharLog(log, resumo);
  return resumo;
}

export function dependenciasPadrao(cliente: SupabaseClient = getSupabaseAdminClient()): DependenciasSincronizacao {
  return {
    agora: () => new Date(),
    configurado: (fonte) =>
      fonte === 'admissao'
        ? bancoAdmissaoConfigurado()
        : BACKUP_APLIS_ATIVO && Boolean(process.env.DB_HOST?.trim() && process.env.DB_USER?.trim()),
    async reservar(fonte, intervaloSegundos) {
      const { data, error } = await cliente.rpc('guia_reservar_sincronizacao', {
        p_fonte: fonte,
        p_intervalo_segundos: intervaloSegundos,
      });
      if (error) throw new Error(`guia_reservar_sincronizacao: ${error.message}`);
      const r = (data ?? {}) as { reservado?: boolean; marca_dagua?: string | null };
      return { reservado: Boolean(r.reservado), marcaDagua: r.marca_dagua ?? null };
    },
    async concluir(fonte, marcaDagua) {
      const { error } = await cliente.rpc('guia_concluir_sincronizacao', { p_fonte: fonte, p_marca_dagua: marcaDagua });
      if (error) throw new Error(`guia_concluir_sincronizacao: ${error.message}`);
    },
    async abrirLog(fonte, disparo, usuarioId, de, ate) {
      const { data, error } = await cliente
        .from('guia_importacoes')
        .insert({ fonte, disparo, usuario_id: usuarioId, intervalo_de: de.toISOString(), intervalo_ate: ate.toISOString() })
        .select('id')
        .single();
      if (error) {
        console.error('[guias/sincronizar] log:', error.message);
        return null;
      }
      return Number((data as { id: number }).id);
    },
    async fecharLog(id, resumo) {
      if (id === null) return;
      const { error } = await cliente
        .from('guia_importacoes')
        .update({
          finalizada_em: new Date().toISOString(),
          lidas: resumo.lidas,
          importadas: resumo.importadas,
          atualizadas: resumo.atualizadas + resumo.readmissoes,
          ignoradas: resumo.ignoradas,
          erro: resumo.erro ?? null,
        })
        .eq('id', id);
      if (error) console.error('[guias/sincronizar] log:', error.message);
    },
    lerAdmissoes,
    lerBackup: lerBackupAplis,
    registrar: (admissoes, origem) => registrarAdmissoes(admissoes, origem),
    completarClinicas: () => completarClinicas(cliente),
  };
}
