import { describe, expect, it } from 'vitest';
import {
  anexoDasNotas, ausenciaDaAgenda, comentarioDoEmail, descricaoDoChamado, diasForaDoEscritorio, ehAutomatico, explicarErroGoogle,
  lerCorpoEmail, lerRemetente, marcaDaAgenda, planoDaAusencia, proximaReuniao, quandoDaReuniao, respostaDoChamado, reuniaoDeHoje,
  reuniaoTerminada, semHistorico, tituloDoEmail, validarPedidoReuniao, type EventoAgenda,
} from './google';

// Dados fictícios. Terça, 01/12/2026, em Brasília (UTC−3).
const HOJE = '2026-12-01';
const b64 = (t: string) => Buffer.from(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fora = (id: string, ini: string, fim: string, summary = 'Fora do escritório'): EventoAgenda =>
  ({ id, eventType: 'outOfOffice', summary, start: { dateTime: ini }, end: { dateTime: fim } });

describe('explicarErroGoogle', () => {
  it('diz o que fazer em cada erro conhecido', () => {
    expect(explicarErroGoogle('unauthorized_client: Client is unauthorized to retrieve access tokens')).toMatch(/delegação/);
    expect(explicarErroGoogle('invalid_grant: Invalid email or User ID (ana@lab.com.br)')).toMatch(/não existe no domínio/);
    expect(explicarErroGoogle('403 PERMISSION_DENIED: Gmail API has not been used in project 123')).toMatch(/APIs/);
    expect(explicarErroGoogle('invalid_client: chave ilegível (error:1E08010C:DECODER routines)')).toMatch(/GOOGLE_SA_PRIVATE_KEY/);
    expect(explicarErroGoogle('500 erro qualquer')).toBe('500 erro qualquer');
  });
});

describe('fora do escritório → ausência (D52)', () => {
  it('só conta o dia em que a pessoa fica fora das 9h às 17h', () => {
    // Sexta 18h até segunda 8h: só sábado e domingo.
    expect(diasForaDoEscritorio(fora('a', '2026-12-04T18:00:00-03:00', '2026-12-07T08:00:00-03:00'))).toEqual(['2026-12-05', '2026-12-06']);
    // Uma tarde: nenhum dia.
    expect(diasForaDoEscritorio(fora('b', '2026-12-02T13:00:00-03:00', '2026-12-02T18:00:00-03:00'))).toEqual([]);
    // Dia inteiro (como a Agenda grava): o próprio dia.
    expect(diasForaDoEscritorio(fora('c', '2026-12-03T00:00:00-03:00', '2026-12-04T00:00:00-03:00'))).toEqual(['2026-12-03']);
  });

  it('a próxima ausência, com o título como motivo, e as seguidas viram uma', () => {
    const eventos = [
      fora('f2', '2026-12-14T00:00:00-03:00', '2026-12-19T00:00:00-03:00', 'Férias'),
      fora('f1', '2026-12-07T00:00:00-03:00', '2026-12-12T00:00:00-03:00', 'Férias'),
      { id: 'reuniao', summary: 'Reunião', start: { dateTime: '2026-12-02T10:00:00-03:00' }, end: { dateTime: '2026-12-02T11:00:00-03:00' } },
    ];
    expect(ausenciaDaAgenda(eventos, HOJE)).toEqual({ de: '2026-12-07', ate: '2026-12-18', motivo: 'Férias' });
  });

  it('o título padrão vira "fora do escritório"; cancelado e passado não contam', () => {
    expect(ausenciaDaAgenda([fora('a', '2026-12-02T00:00:00-03:00', '2026-12-03T00:00:00-03:00', 'Out of office')], HOJE)?.motivo).toBe('fora do escritório');
    expect(ausenciaDaAgenda([{ ...fora('a', '2026-12-02T00:00:00-03:00', '2026-12-03T00:00:00-03:00'), status: 'cancelled' }], HOJE)).toBeNull();
    expect(ausenciaDaAgenda([fora('a', '2026-11-20T00:00:00-03:00', '2026-11-25T00:00:00-03:00')], HOJE)).toBeNull();
  });

  it('a ausência que já começou vale de hoje em diante', () => {
    expect(ausenciaDaAgenda([fora('a', '2026-11-28T00:00:00-03:00', '2026-12-04T00:00:00-03:00')], HOJE)).toMatchObject({ de: HOJE, ate: '2026-12-03' });
  });

  describe('planoDaAusencia', () => {
    const agenda = { de: '2026-12-07', ate: '2026-12-11', motivo: 'Férias' };
    const sem = { ausente_de: null, ausente_ate: null, ausencia_google: null };

    it('sem ausência, grava a da Agenda com a marca', () => {
      expect(planoDaAusencia(sem, agenda, HOJE)).toEqual({ acao: 'gravar', de: '2026-12-07', ate: '2026-12-11', motivo: 'Férias', marca: '2026-12-07|2026-12-11' });
    });

    it('a marcada à mão que ainda vale fica como está', () => {
      expect(planoDaAusencia({ ausente_de: '2026-12-20', ausente_ate: '2026-12-31', ausencia_google: null }, agenda, HOJE)).toEqual({ acao: 'nada' });
      // A Agenda gravou, mas alguém mudou as datas depois: virou da pessoa.
      expect(planoDaAusencia({ ausente_de: '2026-12-07', ausente_ate: '2026-12-15', ausencia_google: '2026-12-07|2026-12-11' }, null, HOJE)).toEqual({ acao: 'nada' });
    });

    it('a da Agenda acompanha a Agenda: igual não grava, mudou regrava, sumiu limpa', () => {
      const gravada = { ausente_de: '2026-12-07', ausente_ate: '2026-12-11', ausencia_google: marcaDaAgenda('2026-12-07', '2026-12-11') };
      expect(planoDaAusencia(gravada, agenda, HOJE)).toEqual({ acao: 'nada' });
      expect(planoDaAusencia(gravada, { ...agenda, ate: '2026-12-12' }, HOJE)).toMatchObject({ acao: 'gravar', ate: '2026-12-12' });
      expect(planoDaAusencia(gravada, null, HOJE)).toEqual({ acao: 'limpar' });
    });

    it('a ausência vencida não segura a Agenda nem é limpa', () => {
      const vencida = { ausente_de: '2026-11-01', ausente_ate: '2026-11-05', ausencia_google: null };
      expect(planoDaAusencia(vencida, agenda, HOJE)).toMatchObject({ acao: 'gravar' });
      expect(planoDaAusencia(vencida, null, HOJE)).toEqual({ acao: 'nada' });
    });
  });
});

describe('a reunião da equipe na agenda (D52)', () => {
  const ev = (id: string, summary: string, ini: string, extra: Partial<EventoAgenda> = {}): EventoAgenda =>
    ({ id, summary, start: { dateTime: ini }, end: { dateTime: ini }, ...extra });
  const eventos = [
    ev('1', 'Reunião da TI (semanal)', '2026-12-01T14:00:00-03:00'),
    ev('2', 'reuniao da ti', '2026-12-01T10:30:00-03:00'),
    ev('3', 'Reunião da TI', '2026-12-01T08:00:00-03:00', { status: 'cancelled' }),
    ev('4', 'Reunião da TI', '2026-12-08T10:00:00-03:00'),
  ];

  it('acha a de hoje pelo título, sem acento nem maiúscula, e a mais cedo', () => {
    expect(reuniaoDeHoje(eventos, 'Reunião da TI', HOJE)).toEqual({ titulo: 'reuniao da ti', hora: '10:30', inicio: '2026-12-01T13:30:00.000Z' });
    expect(reuniaoDeHoje(eventos, 'Comitê', HOJE)).toBeNull();
    expect(reuniaoDeHoje(eventos, '  ', HOJE)).toBeNull();
  });

  it('a próxima, para o "Testar conexão"', () => {
    expect(proximaReuniao(eventos, 'reunião da ti', Date.parse('2026-12-01T15:00:00-03:00'))?.inicio).toBe('2026-12-08T13:00:00.000Z');
  });
});

describe('anotações do Meet (D53)', () => {
  const doc = (title: string, fileId = title) => ({ title, fileId, fileUrl: `https://docs.google.com/document/d/${fileId}`, mimeType: 'application/vnd.google-apps.document' });

  it('prefere as anotações do Gemini; sem elas, a transcrição; vídeo e outros docs não', () => {
    const e = (attachments: EventoAgenda['attachments']): EventoAgenda => ({ id: 'e', attachments });
    expect(anexoDasNotas(e([doc('Reunião - Transcrição'), doc('Reunião - Anotações do Gemini')]))).toMatchObject({ titulo: 'Reunião - Anotações do Gemini', tipo: 'notas' });
    expect(anexoDasNotas(e([doc('Daily - Transcript')]))).toMatchObject({ tipo: 'transcricao' });
    expect(anexoDasNotas(e([doc('Pauta da reunião'), { title: 'Gravação', fileId: 'v', mimeType: 'video/mp4' }]))).toBeNull();
    expect(anexoDasNotas(e(null))).toBeNull();
  });

  it('só depois de terminada e não cancelada', () => {
    const e: EventoAgenda = { id: 'e', start: { dateTime: '2026-12-01T10:00:00-03:00' }, end: { dateTime: '2026-12-01T11:00:00-03:00' } };
    expect(reuniaoTerminada(e, Date.parse('2026-12-01T10:30:00-03:00'))).toBe(false);
    expect(reuniaoTerminada(e, Date.parse('2026-12-01T11:00:00-03:00'))).toBe(true);
    expect(reuniaoTerminada({ ...e, status: 'cancelled' }, Date.parse('2026-12-01T12:00:00-03:00'))).toBe(false);
  });
});

describe('Gmail (D54)', () => {
  it('lê o remetente com e sem nome', () => {
    expect(lerRemetente('"Ana Souza" <Ana.Souza@Lab.com.br>')).toEqual({ nome: 'Ana Souza', email: 'ana.souza@lab.com.br' });
    expect(lerRemetente('bruno@lab.com.br')).toEqual({ nome: 'bruno', email: 'bruno@lab.com.br' });
    expect(lerRemetente('sem e-mail')).toBeNull();
  });

  it('reconhece resposta automática, lista e robô', () => {
    const h = (name: string, value: string) => [{ name, value }];
    expect(ehAutomatico(h('Auto-Submitted', 'auto-replied'), 'ana@lab.com.br')).toBe(true);
    expect(ehAutomatico(h('Auto-Submitted', 'no'), 'ana@lab.com.br')).toBe(false);
    expect(ehAutomatico(h('Precedence', 'bulk'), 'ana@lab.com.br')).toBe(true);
    expect(ehAutomatico(h('List-Unsubscribe', '<mailto:x>'), 'ana@lab.com.br')).toBe(true);
    expect(ehAutomatico([], 'no-reply@fornecedor.com')).toBe(true);
    expect(ehAutomatico([], 'mailer-daemon@googlemail.com')).toBe(true);
    expect(ehAutomatico([], 'ana@lab.com.br')).toBe(false);
  });

  it('lê o texto: o text/plain, senão o HTML sem tags, e os anexos', () => {
    const multipart = {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'multipart/alternative', parts: [
          { mimeType: 'text/plain', body: { data: b64('A impressora do 2º andar não liga.\n') } },
          { mimeType: 'text/html', body: { data: b64('<p>outra</p>') } },
        ] },
        { mimeType: 'image/png', filename: 'foto.png', body: { attachmentId: 'x' } },
      ],
    };
    expect(lerCorpoEmail(multipart)).toEqual({ texto: 'A impressora do 2º andar não liga.', anexos: ['foto.png'] });
    expect(lerCorpoEmail({ mimeType: 'text/html', body: { data: b64('<div>Olá,<br>o <b>VPN</b> caiu &amp; voltou</div>') } }).texto).toBe('Olá,\no VPN caiu & voltou');
  });

  it('tira o histórico citado e a assinatura; o encaminhado fica inteiro', () => {
    const resposta = 'Ainda não voltou.\n\n--\nAna\n\nEm ter., 1 de dez. de 2026 10:00, TI <ti@lab.com.br> escreveu:\n> Recebemos o seu pedido';
    expect(semHistorico(resposta)).toBe('Ainda não voltou.');
    expect(semHistorico('Segue.\nOn Tue, Dec 1, 2026 at 10:00 AM Bruno <b@lab.com.br> wrote:\n> antigo')).toBe('Segue.');
    expect(semHistorico('Olha isso\n\nDe: fornecedor@x.com\nAssunto: boleto', 'Fwd: boleto')).toBe('Olha isso\n\nDe: fornecedor@x.com\nAssunto: boleto');
  });

  it('o título sem Re:/Fwd:, ou a primeira linha', () => {
    expect(tituloDoEmail('RE: Fwd: Enc: Impressora parada', '')).toBe('Impressora parada');
    expect(tituloDoEmail('', '\n  Sem acesso ao sistema\nmais texto')).toBe('Sem acesso ao sistema');
    expect(tituloDoEmail('', '')).toBe('Chamado por e-mail');
  });

  it('a descrição diz de quem veio e dos anexos; o comentário e a resposta também', () => {
    const d = descricaoDoChamado({ nome: 'Ana Souza', email: 'ana@lab.com.br', texto: 'Não liga.', anexos: ['foto.png'], semConta: true });
    expect(d).toContain('📧 Recebido por e-mail de Ana Souza <ana@lab.com.br>.');
    expect(d).toContain('não tem conta no FlowLab');
    expect(d).toContain('1 anexo (foto.png)');
    expect(comentarioDoEmail({ nome: 'Ana Souza', texto: 'Voltou!', anexos: [] })).toBe('📧 Ana Souza respondeu por e-mail:\n\nVoltou!');
    expect(respostaDoChamado('Ana Souza', 'IT-812')).toContain('Olá, Ana!');
    expect(respostaDoChamado('Ana Souza', 'IT-812')).toContain('chamado IT-812');
  });
});

