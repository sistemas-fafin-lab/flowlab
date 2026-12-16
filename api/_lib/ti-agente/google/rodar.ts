// O Google no relógio da EVA (D51 a D54, issue 37). A cada volta (10 min):
// - Agenda: o "fora do escritório" vira ausência, de hora em hora;
// - Anotações do Meet: busca as novas de hora em hora e analisa uma pendente por volta;
// - Gmail: os e-mails novos viram chamados, a cada volta.
// Cada parte só roda ligada em Configurações e com o Google configurado na Vercel. O primeiro erro
// do Google vai para ti_agente_config.google_ultimo_erro (Configurações e saúde das integrações).
import type { SupabaseClient } from '@supabase/supabase-js';
import { ehDiaUtil, hojeSP } from '../../../../src/modules/eva/domain/datas.js';
import type { ResultadoAnalise } from '../analisarReuniao.js';
import type { Dependencias } from '../ia/gerarEstruturado.js';
import { clienteGoogle, registrarGoogle, type ClienteGoogle } from './cliente.js';
import { reuniaoNaAgenda, sincronizarAusencias, type ResultadoAusencias } from './agenda.js';
import { lerCaixaDeEntrada, type ResultadoGmail } from './gmail.js';
import { analisarUmaDoMeet, importarNotasDoMeet, type ResultadoNotas } from './notas.js';

export const HORA_MS = 60 * 60_000;

export interface ConfigGoogleEva {
  google_agenda_ativa: boolean;
  reuniao_agenda_titulo: string | null;
  google_notas_ativa: boolean;
  google_gmail_ativo: boolean;
  gmail_desde: string | null;
  gmail_solicitante_padrao: string | null;
  google_ausencias_em: string | null;
  google_notas_em: string | null;
}

/** As colunas de D51 numa leitura à parte: sem a migration (null), o resto da EVA segue igual. */
export async function lerConfigGoogleEva(db: SupabaseClient): Promise<ConfigGoogleEva | null> {
  const { data, error } = await db
    .from('ti_agente_config')
    .select('google_agenda_ativa, reuniao_agenda_titulo, google_notas_ativa, google_gmail_ativo, gmail_desde, gmail_solicitante_padrao, google_ausencias_em, google_notas_em')
    .eq('id', true)
    .maybeSingle();
  if (error || !data) return null;
  return data as ConfigGoogleEva;
}

const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));
const passouUmaHora = (ultima: string | null, agora: Date) => !ultima || agora.getTime() - Date.parse(ultima) >= HORA_MS;

export interface ResultadoGoogle {
  pulado: string | null;
  ausencias?: ResultadoAusencias | { erro: string };
  notas?: ResultadoNotas | { erro: string };
  analise?: ResultadoAnalise | null | { erro: string };
  gmail?: ResultadoGmail | { erro: string };
}

export async function rodarGoogle(
  db: SupabaseClient, ia: Dependencias, opcoes: { agora?: Date; cliente?: ClienteGoogle | null } = {},
): Promise<ResultadoGoogle> {
  const agora = opcoes.agora ?? new Date();
  const cfg = await lerConfigGoogleEva(db);
  if (!cfg) return { pulado: 'Sem as colunas do Google (migration 20261201162300 não aplicada).' };
  if (!cfg.google_agenda_ativa && !cfg.google_notas_ativa && !cfg.google_gmail_ativo) return { pulado: 'Google desligado em Configurações.' };
  const g = opcoes.cliente === undefined ? clienteGoogle() : opcoes.cliente;
  if (!g) return { pulado: 'Google não configurado na Vercel (GOOGLE_SA_CLIENT_EMAIL, GOOGLE_SA_PRIVATE_KEY e GOOGLE_EVA_CONTA).' };

  const r: ResultadoGoogle = { pulado: null };
  const erros: string[] = [];
  let falou = false;
  const marcar = (campo: 'google_ausencias_em' | 'google_notas_em') => db.from('ti_agente_config').update({ [campo]: agora.toISOString() }).eq('id', true);

  if (cfg.google_agenda_ativa && passouUmaHora(cfg.google_ausencias_em, agora)) {
    falou = true;
    try {
      const a = await sincronizarAusencias(db, g, { agora });
      r.ausencias = a;
      erros.push(...a.erros);
      await marcar('google_ausencias_em');
    } catch (e) {
      erros.push(mensagem(e));
      r.ausencias = { erro: mensagem(e) };
    }
  }

  if (cfg.google_notas_ativa && passouUmaHora(cfg.google_notas_em, agora)) {
    falou = true;
    try {
      r.notas = await importarNotasDoMeet(db, g, { agora });
      await marcar('google_notas_em');
    } catch (e) {
      erros.push(mensagem(e));
      r.notas = { erro: mensagem(e) };
    }
  }
  if (cfg.google_notas_ativa) {
    // A análise é da IA, não do Google: o erro dela fica na reunião, como nas do Granola.
    try {
      r.analise = await analisarUmaDoMeet(db, ia);
    } catch (e) {
      r.analise = { erro: mensagem(e) };
    }
  }

  if (cfg.google_gmail_ativo) {
    falou = true;
    try {
      r.gmail = await lerCaixaDeEntrada(db, g, cfg, { agora });
    } catch (e) {
      erros.push(mensagem(e));
      r.gmail = { erro: mensagem(e) };
    }
  }

  if (falou) await registrarGoogle(db, erros[0] ?? null, agora);
  return r;
}

/**
 * D52: a hora da reunião da equipe hoje, pela agenda da conta fixa. 'sem' = a agenda manda e hoje
 * não tem a reunião (desmarcada ou mudada de dia); null = vale o dia e a hora de Configurações
 * (agenda desligada, sem título ou o Google falhou).
 */
export async function horaDaReuniaoNaAgenda(db: SupabaseClient, agora = new Date(), cliente?: ClienteGoogle | null): Promise<{ hora: string } | 'sem' | null> {
  if (!ehDiaUtil(hojeSP(agora))) return null;
  const cfg = await lerConfigGoogleEva(db);
  const titulo = cfg?.reuniao_agenda_titulo?.trim();
  if (!cfg?.google_agenda_ativa || !titulo) return null;
  const g = cliente === undefined ? clienteGoogle() : cliente;
  if (!g) return null;
  try {
    const r = await reuniaoNaAgenda(g, titulo, agora);
    return r ? { hora: r.hora } : 'sem';
  } catch (e) {
    console.error('[EVA/google] reunião na agenda', e);
    return null;
  }
}
