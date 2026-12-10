import { describe, expect, it, vi } from 'vitest';
import { sincronizarAdmissao, type DependenciasSincronizacao } from './sincronizar.js';

const AGORA = new Date('2026-12-07T15:00:00Z');

function deps(extra: Partial<DependenciasSincronizacao> = {}): DependenciasSincronizacao & { logs: unknown[] } {
  const logs: unknown[] = [];
  return {
    logs,
    agora: () => AGORA,
    configurado: () => true,
    reservar: vi.fn(async () => ({ reservado: true, marcaDagua: '2026-12-07T14:00:00.000Z' })),
    concluir: vi.fn(async () => undefined),
    abrirLog: vi.fn(async () => 1),
    fecharLog: vi.fn(async (_id, r) => { logs.push(r); }),
    lerAdmissoes: vi.fn(async () => ({ admissoes: [], novaMarca: '2026-12-07T14:58:00.000Z', truncado: false })),
    registrar: vi.fn(async (l) => ({ lidas: l.length, importadas: l.length, atualizadas: 0, readmissoes: 0, ignoradas: 0 })),
    ...extra,
  };
}

describe('sincronizarAdmissao', () => {
  it('a tela respeita a trava de 5 min: sem reserva, não lê o banco', async () => {
    const d = deps({ reservar: vi.fn(async () => ({ reservado: false, marcaDagua: null })) });
    const r = await sincronizarAdmissao({ disparo: 'tela' }, d);
    expect(r.status).toBe('recente');
    expect(d.reservar).toHaveBeenCalledWith('admissao', 300);
    expect(d.lerAdmissoes).not.toHaveBeenCalled();
  });

  it('lê da marca d\'água menos 10 min, grava e avança a marca', async () => {
    const d = deps();
    const r = await sincronizarAdmissao({ disparo: 'rotina' }, d);
    expect(d.reservar).toHaveBeenCalledWith('admissao', 0);
    expect(d.lerAdmissoes).toHaveBeenCalledWith(new Date('2026-12-04T15:00:00.000Z'), AGORA);
    expect(d.concluir).toHaveBeenCalledWith('admissao', '2026-12-07T14:58:00.000Z');
    expect(r.status).toBe('ok');
    expect(d.logs).toHaveLength(1);
  });

  it('sem marca d\'água, a primeira leitura cobre 2 dias', async () => {
    const d = deps({ reservar: vi.fn(async () => ({ reservado: true, marcaDagua: null })) });
    await sincronizarAdmissao({ disparo: 'tela' }, d);
    expect(d.lerAdmissoes).toHaveBeenCalledWith(new Date('2026-12-05T15:00:00.000Z'), AGORA);
  });

  it('banco fora: vira erro no resumo e no log, sem mover a marca', async () => {
    const d = deps({ lerAdmissoes: vi.fn(async () => { throw new Error('ECONNREFUSED'); }) });
    const r = await sincronizarAdmissao({ disparo: 'tela' }, d);
    expect(r.status).toBe('erro');
    expect(d.concluir).not.toHaveBeenCalled();
    expect(d.logs[0]).toMatchObject({ status: 'erro' });
  });

  it('sem ADMISSAO_DB_URL não reserva nada', async () => {
    const d = deps({ configurado: () => false });
    expect((await sincronizarAdmissao({ disparo: 'tela' }, d)).status).toBe('nao_configurado');
    expect(d.reservar).not.toHaveBeenCalled();
  });
});
