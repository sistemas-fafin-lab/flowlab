import { describe, expect, it } from 'vitest';
import { fmtNasc, fmtTelefone, maskTelefone, nascimentoValido, soDigitos, telefoneValido } from './paciente';

describe('telefoneValido', () => {
  it('aceita fixo (10 dígitos) e celular (11), com ou sem máscara', () => {
    expect(telefoneValido('(11) 3333-4444')).toBe(true);
    expect(telefoneValido('11987654321')).toBe(true);
  });

  it('tolera o DDI +55', () => {
    expect(telefoneValido('+55 (11) 98765-4321')).toBe(true);
    expect(telefoneValido('551133334444')).toBe(true);
  });

  it('recusa número sem DDD ou incompleto', () => {
    expect(telefoneValido('98765-4321')).toBe(false);
    expect(telefoneValido('')).toBe(false);
  });
});

describe('nascimentoValido', () => {
  const hoje = new Date(2026, 11, 16, 15, 30); // 16/12/2026, à tarde

  it('aceita uma data real no passado', () => {
    expect(nascimentoValido('1985-07-20', hoje)).toBe(true);
  });

  it('aceita quem nasceu hoje, mesmo com o relógio à tarde', () => {
    expect(nascimentoValido('2026-12-16', hoje)).toBe(true);
  });

  it('recusa data futura', () => {
    expect(nascimentoValido('2026-12-17', hoje)).toBe(false);
  });

  it('recusa data inexistente', () => {
    expect(nascimentoValido('2023-02-29', hoje)).toBe(false);
    expect(nascimentoValido('1990-13-01', hoje)).toBe(false);
  });

  it('recusa antes de 1900 e formato que não seja AAAA-MM-DD', () => {
    expect(nascimentoValido('1899-12-31', hoje)).toBe(false);
    expect(nascimentoValido('20/07/1985', hoje)).toBe(false);
    expect(nascimentoValido('', hoje)).toBe(false);
  });
});

describe('soDigitos', () => {
  it('tira máscara e espaços', () => {
    expect(soDigitos('529.982.247-25')).toBe('52998224725');
    expect(soDigitos(' (11) 9 8765-4321 ')).toBe('11987654321');
  });
});

describe('maskTelefone', () => {
  it('mascara conforme o operador digita', () => {
    expect(maskTelefone('')).toBe('');
    expect(maskTelefone('1')).toBe('(1');
    expect(maskTelefone('1198')).toBe('(11) 98');
    expect(maskTelefone('1133334444')).toBe('(11) 3333-4444');
    expect(maskTelefone('11987654321')).toBe('(11) 98765-4321');
  });

  it('corta o que passar de 11 dígitos', () => {
    expect(maskTelefone('119876543219')).toBe('(11) 98765-4321');
  });
});

describe('fmtTelefone', () => {
  it('mostra celular com o nove separado e fixo sem ele', () => {
    expect(fmtTelefone('11987654321')).toBe('(11) 9 8765-4321');
    expect(fmtTelefone('1133334444')).toBe('(11) 3333-4444');
  });

  it('tira o DDI +55', () => {
    expect(fmtTelefone('+55 11 98765-4321')).toBe('(11) 9 8765-4321');
  });

  it('devolve como veio o que não reconhece', () => {
    expect(fmtTelefone('ramal 12')).toBe('ramal 12');
  });
});

describe('fmtNasc', () => {
  it('mostra AAAA-MM-DD como dd/mm/aaaa, sem recuar um dia por fuso', () => {
    expect(fmtNasc('1985-07-01')).toBe('01/07/1985');
  });

  it('devolve como veio o que não for data', () => {
    expect(fmtNasc('sem data')).toBe('sem data');
  });
});
