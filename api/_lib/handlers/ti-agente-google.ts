// API Route: POST /api/ti/agente-google — o Google Workspace da EVA (D51 a D55, issue 37).
// - { acao: 'testar' }: quem configura a EVA (canConfigureAgenteTI) confere a conta de serviço:
//   Agenda, Drive e Gmail da conta fixa, e a próxima reunião da equipe que a EVA acha na agenda.
// - { acao: 'criar_reuniao', titulo, inicio, duracao, convidados }: o botão do cartão de reunião do
//   chat (D55), para quem usa o chat (as mesmas permissões de agente-perguntar). O servidor confere
//   o pedido de novo e cria o evento com Meet na agenda da conta fixa.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdminClient } from '../supabase.js';
import { autorizar, ehFalha, tokenDoHeader } from '../ti-agente/autorizacao.js';
import { lerNomes } from '../ti-agente/dados.js';
import { explicarErroGoogle, proximaReuniao, quandoDaReuniao, emSP, type ReuniaoNaAgenda } from '../../../src/modules/eva/domain/google.js';
import { diaSP, hojeSP, somarDias } from '../../../src/modules/eva/domain/datas.js';
import { clienteGoogle, configGoogle, registrarGoogle, type ClienteGoogle } from '../ti-agente/google/cliente.js';
import { listarEventos } from '../ti-agente/google/agenda.js';
import { criarReuniaoPedida, prepararReuniao } from '../ti-agente/google/reuniao.js';
import { lerConfigGoogleEva } from '../ti-agente/google/rodar.js';

type Teste = { ok: true; detalhe: string } | { ok: false; erro: string };

const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function testar(g: ClienteGoogle, titulo: string | null, agora: Date): Promise<{ agenda: Teste; drive: Teste; gmail: Teste; reuniao: ReuniaoNaAgenda | null; erro: string | null }> {
  const hoje = hojeSP(agora);
  let reuniao: ReuniaoNaAgenda | null = null;
  const erros: string[] = [];
  const passo = async (fn: () => Promise<string>): Promise<Teste> => {
    try {
      return { ok: true, detalhe: await fn() };
    } catch (e) {
      erros.push(mensagem(e));
      return { ok: false, erro: explicarErroGoogle(mensagem(e)) };
    }
  };
  const [agenda, drive, gmail] = await Promise.all([
    passo(async () => {
      const eventos = await listarEventos(g, { de: emSP(hoje, '00:00'), ate: emSP(somarDias(hoje, 8), '00:00') });
      if (titulo) reuniao = proximaReuniao(eventos, titulo, agora.getTime());
      return `${eventos.length} ${eventos.length === 1 ? 'evento' : 'eventos'} nos próximos 7 dias`;
    }),
    passo(async () => {
      const r = await g.chamar<{ user?: { emailAddress?: string } }>('drive', 'https://www.googleapis.com/drive/v3/about?fields=user');
      return `Drive de ${r.user?.emailAddress ?? g.conta}`;
    }),
    passo(async () => {
      const r = await g.chamar<{ emailAddress?: string; messagesTotal?: number }>('gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/profile');
      return `Caixa de ${r.emailAddress ?? g.conta}`;
    }),
  ]);
  return { agenda, drive, gmail, reuniao, erro: erros[0] ?? null };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Use POST.' });
    return;
  }
  const corpo = (req.body ?? {}) as Record<string, unknown>;
  const acao = corpo.acao === 'testar' ? 'testar' : corpo.acao === 'criar_reuniao' ? 'criar_reuniao' : null;
  if (!acao) {
    res.status(400).json({ success: false, error: 'Ação desconhecida.' });
    return;
  }
  const auth = await autorizar(
    tokenDoHeader(req.headers.authorization),
    acao === 'testar' ? ['canConfigureAgenteTI'] : ['canManageIT', 'canApproveAgenteTI', 'canManageAgenteTI'],
  );
  if (ehFalha(auth)) {
    res.status(auth.status).json(auth.payload);
    return;
  }

  try {
    const db = getSupabaseAdminClient();
    const agora = new Date();
    if (acao === 'testar') {
      const cfg = configGoogle();
      const g = clienteGoogle();
      if (!cfg || !g) {
        const faltando = ['GOOGLE_SA_CLIENT_EMAIL', 'GOOGLE_SA_PRIVATE_KEY', 'GOOGLE_EVA_CONTA'].filter((v) => !process.env[v]?.trim());
        res.status(200).json({ success: true, configurado: false, faltando });
        return;
      }
      const titulo = (await lerConfigGoogleEva(db))?.reuniao_agenda_titulo?.trim() || null;
      const t = await testar(g, titulo, agora);
      await registrarGoogle(db, t.erro, agora);
      const reuniao = t.reuniao as ReuniaoNaAgenda | null;
      res.status(200).json({
        success: true, configurado: true, conta: g.conta, agenda: t.agenda, drive: t.drive, gmail: t.gmail,
        reuniao: reuniao ? { titulo: reuniao.titulo, dia: diaSP(reuniao.inicio), hora: reuniao.hora } : null,
      });
      return;
    }

    const texto = (v: unknown) => (typeof v === 'string' ? v : '');
    const convidados = Array.isArray(corpo.convidados) ? corpo.convidados.filter((x): x is string => typeof x === 'string') : [];
    const nomes = await lerNomes(db, [auth.userId]);
    const nome = nomes[auth.userId] ?? '';
    const p = await prepararReuniao(db, {
      quem: { userId: auth.userId, nome }, titulo: texto(corpo.titulo), inicio: texto(corpo.inicio), duracao: Number(corpo.duracao) || 0, convidados,
    }, agora);
    if ('erro' in p) {
      res.status(400).json({ success: false, error: p.erro });
      return;
    }
    const f = await criarReuniaoPedida(db, p, nome);
    if ('erro' in f) {
      res.status(502).json({ success: false, error: f.erro });
      return;
    }
    res.status(200).json({ success: true, link: f.link, agenda: f.agenda, titulo: p.reuniao.titulo, quando: quandoDaReuniao(p.reuniao), com: p.com, sem: p.sem });
  } catch (e) {
    console.error('[ti/agente-google]', e);
    res.status(500).json({ success: false, error: 'Não consegui falar com o Google agora. Tente de novo.' });
  }
}