describe('reunião com Meet (D55)', () => {
  const AGORA = new Date('2026-12-01T14:00:00-03:00');

  it('valida e calcula o fim; a duração padrão é 30 min', () => {
    expect(validarPedidoReuniao({ titulo: ' Backup  do servidor ', inicio: '2026-12-02T10:00', duracao: 0 }, AGORA)).toEqual({
      titulo: 'Backup do servidor', dia: '2026-12-02', hora: '10:00', duracao: 30,
      inicioISO: '2026-12-02T13:00:00.000Z', fimISO: '2026-12-02T13:30:00.000Z',
    });
  });

  it('recusa sem data, no passado, longe demais e com duração fora da faixa', () => {
    expect(validarPedidoReuniao({ titulo: 'Backup', inicio: '', duracao: 0 }, AGORA)).toEqual({ erro: 'Para quando é a reunião? Diga o dia e a hora.' });
    expect(validarPedidoReuniao({ titulo: 'Backup', inicio: '2026-12-01T13:00', duracao: 0 }, AGORA)).toMatchObject({ erro: expect.stringMatching(/já passou/) });
    expect(validarPedidoReuniao({ titulo: 'Backup', inicio: '2027-06-01T10:00', duracao: 0 }, AGORA)).toMatchObject({ erro: expect.stringMatching(/90 dias/) });
    expect(validarPedidoReuniao({ titulo: 'Backup', inicio: '2026-12-02T10:00', duracao: 5 }, AGORA)).toMatchObject({ erro: expect.stringMatching(/15 min/) });
    expect(validarPedidoReuniao({ titulo: 'x', inicio: '2026-12-02T10:00', duracao: 0 }, AGORA)).toEqual({ erro: 'Qual o assunto da reunião?' });
  });

  it('descreve o quando', () => {
    const v = validarPedidoReuniao({ titulo: 'Backup', inicio: '2026-12-02T10:00', duracao: 60 }, AGORA);
    expect('erro' in v ? v.erro : quandoDaReuniao(v)).toBe('qua 02/12, 10:00–11:00');
  });
});
