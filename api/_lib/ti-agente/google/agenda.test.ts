import { describe, expect, it, vi } from 'vitest';
import { criarReuniao, reuniaoNaAgenda, sincronizarAusencias } from './agenda.js';
import { prepararReuniao, criarReuniaoPedida, descreverPreparada } from './reuniao.js';
import { ErroGoogle, type ClienteGoogle, type OpcoesChamada } from './cliente.js';
import { criarBanco } from './testes/bancoFalso.js';

// Dados fictícios. Terça, 01/12/2026, 14h em Brasília.
const AGORA = new Date('2026-12-01T14:00:00-03:00');

type Rota = (url: string, o: OpcoesChamada) => unknown;
function googleFalso(rota: Rota) {
  const chamadas: { escopo: string; url: string; o: OpcoesChamada }[] = [];
  const g: ClienteGoogle = {
    conta: 'ti@lab.com.br',
    chamar: vi.fn(async (escopo: string, url: string, o: OpcoesChamada = {}) => {
      chamadas.push({ escopo, url, o });
      return rota(url, o);
    }) as ClienteGoogle['chamar'],
  };
  return { g, chamadas };
}

const perfil = (name: string) => ({ name, deleted_at: null, disabled_at: null });
const membro = (id: string, nome: string, extra: Record<string, unknown> = {}) => ({
  id, user_id: `u-${id}`, ativo: true, google_email: `${id}@lab.com.br`, ausente_de: null, ausente_ate: null, ausencia_motivo: null, ausencia_google: null,
  perfil: perfil(nome), ...extra,
});
const fora = (ini: string, fim: string, summary = 'Férias') => ({ id: `ooo-${ini}`, eventType: 'outOfOffice', summary, start: { dateTime: ini }, end: { dateTime: fim } });

describe('sincronizarAusencias (D52)', () => {
  it('grava, mantém a marcada à mão, limpa a que sumiu da Agenda e segue depois de um e-mail errado', async () => {
    const membros = [
      membro('ana', 'Ana Souza'),
      membro('bruno', 'Bruno Lima', { ausente_de: '2026-12-10', ausente_ate: '2026-12-12', ausencia_motivo: 'folga' }),
      membro('caio', 'Caio Reis', { google_email: null }),
      membro('dani', 'Dani Rocha', { ausente_de: '2026-12-03', ausente_ate: '2026-12-04', ausencia_motivo: 'fora do escritório', ausencia_google: '2026-12-03|2026-12-04' }),
      membro('edu', 'Edu Melo', { google_email: 'edu@outro.com' }),
      membro('fabi', 'Fabi Dias', { ativo: false }),
    ];
    const { db } = criarBanco({ tabelas: { ti_agente_membros: membros } });
    const { g, chamadas } = googleFalso((url, o) => {
      if (o.como === 'edu@outro.com') throw new ErroGoogle('invalid_grant: Invalid email or User ID (edu@outro.com)', 400);
      if (o.como === 'ana@lab.com.br') return { items: [fora('2026-12-07T00:00:00-03:00', '2026-12-12T00:00:00-03:00')] };
      if (o.como === 'bruno@lab.com.br') return { items: [fora('2026-12-14T00:00:00-03:00', '2026-12-15T00:00:00-03:00')] };
      return { items: [] };
    });

    const r = await sincronizarAusencias(db, g, { agora: AGORA });
    expect(r).toEqual({ lidos: 3, gravadas: 1, limpas: 1, erros: ['Edu Melo: invalid_grant: Invalid email or User ID (edu@outro.com)'] });
    expect(membros[0]).toMatchObject({ ausente_de: '2026-12-07', ausente_ate: '2026-12-11', ausencia_motivo: 'Férias', ausencia_google: '2026-12-07|2026-12-11' });
    expect(membros[1]).toMatchObject({ ausente_de: '2026-12-10', ausente_ate: '2026-12-12', ausencia_motivo: 'folga' });
    expect(membros[3]).toMatchObject({ ausente_de: null, ausente_ate: null, ausencia_google: null });
    // Só o "fora do escritório", de hoje até 61 dias, na agenda de cada um; sem e-mail e inativo, nada.
    expect(chamadas.map((c) => c.o.como)).toEqual(['ana@lab.com.br', 'bruno@lab.com.br', 'dani@lab.com.br', 'edu@outro.com']);
    expect(chamadas[0].url).toContain('eventTypes=outOfOffice');
    expect(chamadas[0].url).toContain(`timeMin=${encodeURIComponent('2026-12-01T03:00:00.000Z')}`);
    expect(chamadas[0].url).toContain(`timeMax=${encodeURIComponent('2027-01-31T03:00:00.000Z')}`);
  });

  it('sem a coluna do Google (migration não aplicada), não faz nada', async () => {
    const { db } = criarBanco({ falhas: { ti_agente_membros: { select: 'column ti_agente_membros.google_email does not exist' } } });
    const { g, chamadas } = googleFalso(() => ({ items: [] }));
    expect(await sincronizarAusencias(db, g, { agora: AGORA })).toEqual({ lidos: 0, gravadas: 0, limpas: 0, erros: [] });
    expect(chamadas).toEqual([]);
  });
});

