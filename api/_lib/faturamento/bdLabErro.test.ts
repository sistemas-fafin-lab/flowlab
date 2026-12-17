import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// S-20 (auditoria 2026-12-03): a mensagem crua do MySQL (nome de tabela, coluna,
// host do túnel) não pode chegar ao navegador. Ela fica só no log do servidor.
const ERRO_MYSQL = "Unknown column 'p.CPF' in 'field list' (lab.paciente @ 0.tcp.sa.ngrok.io:12345)";

vi.mock('mysql2/promise', () => {
  const erro = () => Promise.reject(Object.assign(new Error(ERRO_MYSQL), { code: 'ER_BAD_FIELD_ERROR' }));
  return {
    default: {
      createPool: () => ({ getConnection: erro }),
      createConnection: erro,
    },
  };
});

describe('erro do banco do laboratório devolvido ao navegador', () => {
  beforeEach(() => {
    vi.stubEnv('DB_HOST', 'host-de-teste');
    vi.stubEnv('DB_USER', 'usuario-de-teste');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('Faturamento: comConexao devolve mensagem genérica e registra o detalhe no log', async () => {
    const { comConexao } = await import('./bdLab/conexao.js');
    const r = await comConexao('teste', async () => 'nunca');
    expect(r).toEqual({ erro: { status: 502, mensagem: 'Não foi possível consultar o banco do laboratório.' } });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Unknown column'));
  });

  it('Qualidade: a consulta devolve mensagem genérica e registra o detalhe no log', async () => {
    const { listarOcorrenciasLis } = await import('../qualidade/bdLabQualidade.js');
    const r = await listarOcorrenciasLis('2026-11-01', '2026-11-30');
    expect(r).toEqual({ erro: { status: 502, mensagem: 'Não foi possível consultar o banco do laboratório.' } });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Unknown column'));
  });
});
