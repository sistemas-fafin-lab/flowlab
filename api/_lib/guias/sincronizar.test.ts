import { describe, expect, it, vi } from 'vitest';
import { reconciliarBackup, sincronizarAdmissao, type DependenciasSincronizacao } from './sincronizar.js';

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
    lerBackup: vi.fn(async () => ({ admissoes: [], pedidosExternos: [], dadoAte: '2026-12-07T01:00:00.000Z' })),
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

describe('reconciliarBackup', () => {
  it('admissões direto no apLIS e pedidos externos com origens distintas; janela de 2 dias', async () => {
    const adm = [{ codRequisicao: '1' }] as never[];
    const ext = [{ codRequisicao: '2' }, { codRequisicao: '3' }] as never[];
    const agora = new Date('2026-12-16T15:00:00Z');
    const d = deps({
      agora: () => agora,
      reservar: vi.fn(async () => ({ reservado: true, marcaDagua: '2026-12-16T14:00:00.000Z' })),
      lerBackup: vi.fn(async () => ({ admissoes: adm, pedidosExternos: ext, dadoAte: '2026-12-07T01:00:00.000Z' })),
    });
    const r = await reconciliarBackup({ disparo: 'rotina' }, d);
    expect(d.lerBackup).toHaveBeenCalledWith(new Date('2026-12-14T14:00:00.000Z'), agora);
    expect(d.registrar).toHaveBeenNthCalledWith(1, adm, 'aplis');
    expect(d.registrar).toHaveBeenNthCalledWith(2, ext, 'pedido_externo');
    expect(d.concluir).toHaveBeenCalledWith('aplis', '2026-12-07T01:00:00.000Z');
    expect(r).toMatchObject({ status: 'ok', lidas: 3, importadas: 3 });
  });

  it('nada antes de 11/12/2026 é lido (rotina e Importar período)', async () => {
    const d = deps();
    await reconciliarBackup({ disparo: 'manual', desde: new Date('2026-12-01T03:00:00Z'), ate: new Date('2026-12-14T03:00:00Z') }, d);
    expect(d.lerBackup).toHaveBeenCalledWith(new Date('2026-12-11T03:00:00.000Z'), new Date('2026-12-14T03:00:00Z'));
  });

  it('erro do backup não avança a marca', async () => {
    const d = deps({ lerBackup: vi.fn(async () => ({ erro: { status: 502, mensagem: 'túnel' } })) });
    expect((await reconciliarBackup({ disparo: 'rotina' }, d)).status).toBe('erro');
    expect(d.concluir).not.toHaveBeenCalled();
  });
});
