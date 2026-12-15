import { describe, expect, it, vi } from 'vitest';

vi.mock('../analisarReuniao.js', () => ({ analisarReuniao: vi.fn(async (_db: unknown, _ia: unknown, id: string) => ({ reuniaoId: id, ok: true })) }));

import { analisarUmaDoMeet, importarNotasDoMeet } from './notas.js';
import { analisarReuniao } from '../analisarReuniao.js';
import { ErroGoogle, type ClienteGoogle, type OpcoesChamada } from './cliente.js';
import { criarBanco } from './testes/bancoFalso.js';

// Dados fictícios. Terça, 01/12/2026, 14h em Brasília.
const AGORA = new Date('2026-12-01T14:00:00-03:00');
const NOTAS = `# Reunião da TI\n\n${'- Decidimos trocar o switch do 2º andar até sexta (Ana).\n'.repeat(10)}`;
const doc = (fileId: string, title: string) => ({ fileId, title, fileUrl: `https://docs.google.com/document/d/${fileId}`, mimeType: 'application/vnd.google-apps.document' });
const evento = (id: string, summary: string, fim: string, attachments: unknown[]) => ({
  id, summary, start: { dateTime: '2026-12-01T09:00:00-03:00' }, end: { dateTime: fim }, attachments, updated: '2026-12-01T12:00:00Z',
});

function googleFalso(rota: (url: string, o: OpcoesChamada) => unknown) {
  const urls: string[] = [];
  const g: ClienteGoogle = {
    conta: 'ti@lab.com.br',
    chamar: vi.fn(async (_e: string, url: string, o: OpcoesChamada = {}) => { urls.push(url); return rota(url, o); }) as ClienteGoogle['chamar'],
  };
  return { g, urls };
}

describe('importarNotasDoMeet (D53)', () => {
  it('guarda as anotações das reuniões terminadas; espera as que ainda não saíram e pula as sem acesso', async () => {
    const reunioes: Record<string, unknown>[] = [{ id: 'r0', google_evento_id: 'ja', status: 'analisada' }];
    const { db } = criarBanco({ tabelas: { ti_agente_reunioes: reunioes } });
    const { g, urls } = googleFalso((url) => {
      if (url.includes('/calendar/')) {
        return {
          items: [
            evento('e1', 'Reunião da TI', '2026-12-01T10:00:00-03:00', [doc('d1', 'Reunião da TI - Anotações do Gemini'), doc('t1', 'Reunião da TI - Transcrição')]),
            evento('e2', 'Daily', '2026-12-01T15:00:00-03:00', [doc('d2', 'Daily - Anotações do Gemini')]),
            evento('e3', 'Fornecedor', '2026-12-01T11:00:00-03:00', [doc('d3', 'Fornecedor - Anotações do Gemini')]),
            evento('ja', 'Antiga', '2026-11-30T10:00:00-03:00', [doc('d4', 'Antiga - Anotações do Gemini')]),
            evento('e5', 'Externa', '2026-12-01T12:00:00-03:00', [doc('d5', 'Externa - Anotações do Gemini')]),
            evento('e6', 'Sem anotações', '2026-12-01T12:00:00-03:00', []),
          ],
        };
      }
      if (url.includes('/d1/')) return NOTAS;
      if (url.includes('/d3/')) return 'As anotações estão sendo geradas.';
      if (url.includes('/d5/')) throw new ErroGoogle('404 NOT_FOUND: File not found: d5.', 404);
      throw new Error(`inesperado: ${url}`);
    });

    expect(await importarNotasDoMeet(db, g, { agora: AGORA })).toEqual({ eventos: 4, novas: 1, aguardando: 1, semAcesso: ['Externa'] });
    expect(reunioes[1]).toMatchObject({
      origem: 'meet', google_evento_id: 'e1', titulo: 'Reunião da TI', realizada_em: '2026-12-01T09:00:00-03:00', resumo_markdown: NOTAS.trim(),
      web_url: 'https://docs.google.com/document/d/d1', status: 'pendente',
    });
    expect(urls[0]).toContain(`timeMin=${encodeURIComponent('2026-11-28T17:00:00.000Z')}`);
    expect(urls).toContain('https://www.googleapis.com/drive/v3/files/d1/export?mimeType=text%2Fmarkdown');
    // A já guardada não é exportada de novo.
    expect(urls.some((u) => u.includes('/d4/'))).toBe(false);
  });

  it('sem Markdown, exporta em texto simples', async () => {
    const reunioes: Record<string, unknown>[] = [];
    const { db } = criarBanco({ tabelas: { ti_agente_reunioes: reunioes } });
    const { g } = googleFalso((url) => {
      if (url.includes('/calendar/')) return { items: [evento('e1', 'Reunião', '2026-12-01T10:00:00-03:00', [doc('d1', 'Notes by Gemini')])] };
      if (url.includes('text%2Fmarkdown')) throw new ErroGoogle('400 INVALID_ARGUMENT: Export format not supported', 400);
      return NOTAS;
    });
    expect((await importarNotasDoMeet(db, g, { agora: AGORA })).novas).toBe(1);
  });

  it('outro erro do Google para a importação', async () => {
    const { db } = criarBanco();
    const { g } = googleFalso(() => { throw new ErroGoogle('403 PERMISSION_DENIED: Calendar API has not been used', 403); });
    await expect(importarNotasDoMeet(db, g, { agora: AGORA })).rejects.toThrow('Calendar API');
  });
});

describe('analisarUmaDoMeet (D53)', () => {
  it('pega a pendente mais antiga do Meet, trava e analisa', async () => {
    const reunioes = [
      { id: 'g1', origem: 'granola', status: 'pendente', created_at: '2026-12-01T08:00:00Z' },
      { id: 'm2', origem: 'meet', status: 'pendente', created_at: '2026-12-01T13:00:00Z' },
      { id: 'm1', origem: 'meet', status: 'pendente', created_at: '2026-12-01T12:00:00Z' },
    ];
    const { db } = criarBanco({ tabelas: { ti_agente_reunioes: reunioes } });
    expect(await analisarUmaDoMeet(db, {} as never)).toEqual({ reuniaoId: 'm1', ok: true });
    expect(reunioes[2].status).toBe('analisando');
    expect(analisarReuniao).toHaveBeenCalledWith(db, {}, 'm1');
  });

  it('sem pendente do Meet, nada', async () => {
    const { db } = criarBanco({ tabelas: { ti_agente_reunioes: [{ id: 'g1', origem: 'granola', status: 'pendente' }] } });
    expect(await analisarUmaDoMeet(db, {} as never)).toBeNull();
  });
});
