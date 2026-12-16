import { describe, expect, it } from 'vitest';
import { cpfDaEdicao, validateCPF } from './cpf';

describe('cpfDaEdicao', () => {
  it('grava o CPF digitado com máscara, só com os dígitos', () => {
    expect(cpfDaEdicao('529.982.247-25', null)).toEqual({ cpf: '52998224725', mudou: true });
  });

  it('mesmo CPF de antes não é mudança', () => {
    expect(cpfDaEdicao('529.982.247-25', '52998224725')).toEqual({ cpf: '52998224725', mudou: false });
  });

  it('troca de um CPF por outro é mudança', () => {
    expect(cpfDaEdicao('111.444.777-35', '52998224725')).toEqual({ cpf: '11144477735', mudou: true });
  });

  it('campo vazio em quem não tem CPF não muda nada', () => {
    expect(cpfDaEdicao('  ', null)).toEqual({ cpf: null, mudou: false });
  });

  it('não deixa apagar um CPF já cadastrado', () => {
    expect(cpfDaEdicao('', '52998224725')).toEqual({ erro: 'O CPF não pode ficar em branco depois de cadastrado.' });
  });

  it('recusa CPF com dígito verificador errado', () => {
    expect(cpfDaEdicao('529.982.247-24', null)).toEqual({ erro: 'CPF inválido.' });
  });

  // Contas de setor nasceram com CPF sequencial (00000000001…): não passa no dígito verificador,
  // mas deixá-lo como está não pode impedir de salvar o resto da edição.
  it('CPF placeholder que não foi tocado não barra o salvamento', () => {
    expect(cpfDaEdicao('000.000.000-01', '00000000001')).toEqual({ cpf: '00000000001', mudou: false });
  });

  it('trocar o placeholder por um CPF inválido continua recusado', () => {
    expect(cpfDaEdicao('529.982.247-24', '00000000001')).toEqual({ erro: 'CPF inválido.' });
  });

  it('trocar o placeholder por um CPF válido é mudança', () => {
    expect(cpfDaEdicao('529.982.247-25', '00000000001')).toEqual({ cpf: '52998224725', mudou: true });
  });
});

describe('validateCPF', () => {
  it('aceita CPF válido, com ou sem máscara', () => {
    expect(validateCPF('529.982.247-25')).toBe(true);
    expect(validateCPF('11144477735')).toBe(true);
  });

  it('recusa dígito verificador errado e tamanho errado', () => {
    expect(validateCPF('529.982.247-24')).toBe(false);
    expect(validateCPF('5299822472')).toBe(false);
  });

  it('recusa sequências repetidas, mesmo passando na conta dos dígitos', () => {
    for (const d of '0123456789') expect(validateCPF(d.repeat(11))).toBe(false);
    expect(validateCPF('111.111.111-11')).toBe(false);
  });
});
