import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { FichaAplis } from './conferencia.js';
import { enviar, previaEnvio, type DependenciasEnvio } from './envio.js';

const ficha = (cod: string, idFonte: number | null = 1009): FichaAplis => ({
  idRequisicao: 1, codRequisicao: cod, paciente: 'Fulano', idFontePagadora: idFonte, fontePagadora: 'CASSI', idConvenio: 3, convenio: 'CASSI', clinicaId: 412, clinica: 'CLAFS',
});

function deps(existentes: Record<string, unknown>[], rpcSaida: unknown[] = []) {
  const chamadas: { fichas: string[][]; rpc: Record<string, unknown> | null } = { fichas: [], rpc: null };
  const cliente = {
    from: () => ({ select: () => ({ in: async () => ({ data: existentes, error: null }) }) }),
    rpc: async (_nome: string, args: Record<string, unknown>) => {
      chamadas.rpc = args;
      return { data: rpcSaida, error: null };
    },
  } as unknown as SupabaseClient;
  const d: DependenciasEnvio = {
    cliente,
    fichas: async (cods) => {
      chamadas.fichas.push(cods);
      return new Map(cods.map((c) => [c, c === '0000000000009' ? new Error('sem dados') : ficha(c, c === '0000000000008' ? 1290 : 1009)]));
    },
    fontesExcluidas: async () => new Set([1290]),
    setorDoEnvio: async () => 'admissao',
  };
  return { d, chamadas };
}

const operador = { id: 'u1', nome: 'Camila', permissoes: ['canEnviarGuias'] };

describe('envio do Atendimento', () => {
  it('busca no apLIS só as que não estão na fila e recusa fonte excluída ou ficha ausente', async () => {
    const { d, chamadas } = deps(
      [{ cod_requisicao: '0000000000001', status: 'aguardando' }],
      [{ cod_requisicao: '0000000000001', resultado: 'enviada' }, { cod_requisicao: '0000000000002', resultado: 'reenviada' }],
    );
    const r = await enviar(operador, ['0000000000001', '0000000000002', '0000000000008', '0000000000009', '0000000000001', 'lixo'], d);
    expect(chamadas.fichas).toEqual([['0000000000002', '0000000000008', '0000000000009']]);
    const linhas = chamadas.rpc?.p_linhas as { cod_requisicao: string; clinica_nome?: string }[];
    expect(linhas.map((l) => l.cod_requisicao)).toEqual(['0000000000001', '0000000000002']);
    expect(linhas[1].clinica_nome).toBe('CLAFS');
    expect(chamadas.rpc?.p_setor).toBe('admissao');
    expect(r).toMatchObject({ setor: 'admissao', enviadas: 1, reenviadas: 1 });
    expect(r.recusadas.map((x) => x.cod)).toEqual(['0000000000008', '0000000000009']);
  });

  it('prévia recusa guia que a Admissão já enviou', async () => {
    const { d } = deps([{ cod_requisicao: '0000000000001', status: 'aguardando', setor: 'admissao', envio_id: null }]);
    expect(await previaEnvio('0000000000001', d)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Admissão/) });
  });
});
