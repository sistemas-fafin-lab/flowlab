import { describe, expect, it } from 'vitest';
import { inicioDaLeitura, JANELA_CONFIRMACAO_MS, mapearLinhaAdmissao, SOBREPOSICAO_MS } from './bancoAdmissao.js';
import { dataDoBackupParaIso, isoParaDataDoBackup, mapearLinhaBackup } from './backupAplis.js';

describe('mapearLinhaAdmissao (view flowlab.guias_admitidas)', () => {
  it('mapeia as colunas do contrato', () => {
    const a = mapearLinhaAdmissao({
      cod_requisicao: '0085012345678',
      admitida_em: new Date('2026-10-13T16:46:56.733Z'),
      salva_em: new Date('2026-10-13T16:46:50Z'),
      admitida_por_nome: 'Maria Silva',
      admitida_por_login_aplis: 'maria.silva',
      paciente_nome: 'Fulano',
      id_fonte_pagadora: 1123,
      fonte_pagadora: 'Medigest',
      id_convenio: 1000,
      convenio_nome: 'BRADESCO',
      id_local_origem: 412,
    });
    expect(a).toEqual({
      codRequisicao: '0085012345678',
      idRequisicaoAplis: null,
      pacienteNome: 'Fulano',
      idFontePagadora: 1123,
      fontePagadoraNome: 'Medigest',
      idConvenio: 1000,
      convenioNome: 'BRADESCO',
      admitidaEm: '2026-10-13T16:46:56.733Z',
      admitidaPorLogin: 'maria.silva',
      admitidaPorNome: 'Maria Silva',
      clinicaId: 412,
      salvaEm: '2026-10-13T16:46:50.000Z',
    });
  });

  it('sem admitida_em usa salva_em; sem cod ou salva_em descarta; texto vazio vira null', () => {
    expect(mapearLinhaAdmissao({ cod_requisicao: '1', salva_em: '2026-12-01T10:00:00Z', admitida_por_nome: ' ' })).toMatchObject({
      admitidaEm: '2026-12-01T10:00:00.000Z',
      admitidaPorNome: null,
      idFontePagadora: null,
    });
    expect(mapearLinhaAdmissao({ cod_requisicao: null, salva_em: '2026-12-01T10:00:00Z' })).toBeNull();
    expect(mapearLinhaAdmissao({ cod_requisicao: '1', salva_em: null })).toBeNull();
  });

  it('a leitura recomeça 10 min antes da marca d\'água', () => {
    const padrao = new Date('2026-12-01T00:00:00Z');
    const agora = new Date('2026-12-07T12:00:00Z');
    expect(inicioDaLeitura(null, padrao, agora)).toBe(padrao);
    expect(inicioDaLeitura('2026-12-03T12:00:00Z', padrao, agora).getTime()).toBe(Date.parse('2026-12-03T12:00:00Z') - SOBREPOSICAO_MS);
    // Confirmação de envio tardia: relê sempre os últimos 3 dias.
    expect(inicioDaLeitura('2026-12-07T11:59:00Z', padrao, agora).getTime()).toBe(agora.getTime() - JANELA_CONFIRMACAO_MS);
  });
});

describe('backup do apLIS', () => {
  it('DtaEvento (Brasília, sem fuso) ↔ ISO', () => {
    expect(dataDoBackupParaIso('2026-12-04 07:41:53')).toBe('2026-12-04T10:41:53.000Z');
    expect(dataDoBackupParaIso('')).toBeNull();
    expect(dataDoBackupParaIso('04/12/2026')).toBeNull();
    expect(isoParaDataDoBackup(new Date('2026-12-04T03:00:00Z'))).toBe('2026-12-04 00:00:00');
  });

  it('mapeia a linha do evento de admissão', () => {
    expect(
      mapearLinhaBackup({
        IdRequisicao: '987', CodRequisicao: '0085012345678', IdFontePagadora: 1009, NomFontePagadora: 'CASSI',
        IdConvenio: '55', NomConvenio: 'CASSI', NomPaciente: 'Fulano', DtaEvento: '2026-12-04 07:41:53',
        LoginUsuario: 'maria', NomUsuario: 'Maria', IdLocalOrigem: 412, NomLocalOrigem: 'CLAFS',
      }),
    ).toEqual({
      codRequisicao: '0085012345678', idRequisicaoAplis: 987, pacienteNome: 'Fulano', idFontePagadora: 1009,
      fontePagadoraNome: 'CASSI', idConvenio: 55, convenioNome: 'CASSI', admitidaEm: '2026-12-04T10:41:53.000Z',
      admitidaPorLogin: 'maria', admitidaPorNome: 'Maria', clinicaId: 412, clinicaNome: 'CLAFS',
    });
    expect(mapearLinhaBackup({ CodRequisicao: '' })).toBeNull();
  });
});

describe('nomeDoBanco', () => {
  it('lê o banco da URL e devolve vazio sem ele', async () => {
    const { nomeDoBanco } = await import('./bancoAdmissao.js');
    expect(nomeDoBanco('postgresql://u.ref:x@h.pooler.supabase.com:6543/postgres')).toBe('postgres');
    expect(nomeDoBanco('postgresql://u.ref:x@h.pooler.supabase.com:6543/')).toBe('');
    expect(nomeDoBanco('postgresql://u.ref:x@h.pooler.supabase.com:6543')).toBe('');
    const { comBancoPadrao } = await import('./bancoAdmissao.js');
    expect(comBancoPadrao('postgresql://u.ref:x@h.pooler.supabase.com:6543/')).toBe('postgresql://u.ref:x@h.pooler.supabase.com:6543/postgres');
    expect(comBancoPadrao('postgresql://u.ref:x@h:6543/outro')).toBe('postgresql://u.ref:x@h:6543/outro');
  });
});
