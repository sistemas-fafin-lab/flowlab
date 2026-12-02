import { describe, expect, it } from 'vitest';
import { podeRepetirAplis, sugerirLoginAplis, textoCriadoNoAplis, type ResultadoAplis } from './aplisUsuario';

describe('sugerirLoginAplis', () => {
  it('primeiro e último nome, minúsculo e sem acento', () => {
    expect(sugerirLoginAplis('Maria da Silva')).toBe('maria.silva');
    expect(sugerirLoginAplis('José Antônio Conceição')).toBe('jose.conceicao');
  });
  it('ignora ligações e espaços sobrando', () => {
    expect(sugerirLoginAplis('  Ana   de  Souza  ')).toBe('ana.souza');
  });
  it('uma palavra só vira o próprio login', () => {
    expect(sugerirLoginAplis('Beatriz')).toBe('beatriz');
  });
  it('curto demais ou vazio: não sugere', () => {
    expect(sugerirLoginAplis('')).toBe('');
    expect(sugerirLoginAplis('Jo')).toBe('');
  });
  it('só letras e números no resultado', () => {
    expect(sugerirLoginAplis("D'Ávila Santos-Lima")).toMatch(/^[a-z0-9.]+$/);
  });
});

const resultado = (extra: Partial<ResultadoAplis> = {}): ResultadoAplis => ({
  status: 'criado',
  mensagem: '',
  idUsuario: 5,
  login: 'maria.silva',
  modelo: 'ana.modelo',
  copiado: { grupos: 1, funcionalidades: 12, setores: 2 },
  ...extra,
});

describe('textoCriadoNoAplis', () => {
  it('conta com plural certo', () => {
    expect(textoCriadoNoAplis(resultado())).toBe('Criado no apLIS (maria.silva) com 1 grupo, 12 funcionalidades e 2 setores de ana.modelo.');
    expect(textoCriadoNoAplis(resultado({ copiado: { grupos: 2, funcionalidades: 1, setores: 1 } }))).toContain('2 grupos, 1 funcionalidade e 1 setor');
  });
});

describe('podeRepetirAplis', () => {
  it('só quando o site recusou ou nada saiu', () => {
    for (const status of ['recusado', 'nao_enviado', 'sem_auditoria'] as const) {
      expect(podeRepetirAplis(resultado({ status }))).toBe(true);
    }
  });
  it('resposta incerta ou tentativa anterior: repetir pode duplicar', () => {
    for (const status of ['incerto', 'bloqueado', 'criado'] as const) {
      expect(podeRepetirAplis(resultado({ status }))).toBe(false);
    }
  });
});
