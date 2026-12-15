// Gmail da conta fixa → chamados (D54, issue 37). A cada volta do relógio, até 10 e-mails:
// - o primeiro de uma conversa vira chamado (como o da tela: pendente, fora do Kanban, com a
//   triagem da EVA), com origem 'email' e a conversa do Gmail em id_externo;
// - uma resposta na mesma conversa vira comentário do chamado;
// - resposta automática, lista e remetente de fora do domínio sem conta no FlowLab ficam de fora.
// Quem pede: o usuário do FlowLab com esse e-mail, o membro da EVA com esse e-mail do Google ou,
// para o resto do domínio, o solicitante padrão de Configurações. Cada e-mail lido ganha o rótulo
// "EVA" no Gmail e uma linha em ti_agente_emails, com o que foi feito.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cabecalho, comentarioDoEmail, descricaoDoChamado, dominioDe, ehAutomatico, lerCorpoEmail, lerRemetente, respostaDoChamado,
  semHistorico, tituloDoEmail, type CabecalhoEmail, type ParteEmail,
} from '../../../../src/modules/eva/domain/google.js';
import { ErroGoogle, type ClienteGoogle } from './cliente.js';
import { lerMembrosGoogle } from './agenda.js';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const ROTULO = 'EVA';
export const EMAILS_POR_VOLTA = 10;
export const ORIGEM_EMAIL = 'email';
const DUPLICADA = '23505';

interface MensagemGmail { id: string; threadId: string; payload: ParteEmail & { headers?: CabecalhoEmail[] } }

export async function garantirRotulo(g: ClienteGoogle): Promise<string> {
  const { labels } = await g.chamar<{ labels?: { id: string; name: string }[] }>('gmail', `${GMAIL}/labels`);
  const achado = (labels ?? []).find((l) => l.name === ROTULO);
  if (achado) return achado.id;
  const novo = await g.chamar<{ id: string }>('gmail', `${GMAIL}/labels`, {
    metodo: 'POST', corpo: { name: ROTULO, labelListVisibility: 'labelShow', messageListVisibility: 'show' },
  });
  return novo.id;
}

