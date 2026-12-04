// API Route: POST /api/ti/agente-perguntar — chat com a EVA (issue 16).
// Body: { pergunta, visao: 'team' | 'me', historico: [{ de: 'eva' | 'eu', texto }] }
// Exige canManageIT, ou um dos papéis da EVA (aprovar ou gestor). A fila do WhatsApp só entra no
// contexto do gestor (D24, D31), e só ele recebe avisos para confirmar: para uma pessoa (D32) ou
// para a equipe toda (D36), com quem recebe já conferido. Limite de 30 perguntas por pessoa por dia (RN17).
// Para o gestor, o sistema monta a pauta de 1:1 (D41), o planejamento da sprint (D47, com a
// redistribuição como cartões) e a pauta da reunião da equipe (D48).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../supabase.js';
import { autorizar, ehFalha, tem, tokenDoHeader } from '../ti-agente/autorizacao.js';
import { checarAvisoEquipe } from '../ti-agente/aviso.js';
import { lerContexto } from '../ti-agente/dados.js';
import { lerBlocoGestao, lerPautaUmAUm } from '../ti-agente/gestao.js';
import { gerarEstruturado } from '../ti-agente/ia/gerarEstruturado.js';
import { dependenciasIA } from '../ti-agente/servicos.js';
import { conhecimentoPara } from '../ti-agente/conhecimento.js';
import { lerPautaReuniao } from '../ti-agente/pauta.js';
import { lerBlocoVencimentos, veGastos } from '../ti-agente/vencimentos.js';
import { lerPlanejamento, propostasDaRedistribuicao } from '../ti-agente/planejamento.js';
import { montarTextoPlanejamento } from '../../../src/modules/eva/domain/planejamento.js';
import { quandoDaReuniao } from '../../../src/modules/eva/domain/google.js';
import { lerNomes } from '../ti-agente/dados.js';
import { prepararReuniao } from '../ti-agente/google/reuniao.js';
import {
  INSTRUCOES_CHAT, LIMITE_DIARIO, MAX_FILA, MAX_PERGUNTA, SchemaChat, montarContextoChat, montarConteudoChat, recortarParaVisao,
  validarRespostaChat, type AvisoChat, type MensagemFila, type MensagemHistorico, type PedidoReuniaoChat, type ReuniaoChat,
} from '../ti-agente/chat.js';

/** D55: o cartão da reunião, conferido aqui; o botão do cartão cria pela rota agente-google. Sem data, a IA já perguntou. */
async function cartaoDaReuniao(db: SupabaseClient, userId: string, pedido: PedidoReuniaoChat | null): Promise<ReuniaoChat | null> {
  if (!pedido?.inicio) return null;
  const nomes = await lerNomes(db, [userId]);
  const p = await prepararReuniao(db, { quem: { userId, nome: nomes[userId] ?? '' }, ...pedido });
  if ('erro' in p) return { ...pedido, bloqueio: p.erro };
  return {
    titulo: p.reuniao.titulo, inicio: `${p.reuniao.dia}T${p.reuniao.hora}`, duracao: p.reuniao.duracao, convidados: pedido.convidados,
    quando: quandoDaReuniao(p.reuniao), com: p.com, sem: p.sem, conta: p.conta, quemSemEmail: p.quemSemEmail,
  };
}

/** Meia-noite de hoje em Brasília (UTC−3), como instante ISO. */
function inicioDoDiaSP(agora = new Date()): string {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
  return new Date(`${dia}T03:00:00Z`).toISOString();
}

