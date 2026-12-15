// Reunião com Meet pela conta fixa da TI (D55, issue 37), pedida no WhatsApp (com SIM) ou no chat
// (com o botão do cartão). Quem tem e-mail do Google na aba Membros recebe o convite; quem pediu
// também. O evento fica na agenda da conta fixa, que organiza (e grava, pela licença dela).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  descreverConvidados, explicarErroGoogle, quandoDaReuniao, validarPedidoReuniao, MAX_CONVIDADOS, type ReuniaoValidada,
} from '../../../../src/modules/eva/domain/google.js';
import { juntarNomes, primeiroNome } from '../../../../src/modules/eva/domain/pessoas.js';
import { ErroGoogle, clienteGoogle, registrarGoogle, type ClienteGoogle } from './cliente.js';
import { criarReuniao, lerMembrosGoogle } from './agenda.js';

export const SEM_GOOGLE = 'Ainda não consigo marcar reuniões: o Google da EVA não está configurado.';

export interface PedidoDeReuniao {
  /** Quem pede (user_id e nome): entra como convidado, se tiver e-mail do Google. */
  quem: { userId: string; nome: string };
  titulo: string;
  /** "AAAA-MM-DDTHH:MM", em Brasília. */
  inicio: string;
  /** Minutos; 0 = 30. */
  duracao: number;
  /** user_id dos membros citados. */
  convidados: string[];
}

export interface ReuniaoPreparada {
  reuniao: ReuniaoValidada;
  conta: string;
  /** Os e-mails do convite (os citados com e-mail do Google e quem pediu). */
  emails: string[];
  /** Os nomes dos citados que recebem o convite e dos que ficam sem (sem e-mail do Google). */
  com: string[];
  sem: string[];
  /** Quem pediu não tem e-mail do Google: o convite não chega para ele, mas o link vai na resposta. */
  quemSemEmail: boolean;
}

/** Confere o pedido e acha os e-mails. Não cria nada: isso é depois do SIM ou do botão. */
export async function prepararReuniao(
  db: SupabaseClient, p: PedidoDeReuniao, agora = new Date(), cliente?: ClienteGoogle | null,
): Promise<ReuniaoPreparada | { erro: string }> {
  const g = cliente === undefined ? clienteGoogle() : cliente;
  const membros = g ? await lerMembrosGoogle(db) : null;
  if (!g || !membros) return { erro: SEM_GOOGLE };
  const porUsuario = new Map(membros.map((m) => [m.user_id, m]));
  const citados = [...new Set(p.convidados)].filter((id) => id !== p.quem.userId && porUsuario.has(id)).slice(0, MAX_CONVIDADOS);
  const titulo = p.titulo.trim()
    || (citados.length ? `Reunião com ${juntarNomes(citados.map((id) => primeiroNome(porUsuario.get(id)!.nome)))}` : 'Reunião da TI');
  const v = validarPedidoReuniao({ titulo, inicio: p.inicio, duracao: p.duracao }, agora);
  if ('erro' in v) return v;
  const com = citados.filter((id) => !!porUsuario.get(id)!.google_email);
  const sem = citados.filter((id) => !porUsuario.get(id)!.google_email);
  const emailDeQuem = porUsuario.get(p.quem.userId)?.google_email ?? null;
  return {
    reuniao: v,
    conta: g.conta,
    emails: [...com.map((id) => porUsuario.get(id)!.google_email!), ...(emailDeQuem ? [emailDeQuem] : [])],
    com: com.map((id) => porUsuario.get(id)!.nome),
    sem: sem.map((id) => porUsuario.get(id)!.nome),
    quemSemEmail: !emailDeQuem,
  };
}

/** A prévia, para o WhatsApp: o que vai ser criado e para quem vai o convite. */
export function descreverPreparada(r: ReuniaoPreparada): string[] {
  return [
    `Vou criar a reunião "${r.reuniao.titulo}", com Meet, na agenda da TI (${r.conta}):`,
    quandoDaReuniao(r.reuniao),
    ...descreverConvidados(r.com, r.sem),
    ...(r.quemSemEmail ? ['Você não tem e-mail do Google na aba Membros: o convite não chega para você, mas o link vem aqui.'] : []),
  ];
}

export interface ReuniaoFeita { link: string | null; agenda: string | null }

/** Cria de fato. O erro do Google vira texto e vai para Configurações (saúde das integrações). */
export async function criarReuniaoPedida(
  db: SupabaseClient, r: Pick<ReuniaoPreparada, 'reuniao' | 'emails'>, pedidoPor: string, cliente?: ClienteGoogle | null,
): Promise<ReuniaoFeita | { erro: string }> {
  const g = cliente === undefined ? clienteGoogle() : cliente;
  if (!g) return { erro: SEM_GOOGLE };
  try {
    const feita = await criarReuniao(g, r.reuniao, { convidados: r.emails, descricao: `Marcada pela EVA a pedido de ${pedidoPor || 'alguém da TI'}.` });
    await registrarGoogle(db, null);
    return { link: feita.link, agenda: feita.agenda };
  } catch (e) {
    if (!(e instanceof ErroGoogle)) throw e;
    await registrarGoogle(db, e.message);
    return { erro: `Não consegui criar a reunião: ${explicarErroGoogle(e.message)}` };
  }
}

/** A confirmação, para o WhatsApp. */
export function textoReuniaoFeita(r: ReuniaoValidada, f: ReuniaoFeita): string {
  return [
    'Pronto, reunião criada ✅',
    `${r.titulo}: ${quandoDaReuniao(r)}`,
    f.link ? `Meet: ${f.link}` : 'O link do Meet está no evento da agenda da TI.',
    'Quem tem e-mail do Google recebe o convite por e-mail.',
  ].join('\n');
}
