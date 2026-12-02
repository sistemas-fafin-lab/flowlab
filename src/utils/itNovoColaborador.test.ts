import { describe, expect, it } from 'vitest';
import {
  NOVO_COLABORADOR_VAZIO,
  lerNovoColaborador,
  montarDescricaoNovoColaborador,
  montarTituloNovoColaborador,
  validarNovoColaborador,
  type NovoColaboradorForm,
} from './itNovoColaborador';

const preenchido: NovoColaboradorForm = {
  nomeCompleto: '  Fulano da Silva ',
  cpf: '529.982.247-25',
  emailContato: 'fulano@gmail.com',
  setor: 'FATURAMENTO',
  setorOutro: '',
  cargo: 'Assistente de faturamento',
  modeloAplis: ' Maria Souza ',
  ressalvasAplis: '',
  caixaEmailPropria: false,
};

describe('validarNovoColaborador', () => {
  it('aceita um formulário completo e válido', () => {
    expect(validarNovoColaborador(preenchido)).toEqual({});
  });

  it('exige todos os campos de texto, menos as ressalvas do apLIS', () => {
    const erros = validarNovoColaborador(NOVO_COLABORADOR_VAZIO);
    expect(Object.keys(erros).sort()).toEqual(
      ['cargo', 'cpf', 'emailContato', 'modeloAplis', 'nomeCompleto', 'setor'].sort(),
    );
  });

  it('exige o colaborador de quem copiar as permissões, mas não as ressalvas', () => {
    expect(validarNovoColaborador({ ...preenchido, modeloAplis: '   ' }).modeloAplis).toBeDefined();
    expect(validarNovoColaborador({ ...preenchido, ressalvasAplis: '' })).toEqual({});
  });

  it('recusa CPF com dígito verificador errado', () => {
    expect(validarNovoColaborador({ ...preenchido, cpf: '529.982.247-26' }).cpf).toBeDefined();
  });

  it('recusa e-mail sem formato válido', () => {
    expect(validarNovoColaborador({ ...preenchido, emailContato: 'fulano@' }).emailContato).toBeDefined();
  });

  it('exige o nome do setor quando escolhido "Outro"', () => {
    expect(validarNovoColaborador({ ...preenchido, setor: 'OUTRO', setorOutro: ' ' }).setorOutro).toBeDefined();
    expect(validarNovoColaborador({ ...preenchido, setor: 'OUTRO', setorOutro: 'Logística' })).toEqual({});
  });
});

describe('montarTituloNovoColaborador', () => {
  it('usa o nome completo sem espaços nas pontas', () => {
    expect(montarTituloNovoColaborador(preenchido)).toBe('Novo colaborador — Fulano da Silva');
  });
});

describe('montarDescricaoNovoColaborador', () => {
  it('monta o texto padronizado com CPF mascarado e o rótulo do setor', () => {
    expect(montarDescricaoNovoColaborador({ ...preenchido, cpf: '52998224725' })).toBe(
      [
        '**Novo colaborador**',
        'Nome completo: Fulano da Silva',
        'CPF: 529.982.247-25',
        'E-mail de contato: fulano@gmail.com',
        'Setor: Faturamento',
        'Cargo/função: Assistente de faturamento',
        'Caixa de e-mail própria: Não (alias do setor)',
        '',
        'Acesso no apLIS:',
        'Copiar as permissões de: Maria Souza',
        'Ressalvas: Nenhuma',
      ].join('\n'),
    );
  });

  it('leva as ressalvas ao texto quando informadas', () => {
    const texto = montarDescricaoNovoColaborador({
      ...preenchido,
      ressalvasAplis: ' Não dar liberar laudo; dar também Faturamento ',
    });
    expect(texto).toContain('Copiar as permissões de: Maria Souza\n');
    expect(texto).toContain('Ressalvas: Não dar liberar laudo; dar também Faturamento');
    expect(texto).not.toContain('Ressalvas: Nenhuma');
  });

  it('usa o setor digitado quando "Outro" e indica caixa própria', () => {
    const texto = montarDescricaoNovoColaborador({
      ...preenchido,
      setor: 'OUTRO',
      setorOutro: ' Logística ',
      caixaEmailPropria: true,
    });
    expect(texto).toContain('Setor: Logística\n');
    expect(texto).toContain('Caixa de e-mail própria: Sim\n');
  });
});

describe('lerNovoColaborador', () => {
  it('lê de volta o que a descrição montada guarda, sem o CPF', () => {
    const lido = lerNovoColaborador(montarDescricaoNovoColaborador(preenchido));
    expect(lido).toEqual({
      nomeCompleto: 'Fulano da Silva',
      emailContato: 'fulano@gmail.com',
      setor: 'Faturamento',
      cargo: 'Assistente de faturamento',
    });
    expect(JSON.stringify(lido)).not.toContain('529');
  });

  it('descrição vazia ou de outro formato devolve campos em branco', () => {
    const vazio = { nomeCompleto: '', emailContato: '', setor: '', cargo: '' };
    expect(lerNovoColaborador(null)).toEqual(vazio);
    expect(lerNovoColaborador('Minha impressora não funciona')).toEqual(vazio);
  });
});