const horaSP = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Últimas mensagens da fila; com `soDe`, só as trocadas com essa pessoa (Minha visão). */
async function lerFila(db: SupabaseClient, soDe: string | null): Promise<MensagemFila[]> {
  const { data, error } = await db
    .from('ti_agente_mensagens')
    .select('direcao, status, texto, created_at, chat_id_destino, membro:ti_agente_membros(user_id, perfil:user_profiles!ti_agente_membros_user_id_fkey(name))')
    .neq('tipo', 'teste')
    .order('created_at', { ascending: false })
    .limit(soDe ? 50 : MAX_FILA);
  if (error) throw new Error(error.message);
  type Membro = { user_id: string; perfil: { name: string } | null } | null;
  return (data ?? [])
    .filter((m) => !soDe || (m.membro as unknown as Membro)?.user_id === soDe)
    .slice(0, MAX_FILA)
    .map((m) => ({
      quando: horaSP(m.created_at as string),
      para: m.chat_id_destino ? 'o grupo da equipe' : (m.membro as unknown as Membro)?.perfil?.name ?? 'número desconhecido',
      direcao: m.direcao as MensagemFila['direcao'],
      status: m.status as string,
      texto: m.texto as string,
    }));
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Use POST.' });
    return;
  }
  const auth = await autorizar(tokenDoHeader(req.headers.authorization), ['canManageIT', 'canApproveAgenteTI', 'canManageAgenteTI']);
  if (ehFalha(auth)) {
    res.status(auth.status).json(auth.payload);
    return;
  }

  const corpo = (req.body ?? {}) as { pergunta?: string; visao?: string; historico?: MensagemHistorico[] };
  const pergunta = (corpo.pergunta ?? '').trim();
  if (!pergunta) {
    res.status(400).json({ success: false, error: 'Escreva uma pergunta.' });
    return;
  }
  if (pergunta.length > MAX_PERGUNTA) {
    res.status(413).json({ success: false, error: `A pergunta passa de ${MAX_PERGUNTA} caracteres.` });
    return;
  }
  const visao = corpo.visao === 'me' ? 'me' : 'team';
  const historico = (Array.isArray(corpo.historico) ? corpo.historico : [])
    .filter((m) => m && (m.de === 'eva' || m.de === 'eu') && typeof m.texto === 'string');

  const db = getSupabaseAdminClient();
  try {
    // Uma pergunta = uma tentativa do Claude (o Gemini só entra depois dela).
    const { count } = await db
      .from('ti_agente_chamadas_ia')
      .select('id', { count: 'exact', head: true })
      .eq('finalidade', 'chat')
      .eq('provedor', 'claude')
      .eq('user_id', auth.userId)
      .gte('created_at', inicioDoDiaSP());
    if ((count ?? 0) >= LIMITE_DIARIO) {
      res.status(429).json({ success: false, error: 'Você chegou ao limite de perguntas de hoje. O chat volta amanhã.' });
      return;
    }

    const ehGestor = tem(auth, 'canManageAgenteTI');
    // D37: quem aprova e o gestor confirmam a proposta e a EVA aplica na hora; os demais, fila.
    const executa = ehGestor || tem(auth, 'canApproveAgenteTI');
    const [ctxCompleto, { data: reuniao }, fila, gestao, conhecimento, vencimentos] = await Promise.all([
      lerContexto(db),
      db.from('ti_agente_reunioes')
        .select('titulo, realizada_em, observacoes, resumo_markdown')
        .eq('status', 'analisada')
        .order('analisada_em', { ascending: false })
        .limit(1)
        .maybeSingle(),
      // D24: a fila do WhatsApp só entra no contexto de gestor.
      ehGestor ? lerFila(db, visao === 'me' ? auth.userId : null) : Promise.resolve(null),
      // D38: o PAINEL DE GESTÃO também, para as perguntas de gestão.
      ehGestor ? lerBlocoGestao(db).catch((e) => { console.error('[ti/agente-perguntar] painel de gestão', e); return null; }) : Promise.resolve(null),
      // D45: as resoluções parecidas, quando a pergunta relata um problema ou pede uma solução.
      conhecimentoPara(db, pergunta).catch((e) => { console.error('[ti/agente-perguntar] base de conhecimento', e); return null; }),
      // D49: os vencimentos do Gastos de TI, só para quem vê o módulo.
      veGastos(auth) ? lerBlocoVencimentos(db).catch((e) => { console.error('[ti/agente-perguntar] vencimentos', e); return null; }) : Promise.resolve(null),
    ]);
    const ctx = recortarParaVisao(ctxCompleto, visao, auth.userId);
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

    const r = await gerarEstruturado(
      {
        finalidade: 'chat',
        instrucoes: INSTRUCOES_CHAT,
        contexto: montarContextoChat(
          ctx,
          reuniao ? { titulo: reuniao.titulo, realizadaEm: reuniao.realizada_em, observacoes: reuniao.observacoes, resumo: reuniao.resumo_markdown } : null,
          hoje,
          fila,
          ehGestor,
          executa,
          [gestao, vencimentos].filter(Boolean).join('\n\n') || null,
          new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()),
        ),
        conteudo: montarConteudoChat(pergunta, historico, conhecimento),
        schema: SchemaChat,
        esforco: 'low',
        userId: auth.userId,
      },
      dependenciasIA(db),
    );
    if ('erros' in r) {
      res.status(502).json({ success: false, error: 'Não consegui consultar o board agora. Tente novamente em alguns segundos.', erros: r.erros });
      return;
    }
    const { avisoEquipe, reuniao: pedidoReuniao, ...resposta } = validarRespostaChat(r.dados, ctx, { hoje, temReuniao: !!reuniao });
    // D32: aviso pelo WhatsApp só para o gestor; a rota agente-avisar confere de novo no envio.
    const avisos: AvisoChat[] = ehGestor ? resposta.avisos : [];
    // D36: o cartão da equipe já mostra quem recebe (ou por que não dá para mandar agora).
    if (ehGestor && avisoEquipe) {
      const d = await checarAvisoEquipe(db, auth);
      avisos.unshift({
        pessoaId: '',
        nome: 'a equipe',
        texto: avisoEquipe,
        todos: true,
        ...('erro' in d
          ? { bloqueio: d.erro }
          : { equipe: { privado: d.privado.map((p) => p.nome), citadosNoGrupo: d.noGrupo?.citados ?? [], grupoNome: d.noGrupo?.nome ?? null, semDestino: d.semDestino } }),
      });
    }
    // D41: a pauta de 1:1 é montada pelo sistema, com os números do painel; só para o gestor.
    const pessoa = (r.dados.pauta_1a1 ?? '').trim();
    if (ehGestor && pessoa && ctxCompleto.membros.some((m) => m.id === pessoa)) {
      const pauta = await lerPautaUmAUm(db, pessoa, 'chat');
      res.status(200).json({ success: true, provedor: r.provedor, ...resposta, resposta: pauta, cardsCitados: [], blocos: [], proximosPassos: [], avisos });
      return;
    }
    // D47: o planejamento também é do sistema, e a redistribuição vem como cartões para confirmar.
    if (ehGestor && r.dados.planejamento) {
      const plano = await lerPlanejamento(db);
      const propostas = propostasDaRedistribuicao(plano);
      const nomeDe = new Map(ctxCompleto.membros.map((m) => [m.id, m.nome]));
      const ids = propostas.flatMap((p) => [...(p.proposta.responsaveis ?? []), ...(p.card?.assigned_to ?? [])]);
      const nomes = Object.fromEntries(ids.filter((id) => nomeDe.has(id)).map((id) => [id, nomeDe.get(id)!]));
      const texto = montarTextoPlanejamento(plano, 'chat') + (propostas.length ? '\n\nPara aplicar, confirme nos cartões abaixo.' : '');
      res.status(200).json({ success: true, provedor: r.provedor, ...resposta, resposta: texto, cardsCitados: [], blocos: [], proximosPassos: [], propostas, nomes, avisos });
      return;
    }
    // D48: a pauta da reunião da equipe, pelo sistema.
    if (ehGestor && r.dados.pauta_reuniao) {
      const pauta = await lerPautaReuniao(db, 'chat', { linkInicio: '' });
      res.status(200).json({ success: true, provedor: r.provedor, ...resposta, resposta: pauta, cardsCitados: [], blocos: [], proximosPassos: [], propostas: [], avisos });
      return;
    }
    const cartao = await cartaoDaReuniao(db, auth.userId, pedidoReuniao);
    res.status(200).json({ success: true, provedor: r.provedor, ...resposta, avisos, reuniao: cartao });
  } catch (e) {
    console.error('[ti/agente-perguntar]', e);
    res.status(500).json({ success: false, error: 'Não consegui consultar o board agora. Tente novamente em alguns segundos.' });
  }
}