/** "=?UTF-8?B?…?=": assunto com acento no cabeçalho. */
const cabecalhoUtf8 = (t: string) => (/^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${Buffer.from(t).toString('base64')}?=`);

/** A mensagem crua (RFC 2822) da resposta, na mesma conversa, marcada como automática. */
export function montarResposta(e: { de: string; para: string; assunto: string; messageId: string; referencias: string; texto: string }): string {
  const assunto = /^\s*re\s*:/i.test(e.assunto) ? e.assunto : `Re: ${e.assunto || 'seu pedido'}`;
  const corpo = Buffer.from(e.texto).toString('base64').replace(/.{1,76}/g, (l) => `${l}\r\n`);
  const linhas = [
    `From: ${e.de}`,
    `To: ${e.para}`,
    `Subject: ${cabecalhoUtf8(assunto)}`,
    ...(e.messageId ? [`In-Reply-To: ${e.messageId}`, `References: ${[e.referencias, e.messageId].filter(Boolean).join(' ')}`] : []),
    'Auto-Submitted: auto-replied',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    corpo,
  ];
  return Buffer.from(linhas.join('\r\n')).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

type Solicitante = { userId: string; semConta: boolean } | { motivo: string };

async function acharSolicitante(
  db: SupabaseClient, email: string, conta: string, padrao: string | null, membros: { user_id: string; google_email: string | null }[],
): Promise<Solicitante> {
  const { data, error } = await db
    .from('user_profiles')
    .select('id, deleted_at, disabled_at')
    .ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(10);
  if (error) throw new Error(error.message);
  const ativo = (data ?? []).find((p) => !p.deleted_at && !p.disabled_at);
  if (ativo) return { userId: ativo.id as string, semConta: false };
  const membro = membros.find((m) => m.google_email?.toLowerCase() === email);
  if (membro) return { userId: membro.user_id, semConta: false };
  if (dominioDe(email) !== dominioDe(conta)) return { motivo: 'Remetente de fora do domínio, sem conta no FlowLab com esse e-mail.' };
  if (!padrao) return { motivo: 'Remetente sem conta no FlowLab com esse e-mail, e sem solicitante padrão em EVA → Configurações.' };
  return { userId: padrao, semConta: true };
}

export interface ResultadoGmail { lidos: number; chamados: string[]; comentarios: number; ignorados: number; erros: string[]; pulado: string | null }

export async function lerCaixaDeEntrada(
  db: SupabaseClient,
  g: ClienteGoogle,
  cfg: { gmail_desde: string | null; gmail_solicitante_padrao: string | null },
  opcoes: { agora?: Date } = {},
): Promise<ResultadoGmail> {
  const agora = opcoes.agora ?? new Date();
  const r: ResultadoGmail = { lidos: 0, chamados: [], comentarios: 0, ignorados: 0, erros: [], pulado: null };
  // Primeira volta depois de ligar: marca a hora e não lê a caixa antiga.
  if (!cfg.gmail_desde) {
    await db.from('ti_agente_config').update({ gmail_desde: agora.toISOString() }).eq('id', true);
    return { ...r, pulado: 'Gmail ligado agora: a partir daqui, cada e-mail novo vira chamado.' };
  }
  const desde = Math.floor(Date.parse(cfg.gmail_desde) / 1000);
  const p = new URLSearchParams({ q: `-from:me -label:${ROTULO} after:${desde}`, maxResults: String(EMAILS_POR_VOLTA) });
  const lista = await g.chamar<{ messages?: { id: string; threadId: string }[] }>('gmail', `${GMAIL}/messages?${p}`);
  const ids = (lista.messages ?? []).reverse(); // o Gmail lista do mais novo; trata do mais antigo
  if (ids.length === 0) return r;

  const rotulo = await garantirRotulo(g);
  const membros = (await lerMembrosGoogle(db)) ?? [];
  const marcar = (id: string) => g.chamar('gmail', `${GMAIL}/messages/${id}/modify`, { metodo: 'POST', corpo: { addLabelIds: [rotulo] } });

  for (const { id } of ids) {
    const { data: lido } = await db.from('ti_agente_emails').select('gmail_id').eq('gmail_id', id).maybeSingle();
    if (lido) {
      await marcar(id);
      continue;
    }
    const m = await g.chamar<MensagemGmail>('gmail', `${GMAIL}/messages/${id}?format=full`);
    const h = m.payload.headers ?? [];
    const assunto = cabecalho(h, 'Subject');
    const remetente = lerRemetente(cabecalho(h, 'From'));
    const registro = { gmail_id: m.id, thread_id: m.threadId, remetente: remetente?.email ?? null, assunto: assunto.slice(0, 300) };
    r.lidos += 1;

    const ignorar = async (motivo: string) => {
      await db.from('ti_agente_emails').insert({ ...registro, resultado: 'ignorado', motivo });
      r.ignorados += 1;
    };

    try {
      if (!remetente) { await ignorar('Sem remetente.'); await marcar(id); continue; }
      if (remetente.email === g.conta) { await ignorar('Enviado pela própria conta da TI.'); await marcar(id); continue; }
      if (ehAutomatico(h, remetente.email)) { await ignorar('Resposta automática, lista ou robô.'); await marcar(id); continue; }

      const quem = await acharSolicitante(db, remetente.email, g.conta, cfg.gmail_solicitante_padrao, membros);
      if ('motivo' in quem) { await ignorar(quem.motivo); await marcar(id); continue; }

      const corpo = lerCorpoEmail(m.payload);
      const texto = semHistorico(corpo.texto, assunto);
      const { data: existente, error: eEx } = await db
        .from('it_requests').select('id, codigo').eq('origem', ORIGEM_EMAIL).eq('id_externo', m.threadId).maybeSingle();
      if (eEx) throw new Error(eEx.message);

      if (existente) {
        const { error } = await db.from('it_task_comments').insert({
          task_id: existente.id, user_id: quem.userId, content: comentarioDoEmail({ nome: remetente.nome, texto, anexos: corpo.anexos }),
        });
        if (error) throw new Error(error.message);
        await db.from('ti_agente_emails').insert({ ...registro, resultado: 'comentario', chamado_id: existente.id });
        r.comentarios += 1;
        await marcar(id);
        continue;
      }

      const { data: novo, error: eNovo } = await db
        .from('it_requests')
        .insert({
          title: tituloDoEmail(assunto, texto),
          description: descricaoDoChamado({ nome: remetente.nome, email: remetente.email, texto, anexos: corpo.anexos, semConta: quem.semConta }),
          request_type: 'suporte',
          priority: 'medium',
          requested_by: quem.userId,
          kanban_hidden: true,
          origem: ORIGEM_EMAIL,
          id_externo: m.threadId,
        })
        .select('id, codigo')
        .single();
      // Duas mensagens da mesma conversa na mesma volta: a segunda acha o chamado na próxima.
      if (eNovo?.code === DUPLICADA) continue;
      if (eNovo) throw new Error(eNovo.message);

      let motivo: string | null = null;
      try {
        await g.chamar('gmail', `${GMAIL}/messages/send`, {
          metodo: 'POST',
          corpo: {
            threadId: m.threadId,
            raw: montarResposta({
              de: g.conta, para: remetente.email, assunto, messageId: cabecalho(h, 'Message-ID'), referencias: cabecalho(h, 'References'),
              texto: respostaDoChamado(remetente.nome, novo.codigo as string),
            }),
          },
        });
      } catch (e) {
        motivo = `A confirmação por e-mail não saiu: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
      }
      await db.from('ti_agente_emails').insert({ ...registro, resultado: 'chamado', chamado_id: novo.id, motivo });
      r.chamados.push(novo.codigo as string);
      await marcar(id);
    } catch (e) {
      // O Google fora do ar ou sem permissão para tudo: para a volta e aparece em Configurações.
      if (e instanceof ErroGoogle) throw e;
      const erro = e instanceof Error ? e.message : String(e);
      r.erros.push(`${assunto || id}: ${erro}`);
      await db.from('ti_agente_emails').insert({ ...registro, resultado: 'erro', motivo: erro.slice(0, 300) });
      await marcar(id);
    }
  }
  return r;
}
