import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./agenda.js', () => ({
  sincronizarAusencias: vi.fn(async () => ({ lidos: 2, gravadas: 1, limpas: 0, erros: [] })),
  reuniaoNaAgenda: vi.fn(async () => null),
}));
vi.mock('./notas.js', () => ({
  importarNotasDoMeet: vi.fn(async () => ({ eventos: 1, novas: 1, aguardando: 0, semAcesso: [] })),
  analisarUmaDoMeet: vi.fn(async () => null),
}));
vi.mock('./gmail.js', () => ({ lerCaixaDeEntrada: vi.fn(async () => ({ lidos: 0, chamados: [], comentarios: 0, ignorados: 0, erros: [], pulado: null })) }));

import { horaDaReuniaoNaAgenda, rodarGoogle } from './rodar.js';
import { reuniaoNaAgenda, sincronizarAusencias } from './agenda.js';
import { analisarUmaDoMeet, importarNotasDoMeet } from './notas.js';
import { lerCaixaDeEntrada } from './gmail.js';
import { ErroGoogle, type ClienteGoogle } from './cliente.js';
import { criarBanco } from './testes/bancoFalso.js';

// Dados fictícios. Terça, 01/12/2026, 14h em Brasília.
const AGORA = new Date('2026-12-01T14:00:00-03:00');
const G: ClienteGoogle = { conta: 'ti@lab.com.br', chamar: vi.fn() as ClienteGoogle['chamar'] };
const config = (c: Record<string, unknown> = {}) => [{
  id: true, google_agenda_ativa: false, reuniao_agenda_titulo: null, google_notas_ativa: false, google_gmail_ativo: false,
  gmail_desde: null, gmail_solicitante_padrao: null, google_ausencias_em: null, google_notas_em: null, google_ultimo_erro: null, google_verificado_em: null, ...c,
}];

beforeEach(() => vi.clearAllMocks());

describe('rodarGoogle', () => {
  it('sem a migration, desligado ou sem as variáveis, não chama o Google', async () => {
    expect(await rodarGoogle(criarBanco({ falhas: { ti_agente_config: { select: 'column does not exist' } } }).db, {} as never, { agora: AGORA, cliente: G }))
      .toEqual({ pulado: 'Sem as colunas do Google (migration 20261201162300 não aplicada).' });
    expect(await rodarGoogle(criarBanco({ tabelas: { ti_agente_config: config() } }).db, {} as never, { agora: AGORA, cliente: G }))
      .toEqual({ pulado: 'Google desligado em Configurações.' });
    expect((await rodarGoogle(criarBanco({ tabelas: { ti_agente_config: config({ google_gmail_ativo: true }) } }).db, {} as never, { agora: AGORA, cliente: null })).pulado)
      .toMatch(/GOOGLE_SA_CLIENT_EMAIL/);
    expect(lerCaixaDeEntrada).not.toHaveBeenCalled();
  });

  it('ausências e anotações de hora em hora; a análise e o Gmail a cada volta', async () => {
    const cfg = config({
      google_agenda_ativa: true, google_notas_ativa: true, google_gmail_ativo: true,
      google_ausencias_em: '2026-12-01T16:30:00Z', google_notas_em: '2026-12-01T15:00:00Z',
    });
    const { db } = criarBanco({ tabelas: { ti_agente_config: cfg } });
    const r = await rodarGoogle(db, {} as never, { agora: AGORA, cliente: G });
    // Ausências há 30 min: espera. Anotações há 2 h: busca.
    expect(sincronizarAusencias).not.toHaveBeenCalled();
    expect(importarNotasDoMeet).toHaveBeenCalledTimes(1);
    expect(analisarUmaDoMeet).toHaveBeenCalledTimes(1);
    expect(lerCaixaDeEntrada).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ pulado: null, notas: { novas: 1 }, gmail: { lidos: 0 } });
    expect(cfg[0]).toMatchObject({ google_notas_em: AGORA.toISOString(), google_ausencias_em: '2026-12-01T16:30:00Z', google_ultimo_erro: null, google_verificado_em: AGORA.toISOString() });
  });

  it('o primeiro erro do Google fica em Configurações; a hora da parte que falhou não anda', async () => {
    vi.mocked(sincronizarAusencias).mockResolvedValueOnce({ lidos: 1, gravadas: 0, limpas: 0, erros: ['Edu: invalid_grant: Invalid email'] });
    vi.mocked(lerCaixaDeEntrada).mockRejectedValueOnce(new ErroGoogle('unauthorized_client: x', 401));
    const cfg = config({ google_agenda_ativa: true, google_gmail_ativo: true });
    const { db } = criarBanco({ tabelas: { ti_agente_config: cfg } });
    const r = await rodarGoogle(db, {} as never, { agora: AGORA, cliente: G });
    expect(r.gmail).toEqual({ erro: 'unauthorized_client: x' });
    expect(cfg[0]).toMatchObject({ google_ultimo_erro: 'Edu: invalid_grant: Invalid email', google_ausencias_em: AGORA.toISOString() });
  });

  it('só a análise na volta não mexe na situação do Google', async () => {
    const cfg = config({ google_notas_ativa: true, google_notas_em: '2026-12-01T16:50:00Z', google_ultimo_erro: 'antigo' });
    const { db } = criarBanco({ tabelas: { ti_agente_config: cfg } });
    await rodarGoogle(db, {} as never, { agora: AGORA, cliente: G });
    expect(importarNotasDoMeet).not.toHaveBeenCalled();
    expect(analisarUmaDoMeet).toHaveBeenCalledTimes(1);
    expect(cfg[0].google_ultimo_erro).toBe('antigo');
  });
});

describe('horaDaReuniaoNaAgenda (D52)', () => {
  const banco = (c: Record<string, unknown>) => criarBanco({ tabelas: { ti_agente_config: config(c) } }).db;

  it('com a Agenda e o título, a hora real de hoje; sem a reunião hoje, "sem"', async () => {
    vi.mocked(reuniaoNaAgenda).mockResolvedValueOnce({ titulo: 'Reunião da TI', hora: '15:30', inicio: '' });
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: 'Reunião da TI' }), AGORA, G)).toEqual({ hora: '15:30' });
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: 'Reunião da TI' }), AGORA, G)).toBe('sem');
  });

  it('vale o fixo de Configurações: desligada, sem título, sem Google, fim de semana ou erro', async () => {
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: false, reuniao_agenda_titulo: 'Reunião' }), AGORA, G)).toBeNull();
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: '  ' }), AGORA, G)).toBeNull();
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: 'Reunião' }), AGORA, null)).toBeNull();
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: 'Reunião' }), new Date('2026-12-05T10:00:00-03:00'), G)).toBeNull();
    vi.mocked(reuniaoNaAgenda).mockRejectedValueOnce(new ErroGoogle('500', 500));
    expect(await horaDaReuniaoNaAgenda(banco({ google_agenda_ativa: true, reuniao_agenda_titulo: 'Reunião' }), AGORA, G)).toBeNull();
  });
});
