import { describe, expect, it } from 'vitest';
import { entraNaFila, prepararLinhas, registrarAdmissoes, type AdmissaoLida, type DependenciasRegistro } from './registrarAdmissoes.js';

const adm = (cod: string, fonte: number | null, admitidaEm: string | null, extra: Partial<AdmissaoLida> = {}): AdmissaoLida => ({
  codRequisicao: cod,
  idRequisicaoAplis: null,
  pacienteNome: 'Paciente',
  idFontePagadora: fonte,
  fontePagadoraNome: null,
  idConvenio: 1,
  convenioNome: 'CASSI',
  admitidaEm,
  admitidaPorLogin: 'Maria.Silva ',
  admitidaPorNome: 'Maria',
  ...extra,
});

const CASSI = 1009;
const NEXUS = 1290;
const CBMDF = 1210;
const excluidas = new Set([NEXUS, 1123, 1387, 1014]);

describe('entraNaFila', () => {
  it('toda fonte entra, menos as excluídas; sem fonte fica de fora', () => {
    expect(entraNaFila(CASSI, excluidas)).toBe(true);
    expect(entraNaFila(CBMDF, excluidas)).toBe(true);
    expect(entraNaFila(99999, excluidas)).toBe(true);
    expect(entraNaFila(NEXUS, excluidas)).toBe(false);
    expect(entraNaFila(null, excluidas)).toBe(false);
  });
});

describe('prepararLinhas', () => {
  it('só a fonte pagadora decide a fila (local de origem não importa)', () => {
    const { linhas, foraDaFila } = prepararLinhas(
      [adm('0000000000001', CASSI, '2026-12-01T10:00:00Z'), adm('0000000000002', NEXUS, '2026-12-01T10:00:00Z')],
      excluidas,
    );
    expect(linhas.map((l) => l.cod_requisicao)).toEqual(['0000000000001']);
    expect(foraDaFila).toBe(1);
  });

  it('ignora sem fonte e nº de requisição fora do formato', () => {
    const { linhas, foraDaFila } = prepararLinhas([adm('123', CASSI, null), adm('0000000000003', null, null)], excluidas);
    expect(linhas).toEqual([]);
    expect(foraDaFila).toBe(2);
  });

  it('remove repetição exata, ordena pela admissão e normaliza o login', () => {
    const { linhas } = prepararLinhas(
      [
        adm('0000000000001', CASSI, '2026-12-02T10:00:00Z'),
        adm('0000000000001', CASSI, '2026-12-01T10:00:00Z'),
        adm('0000000000001', CASSI, '2026-12-01T10:00:00Z'),
        adm('0000000000009', CASSI, null),
      ],
      excluidas,
    );
    expect(linhas.map((l) => [l.cod_requisicao, l.admitida_em])).toEqual([
      ['0000000000001', '2026-12-01T10:00:00Z'],
      ['0000000000001', '2026-12-02T10:00:00Z'],
      ['0000000000009', null],
    ]);
    expect(linhas[0].admitida_por_login).toBe('maria.silva');
  });
});

describe('registrarAdmissoes', () => {
  it('envia em lotes de 500 e soma o resumo', async () => {
    const chamadas: number[] = [];
    const deps: DependenciasRegistro = {
      fontesExcluidas: async () => excluidas,
      async registrar(linhas) {
        chamadas.push(linhas.length);
        return { importadas: linhas.length, atualizadas: 0, readmissoes: 0, ignoradas: 0 };
      },
    };
    const lista = Array.from({ length: 1201 }, (_, i) => adm(String(i).padStart(13, '0'), CASSI, '2026-12-01T10:00:00Z'));
    lista.push(adm('9999999999999', NEXUS, null));
    const r = await registrarAdmissoes(lista, 'admissao', deps);
    expect(chamadas).toEqual([500, 500, 201]);
    expect(r).toEqual({ lidas: 1202, importadas: 1201, atualizadas: 0, readmissoes: 0, ignoradas: 1 });
  });

  it('tudo o que vem do sistema de Admissão é do setor de Admissão', async () => {
    let enviadas: { setor: string | null }[] = [];
    const deps: DependenciasRegistro = {
      fontesExcluidas: async () => excluidas,
      async registrar(linhas) {
        enviadas = linhas;
        return { importadas: 0, atualizadas: 0, readmissoes: 0, ignoradas: 0 };
      },
    };
    await registrarAdmissoes([adm('0000000000001', CASSI, '2026-12-01T10:00:00Z'), { ...adm('0000000000002', CASSI, null), admitidaPorLogin: 'outra' }], 'admissao', deps);
    expect(enviadas.map((l) => l.setor)).toEqual(['admissao', 'admissao']);
  });

  it('do backup do apLIS: equipe da Admissão é Admissão, o resto é Atendimento', async () => {
    let enviadas: { admitida_por_login: string | null; setor: string | null }[] = [];
    const deps: DependenciasRegistro = {
      fontesExcluidas: async () => excluidas,
      async registrar(linhas) {
        enviadas = linhas;
        return { importadas: 0, atualizadas: 0, readmissoes: 0, ignoradas: 0 };
      },
    };
    await registrarAdmissoes(
      [
        adm('0000000000001', CASSI, '2026-12-01T10:00:00Z'),
        { ...adm('0000000000002', CASSI, '2026-12-01T11:00:00Z'), admitidaPorLogin: 'Vanessa.Cunha' },
        { ...adm('0000000000003', CASSI, null), admitidaPorLogin: null, admitidaPorNome: 'MONICA TEODORO DE FRANCA' },
      ],
      'aplis',
      deps,
    );
    expect(enviadas.map((l) => l.setor)).toEqual(['atendimento', 'admissao', 'admissao']);
  });

  it('lista vazia não consulta nada', async () => {
    const deps: DependenciasRegistro = {
      fontesExcluidas: async () => { throw new Error('não deveria'); },
      registrar: async () => { throw new Error('não deveria'); },
    };
    expect((await registrarAdmissoes([], 'aplis', deps)).lidas).toBe(0);
  });
});