describe('reuniaoNaAgenda (D52)', () => {
  it('lê o dia de hoje da conta fixa e acha pelo título', async () => {
    const { g, chamadas } = googleFalso(() => ({
      items: [{ id: 'r', summary: 'Reunião da TI', start: { dateTime: '2026-12-01T15:00:00-03:00' }, end: { dateTime: '2026-12-01T16:00:00-03:00' } }],
    }));
    expect(await reuniaoNaAgenda(g, 'reunião da ti', AGORA)).toMatchObject({ hora: '15:00' });
    expect(chamadas[0].o.como).toBeUndefined();
  });
});

describe('reunião com Meet (D55)', () => {
  const membros = () => [
    membro('ana', 'Ana Souza'),
    membro('bruno', 'Bruno Lima', { google_email: null }),
    membro('gil', 'Gil Prado'),
  ];

  it('prepara: confere, acha os e-mails e diz quem fica sem convite', async () => {
    const { db } = criarBanco({ tabelas: { ti_agente_membros: membros() } });
    const { g } = googleFalso(() => ({}));
    const p = await prepararReuniao(db, {
      quem: { userId: 'u-gil', nome: 'Gil Prado' }, titulo: '', inicio: '2026-12-02T10:00', duracao: 0, convidados: ['u-ana', 'u-bruno', 'u-desconhecido', 'u-gil'],
    }, AGORA, g);
    expect(p).toMatchObject({
      reuniao: { titulo: 'Reunião com Ana e Bruno', dia: '2026-12-02', hora: '10:00', duracao: 30 },
      conta: 'ti@lab.com.br', emails: ['ana@lab.com.br', 'gil@lab.com.br'], com: ['Ana Souza'], sem: ['Bruno Lima'], quemSemEmail: false,
    });
    expect(descreverPreparada(p as never)).toEqual([
      'Vou criar a reunião "Reunião com Ana e Bruno", com Meet, na agenda da TI (ti@lab.com.br):',
      'qua 02/12, 10:00–10:30',
      'Convidados: Ana.',
      'Sem e-mail do Google na aba Membros, fica sem convite: Bruno.',
    ]);
  });

  it('sem o Google configurado ou com data errada, explica', async () => {
    const { db } = criarBanco({ tabelas: { ti_agente_membros: membros() } });
    const pedido = { quem: { userId: 'u-gil', nome: 'Gil' }, titulo: 'Backup', inicio: '2026-12-02T10:00', duracao: 0, convidados: [] };
    expect(await prepararReuniao(db, pedido, AGORA, null)).toEqual({ erro: 'Ainda não consigo marcar reuniões: o Google da EVA não está configurado.' });
    const { g } = googleFalso(() => ({}));
    expect(await prepararReuniao(db, { ...pedido, inicio: '2026-11-30T10:00' }, AGORA, g)).toMatchObject({ erro: expect.stringMatching(/já passou/) });
  });

  it('cria na agenda da conta fixa, com Meet e convite para todos', async () => {
    const { g, chamadas } = googleFalso(() => ({ id: 'ev1', hangoutLink: 'https://meet.google.com/abc-defg-hij', htmlLink: 'https://calendar.google.com/x' }));
    const r = await criarReuniao(g, {
      titulo: 'Backup', dia: '2026-12-02', hora: '10:00', duracao: 30, inicioISO: '2026-12-02T13:00:00.000Z', fimISO: '2026-12-02T13:30:00.000Z',
    }, { convidados: ['Ana@lab.com.br', 'ana@lab.com.br', 'gil@lab.com.br'], descricao: 'Marcada pela EVA.' });
    expect(r).toEqual({ id: 'ev1', link: 'https://meet.google.com/abc-defg-hij', agenda: 'https://calendar.google.com/x' });
    expect(chamadas[0].url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all');
    expect(chamadas[0].o).toMatchObject({
      metodo: 'POST',
      corpo: {
        summary: 'Backup', start: { dateTime: '2026-12-02T13:00:00.000Z', timeZone: 'America/Sao_Paulo' },
        attendees: [{ email: 'ana@lab.com.br' }, { email: 'gil@lab.com.br' }],
        conferenceData: { createRequest: { conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      },
    });
  });

  it('o erro do Google vira texto e fica registrado em Configurações', async () => {
    const config = [{ id: true, google_ultimo_erro: null }];
    const { db } = criarBanco({ tabelas: { ti_agente_config: config } });
    const { g } = googleFalso(() => { throw new ErroGoogle('403 PERMISSION_DENIED: Calendar API has not been used in project 1', 403); });
    const r = await criarReuniaoPedida(db, { reuniao: { titulo: 'x', dia: '2026-12-02', hora: '10:00', duracao: 30, inicioISO: '', fimISO: '' }, emails: [] }, 'Gil', g);
    expect(r).toEqual({ erro: 'Não consegui criar a reunião: Uma das APIs (Agenda, Drive ou Gmail) não está ativada no projeto do Google Cloud da conta de serviço.' });
    expect(config[0].google_ultimo_erro).toBe('403 PERMISSION_DENIED: Calendar API has not been used in project 1');
  });
});
