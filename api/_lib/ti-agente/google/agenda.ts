// Google Agenda na EVA (D52 e D55, issue 37):
// - o "fora do escritório" de cada membro vira ausência (de hora em hora, no relógio);
// - a reunião da equipe de hoje, na agenda da conta fixa, dá a hora real da pauta;
// - a reunião com Meet, criada na agenda da conta fixa, com convite para quem tem e-mail do Google.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeSP, somarDias } from '../../../../src/modules/eva/domain/datas.js';
import {
  DIAS_AUSENCIA_AGENDA, ausenciaDaAgenda, emSP, planoDaAusencia, reuniaoDeHoje,
  type EventoAgenda, type ReuniaoNaAgenda, type ReuniaoValidada,
} from '../../../../src/modules/eva/domain/google.js';
import { ErroGoogle, type ClienteGoogle } from './cliente.js';

const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export async function listarEventos(
  g: ClienteGoogle,
  e: { de: Date; ate: Date; como?: string; tipos?: string[] },
): Promise<EventoAgenda[]> {
  const p = new URLSearchParams({ timeMin: e.de.toISOString(), timeMax: e.ate.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
  for (const t of e.tipos ?? []) p.append('eventTypes', t);
  const r = await g.chamar<{ items?: EventoAgenda[] }>('agenda', `${CAL}?${p}`, { como: e.como });
  return r.items ?? [];
}

// ── Membros com e-mail do Google ─────────────────────────────────────────────

export interface MembroGoogle {
  id: string;
  user_id: string;
  nome: string;
  google_email: string | null;
  ausente_de: string | null;
  ausente_ate: string | null;
  ausencia_google: string | null;
}

/**
 * Os membros ativos com as colunas do Google. null = a migration de D51 não foi aplicada: quem
 * chama segue sem o Google, e nada do que já existia quebra por falta de coluna.
 */
export async function lerMembrosGoogle(db: SupabaseClient): Promise<MembroGoogle[] | null> {
  const { data, error } = await db
    .from('ti_agente_membros')
    .select('id, user_id, ativo, google_email, ausente_de, ausente_ate, ausencia_google, perfil:user_profiles!ti_agente_membros_user_id_fkey(name, deleted_at, disabled_at)');
  if (error) return null;
  type Linha = Omit<MembroGoogle, 'nome'> & { ativo: boolean; perfil: { name: string; deleted_at: string | null; disabled_at: string | null } | null };
  return ((data ?? []) as unknown as Linha[])
    .filter((m) => m.ativo && m.perfil && !m.perfil.deleted_at && !m.perfil.disabled_at)
    .map(({ ativo: _a, perfil, ...m }) => ({ ...m, nome: perfil!.name }));
}

// ── "Fora do escritório" → ausência (D52) ────────────────────────────────────

export interface ResultadoAusencias { lidos: number; gravadas: number; limpas: number; erros: string[] }

export async function sincronizarAusencias(db: SupabaseClient, g: ClienteGoogle, opcoes: { agora?: Date } = {}): Promise<ResultadoAusencias> {
  const agora = opcoes.agora ?? new Date();
  const hoje = hojeSP(agora);
  const membros = (await lerMembrosGoogle(db)) ?? [];
  const r: ResultadoAusencias = { lidos: 0, gravadas: 0, limpas: 0, erros: [] };
  for (const m of membros.filter((x) => !!x.google_email)) {
    let eventos: EventoAgenda[];
    try {
      eventos = await listarEventos(g, {
        como: m.google_email!, tipos: ['outOfOffice'], de: emSP(hoje, '00:00'), ate: emSP(somarDias(hoje, DIAS_AUSENCIA_AGENDA + 1), '00:00'),
      });
    } catch (e) {
      // Um e-mail errado não para os outros; o erro aparece em Configurações.
      if (!(e instanceof ErroGoogle)) throw e;
      r.erros.push(`${m.nome}: ${e.message}`);
      continue;
    }
    r.lidos += 1;
    const plano = planoDaAusencia(m, ausenciaDaAgenda(eventos, hoje), hoje);
    if (plano.acao === 'nada') continue;
    const mudanca = plano.acao === 'gravar'
      ? { ausente_de: plano.de, ausente_ate: plano.ate, ausencia_motivo: plano.motivo, ausencia_google: plano.marca }
      : { ausente_de: null, ausente_ate: null, ausencia_motivo: null, ausencia_google: null };
    const { error } = await db.from('ti_agente_membros').update(mudanca).eq('id', m.id);
    if (error) throw new Error(error.message);
    if (plano.acao === 'gravar') r.gravadas += 1;
    else r.limpas += 1;
  }
  return r;
}

// ── A reunião da equipe de hoje (D52) ────────────────────────────────────────

export async function reuniaoNaAgenda(g: ClienteGoogle, titulo: string, agora = new Date()): Promise<ReuniaoNaAgenda | null> {
  const hoje = hojeSP(agora);
  const eventos = await listarEventos(g, { de: emSP(hoje, '00:00'), ate: emSP(somarDias(hoje, 1), '00:00') });
  return reuniaoDeHoje(eventos, titulo, hoje);
}

// ── Reunião com Meet (D55) ───────────────────────────────────────────────────

export interface ReuniaoCriada { id: string; link: string | null; agenda: string | null }

/** Cria o evento na agenda da conta fixa, com Meet, e manda o convite (sendUpdates=all). */
export async function criarReuniao(
  g: ClienteGoogle,
  r: ReuniaoValidada,
  e: { convidados: string[]; descricao: string },
): Promise<ReuniaoCriada> {
  const evento = await g.chamar<EventoAgenda & { conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] } }>(
    'agenda',
    `${CAL}?conferenceDataVersion=1&sendUpdates=all`,
    {
      metodo: 'POST',
      corpo: {
        summary: r.titulo,
        description: e.descricao,
        start: { dateTime: r.inicioISO, timeZone: 'America/Sao_Paulo' },
        end: { dateTime: r.fimISO, timeZone: 'America/Sao_Paulo' },
        attendees: [...new Set(e.convidados.map((x) => x.toLowerCase()))].map((email) => ({ email })),
        conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      },
    },
  );
  const video = evento.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? null;
  return { id: evento.id, link: evento.hangoutLink ?? video, agenda: evento.htmlLink ?? null };
}
