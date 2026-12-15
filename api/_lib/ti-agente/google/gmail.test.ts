import { describe, expect, it, vi } from 'vitest';
import { lerCaixaDeEntrada, montarResposta } from './gmail.js';
import { ErroGoogle, type ClienteGoogle, type OpcoesChamada } from './cliente.js';
import { criarBanco } from './testes/bancoFalso.js';

// Dados fictícios. Terça, 01/12/2026, 14h em Brasília.
const AGORA = new Date('2026-12-01T14:00:00-03:00');
const DESDE = '2026-12-01T09:00:00-03:00';
const b64 = (t: string) => Buffer.from(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decodificar = (raw: string) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();

interface Email { id: string; thread: string; de: string; assunto: string; texto: string; cabecalhos?: Record<string, string>; anexos?: string[] }
const mensagem = (e: Email) => ({
  id: e.id,
  threadId: e.thread,
  payload: {
    mimeType: 'multipart/mixed',
    headers: [
      { name: 'From', value: e.de }, { name: 'Subject', value: e.assunto }, { name: 'Message-ID', value: `<${e.id}@mail.lab.com.br>` },
      ...Object.entries(e.cabecalhos ?? {}).map(([name, value]) => ({ name, value })),
    ],
    parts: [
      { mimeType: 'text/plain', body: { data: b64(e.texto) } },
      ...(e.anexos ?? []).map((filename) => ({ mimeType: 'application/pdf', filename, body: { attachmentId: 'a' } })),
    ],
  },
});

/** O Gmail falso: lista os e-mails, devolve cada um e registra o que a EVA fez (rótulo, envio). */
function gmailFalso(emails: Email[], opcoes: { envioFalha?: boolean; rotuloExiste?: boolean } = {}) {
  const enviados: { threadId: string; raw: string }[] = [];
  const rotulados: string[] = [];
  const chamadas: string[] = [];
  const g: ClienteGoogle = {
    conta: 'ti@lab.com.br',
    chamar: vi.fn(async (_e: string, url: string, o: OpcoesChamada = {}) => {
      chamadas.push(url);
      if (url.endsWith('/labels') && !o.metodo) return { labels: opcoes.rotuloExiste ? [{ id: 'Label_9', name: 'EVA' }] : [{ id: 'INBOX', name: 'INBOX' }] };
      if (url.endsWith('/labels')) return { id: 'Label_1' };
      if (url.includes('/messages?')) return { messages: [...emails].reverse().map((e) => ({ id: e.id, threadId: e.thread })) };
      if (url.endsWith('/modify')) { rotulados.push(url.split('/messages/')[1].split('/')[0]); return {}; }
      if (url.endsWith('/messages/send')) {
        if (opcoes.envioFalha) throw new Error('falha de rede');
        enviados.push(o.corpo as { threadId: string; raw: string });
        return { id: 'enviada' };
      }
      const id = url.split('/messages/')[1].split('?')[0];
      return mensagem(emails.find((e) => e.id === id)!);
    }) as ClienteGoogle['chamar'],
  };
  return { g, enviados, rotulados, chamadas };
}

const banco = () => criarBanco({
  tabelas: {
    ti_agente_config: [{ id: true, gmail_desde: DESDE }],
    user_profiles: [
      { id: 'u-ana', email: 'Ana.Souza@lab.com.br', deleted_at: null, disabled_at: null },
      { id: 'u-velho', email: 'saiu@lab.com.br', deleted_at: '2026-01-01', disabled_at: null },
    ],
    ti_agente_membros: [{ id: 'm-gil', user_id: 'u-gil', ativo: true, google_email: 'gil@lab.com.br', perfil: { name: 'Gil Prado', deleted_at: null, disabled_at: null } }],
    it_requests: [],
    it_task_comments: [],
    ti_agente_emails: [],
  },
});
const CFG = { gmail_desde: DESDE, gmail_solicitante_padrao: 'u-padrao' };

describe('lerCaixaDeEntrada (D54)', () => {
  it('na primeira volta depois de ligar, só marca a hora', async () => {
    const { db, tabelas } = banco();
    const { g, chamadas } = gmailFalso([]);
    expect((await lerCaixaDeEntrada(db, g, { ...CFG, gmail_desde: null }, { agora: AGORA })).pulado).toMatch(/ligado agora/);
    expect(tabelas.ti_agente_config[0].gmail_desde).toBe(AGORA.toISOString());
    expect(chamadas).toEqual([]);
  });

  it('o e-mail vira chamado no nome de quem mandou, com resposta na mesma conversa e o rótulo EVA', async () => {
    const { db, tabelas } = banco();
    const { g, enviados, rotulados, chamadas } = gmailFalso([
      { id: 'm1', thread: 't1', de: 'Ana Souza <ana.souza@lab.com.br>', assunto: 'Impressora do 2º andar', texto: 'Não liga desde cedo.', anexos: ['foto.pdf'] },
    ]);
    const r = await lerCaixaDeEntrada(db, g, CFG, { agora: AGORA });
    expect(r).toEqual({ lidos: 1, chamados: ['IT-901'], comentarios: 0, ignorados: 0, erros: [], pulado: null });
    expect(tabelas.it_requests[0]).toMatchObject({
      title: 'Impressora do 2º andar', request_type: 'suporte', priority: 'medium', requested_by: 'u-ana', kanban_hidden: true, origem: 'email', id_externo: 't1',
    });
    expect(tabelas.it_requests[0].description).toContain('📧 Recebido por e-mail de Ana Souza <ana.souza@lab.com.br>.\n\nNão liga desde cedo.');
    expect(tabelas.it_requests[0].description).toContain('1 anexo (foto.pdf)');
    expect(tabelas.ti_agente_emails[0]).toMatchObject({ gmail_id: 'm1', thread_id: 't1', remetente: 'ana.souza@lab.com.br', resultado: 'chamado', motivo: null });
    expect(rotulados).toEqual(['m1']);
    // Só o que chegou depois de ligar e ainda sem o rótulo, sem os enviados pela própria conta.
    expect(chamadas.find((u) => u.includes('/messages?'))).toContain(encodeURIComponent(`-from:me -label:EVA after:${Date.parse(DESDE) / 1000}`).replace(/%20/g, '+'));
    expect(enviados).toHaveLength(1);
    expect(enviados[0].threadId).toBe('t1');
    const raw = decodificar(enviados[0].raw);
    expect(raw).toContain('To: ana.souza@lab.com.br');
    expect(raw).toContain('In-Reply-To: <m1@mail.lab.com.br>');
    expect(raw).toContain('Auto-Submitted: auto-replied');
  });

  it('a resposta na mesma conversa vira comentário do chamado', async () => {
    const { db, tabelas } = banco();
    tabelas.it_requests.push({ id: 'c1', codigo: 'IT-800', origem: 'email', id_externo: 't1' });
    const { g, enviados } = gmailFalso([
      { id: 'm2', thread: 't1', de: 'ana.souza@lab.com.br', assunto: 'Re: Impressora do 2º andar', texto: 'Voltou a funcionar.\n\nEm ter., 1 de dez. TI <ti@lab.com.br> escreveu:\n> Recebemos' },
    ], { rotuloExiste: true });
    const r = await lerCaixaDeEntrada(db, g, CFG, { agora: AGORA });
    expect(r).toMatchObject({ chamados: [], comentarios: 1 });
    expect(tabelas.it_task_comments[0]).toMatchObject({ task_id: 'c1', user_id: 'u-ana', content: '📧 ana.souza respondeu por e-mail:\n\nVoltou a funcionar.' });
    expect(tabelas.ti_agente_emails[0]).toMatchObject({ resultado: 'comentario', chamado_id: 'c1' });
    expect(enviados).toEqual([]);
  });

  it('quem pede: o membro pelo e-mail do Google; do domínio sem conta, o solicitante padrão', async () => {
    const { db, tabelas } = banco();
    const { g } = gmailFalso([
      { id: 'm1', thread: 't1', de: 'Gil <gil@lab.com.br>', assunto: 'VPN', texto: 'Caiu.' },
      { id: 'm2', thread: 't2', de: 'Caio <caio@lab.com.br>', assunto: 'Senha', texto: 'Esqueci.' },
    ]);
    await lerCaixaDeEntrada(db, g, CFG, { agora: AGORA });
    expect(tabelas.it_requests.map((c) => c.requested_by)).toEqual(['u-gil', 'u-padrao']);
    expect(tabelas.it_requests[1].description).toContain('não tem conta no FlowLab');
  });

  it('fica de fora: resposta automática, a própria conta, fora do domínio, conta removida sem padrão', async () => {
    const { db, tabelas } = banco();
    const { g, enviados, rotulados } = gmailFalso([
      { id: 'm1', thread: 't1', de: 'ana.souza@lab.com.br', assunto: 'Ausente', texto: 'Estou de férias.', cabecalhos: { 'Auto-Submitted': 'auto-replied' } },
      { id: 'm2', thread: 't2', de: 'TI <ti@lab.com.br>', assunto: 'teste', texto: 'x' },
      { id: 'm3', thread: 't3', de: 'vendas@fornecedor.com', assunto: 'Promoção', texto: 'Compre.' },
      { id: 'm4', thread: 't4', de: 'saiu@lab.com.br', assunto: 'Acesso', texto: 'Preciso.' },
    ]);
    const r = await lerCaixaDeEntrada(db, g, { ...CFG, gmail_solicitante_padrao: null }, { agora: AGORA });
    expect(r).toMatchObject({ lidos: 4, chamados: [], ignorados: 4 });
    expect(tabelas.ti_agente_emails.map((e) => e.motivo)).toEqual([
      'Resposta automática, lista ou robô.',
      'Enviado pela própria conta da TI.',
      'Remetente de fora do domínio, sem conta no FlowLab com esse e-mail.',
      'Remetente sem conta no FlowLab com esse e-mail, e sem solicitante padrão em EVA → Configurações.',
    ]);
    expect(rotulados).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(enviados).toEqual([]);
  });

  it('o e-mail já lido só ganha o rótulo; a confirmação que falha não perde o chamado', async () => {
    const { db, tabelas } = banco();
    tabelas.ti_agente_emails.push({ gmail_id: 'm1', resultado: 'chamado' });
    const { g, rotulados } = gmailFalso([
      { id: 'm1', thread: 't1', de: 'ana.souza@lab.com.br', assunto: 'Antigo', texto: 'x' },
      { id: 'm2', thread: 't2', de: 'ana.souza@lab.com.br', assunto: 'Novo', texto: 'y' },
    ], { envioFalha: true });
    const r = await lerCaixaDeEntrada(db, g, CFG, { agora: AGORA });
    expect(r.chamados).toEqual(['IT-901']);
    expect(rotulados).toEqual(['m1', 'm2']);
    expect(tabelas.ti_agente_emails[1]).toMatchObject({ gmail_id: 'm2', resultado: 'chamado', motivo: 'A confirmação por e-mail não saiu: falha de rede' });
  });

  it('o Google recusando para tudo para a volta', async () => {
    const { db } = banco();
    const g: ClienteGoogle = { conta: 'ti@lab.com.br', chamar: vi.fn(async () => { throw new ErroGoogle('unauthorized_client: x', 401); }) as ClienteGoogle['chamar'] };
    await expect(lerCaixaDeEntrada(db, g, CFG, { agora: AGORA })).rejects.toThrow('unauthorized_client');
  });
});

describe('montarResposta', () => {
  it('assunto com acento codificado, "Re:" uma vez e corpo em base64', () => {
    const raw = decodificar(montarResposta({
      de: 'ti@lab.com.br', para: 'ana@lab.com.br', assunto: 'Re: Impressão', messageId: '<m1@x>', referencias: '<m0@x>', texto: 'Olá, Ana!',
    }));
    expect(raw).toContain(`Subject: =?UTF-8?B?${Buffer.from('Re: Impressão').toString('base64')}?=`);
    expect(raw).toContain('References: <m0@x> <m1@x>');
    expect(raw).toContain('Content-Transfer-Encoding: base64');
    expect(raw.split('\r\n\r\n')[1].trim()).toBe(Buffer.from('Olá, Ana!').toString('base64'));
  });
});
