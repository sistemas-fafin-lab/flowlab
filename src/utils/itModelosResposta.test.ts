import { describe, expect, it } from 'vitest';
import { montarDescricaoNovoColaborador, NOVO_COLABORADOR_VAZIO } from './itNovoColaborador';
import {
  CAMPOS_AUTOMATICOS,
  MODELO_NOME_MAX,
  MODELO_TEXTO_MAX,
  camposAutomaticos,
  extrairCampos,
  juntarNoTexto,
  mensagemErroModelos,
  modelosDoChamado,
  preencher,
  rotuloDoCampo,
  validarModelo,
  type ModeloResposta,
} from './itModelosResposta';

describe('extrairCampos', () => {
  it('lista cada campo uma vez, na ordem em que aparece', () => {
    expect(extrairCampos('{{login}} e {{setor}}, de novo {{login}} e {{email_setor}}')).toEqual([
      'login',
      'setor',
      'email_setor',
    ]);
  });

  it('aceita espaços dentro das chaves e ignora maiúsculas', () => {
    expect(extrairCampos('{{ Login }} / {{LOGIN}} / {{  setor}}')).toEqual(['login', 'setor']);
  });

  it('não confunde chaves que não são campo', () => {
    expect(extrairCampos('{} {{}} {{ com espaço }} {{1abc}} {simples}')).toEqual([]);
  });

  it('texto sem campo devolve lista vazia', () => {
    expect(extrairCampos('Chamado resolvido.')).toEqual([]);
  });
});

describe('preencher', () => {
  it('troca todas as ocorrências do campo', () => {
    expect(preencher('{{login}}@lab.com.br ({{login}})', { login: 'ana.souza' })).toBe('ana.souza@lab.com.br (ana.souza)');
  });

  it('tira os espaços das pontas do valor e ignora maiúsculas no nome do campo', () => {
    expect(preencher('{{Login}}', { login: '  ana  ' })).toBe('ana');
  });

  it('campo sem valor, ou em branco, fica como está para a prévia mostrar o que falta', () => {
    expect(preencher('{{a}} {{b}} {{c}}', { a: 'x', b: '   ' })).toBe('x {{b}} {{c}}');
  });

  it('o que sobra sem valor é o que a tela cobra: extrairCampos do texto final', () => {
    const final = preencher('{{a}} {{b}} {{c}}', { a: 'x' });
    expect(extrairCampos(final)).toEqual(['b', 'c']);
    expect(extrairCampos(preencher('{{a}}', { a: 'x' }))).toEqual([]);
  });

  it('valor com símbolos de substituição entra como texto', () => {
    expect(preencher('senha: {{senha}}', { senha: "$& $1 $$" })).toBe('senha: $& $1 $$');
  });
});

describe('rotuloDoCampo', () => {
  it('rotula o campo para a caixa de texto', () => {
    expect(rotuloDoCampo('email_pessoal')).toBe('Email pessoal');
    expect(rotuloDoCampo('login')).toBe('Login');
  });
});

describe('camposAutomaticos', () => {
  const colaborador = montarDescricaoNovoColaborador({
    ...NOVO_COLABORADOR_VAZIO,
    nomeCompleto: 'Beatriz Almeida Souza',
    cpf: '52998224725',
    emailContato: 'beatriz.souza@exemplo.com',
    setor: 'BIOLOGIA_MOLECULAR',
    cargo: 'Biomédico',
    modeloAplis: 'Maria Souza',
  });

  it('chamado de novo colaborador preenche nome, setor e cargo; login e e-mail pessoal ficam em branco', () => {
    expect(
      camposAutomaticos({ codigo: 'IT-120', request_type: 'novo_colaborador', description: colaborador, requester_name: 'Rita' }),
    ).toEqual({
      codigo: 'IT-120',
      solicitante: 'Rita',
      nome: 'Beatriz Almeida Souza',
      primeiro_nome: 'Beatriz',
      setor: 'Biologia Molecular',
      cargo: 'Biomédico',
    });
  });

  it('não preenche login nem e-mail pessoal, mesmo com o e-mail no chamado', () => {
    const valores = camposAutomaticos({ codigo: 'IT-120', request_type: 'novo_colaborador', description: colaborador });
    expect(valores).not.toHaveProperty('login');
    expect(valores).not.toHaveProperty('email_pessoal');
    expect(Object.values(valores)).not.toContain('beatriz.souza@exemplo.com');
    expect(CAMPOS_AUTOMATICOS.map((c) => c.campo)).not.toContain('login');
    expect(CAMPOS_AUTOMATICOS.map((c) => c.campo)).not.toContain('email_pessoal');
  });

  it('não deixa o CPF sair do chamado', () => {
    const valores = Object.values(
      camposAutomaticos({ codigo: 'IT-120', request_type: 'novo_colaborador', description: colaborador }),
    );
    expect(valores.some((v) => v.includes('529'))).toBe(false);
  });

  it('outros tipos só têm código e solicitante, mesmo que a descrição se pareça', () => {
    expect(
      camposAutomaticos({ codigo: 'IT-7', request_type: 'suporte', description: colaborador, requester_name: 'Rita' }),
    ).toEqual({ codigo: 'IT-7', solicitante: 'Rita' });
  });

  it('só entra o que tem valor', () => {
    expect(camposAutomaticos({ codigo: 'IT-7', request_type: 'suporte', requester_name: null })).toEqual({ codigo: 'IT-7' });
  });
});

describe('validarModelo', () => {
  it('aceita nome e texto preenchidos', () => {
    expect(validarModelo({ nome: 'Acessos', texto: 'Olá {{nome}}' })).toEqual({});
  });

  it('exige nome e texto', () => {
    const erros = validarModelo({ nome: '  ', texto: ' ' });
    expect(erros.nome).toBeDefined();
    expect(erros.texto).toBeDefined();
  });

  it('recusa nome e texto acima do limite', () => {
    expect(validarModelo({ nome: 'a'.repeat(MODELO_NOME_MAX + 1), texto: 'x' }).nome).toBeDefined();
    expect(validarModelo({ nome: 'x', texto: 'a'.repeat(MODELO_TEXTO_MAX + 1) }).texto).toBeDefined();
    expect(validarModelo({ nome: 'a'.repeat(MODELO_NOME_MAX), texto: 'a'.repeat(MODELO_TEXTO_MAX) })).toEqual({});
  });
});

describe('modelosDoChamado', () => {
  const m = (nome: string, tipo: ModeloResposta['tipo_chamado']): ModeloResposta => ({ id: nome, nome, texto: 't', tipo_chamado: tipo });
  const todos = [m('Zeta', null), m('Beta', 'suporte'), m('Alfa', null), m('Acessos', 'novo_colaborador')];

  it('mostra os do tipo do chamado e os de qualquer chamado, os do tipo primeiro', () => {
    expect(modelosDoChamado(todos, 'novo_colaborador').map((x) => x.nome)).toEqual(['Acessos', 'Alfa', 'Zeta']);
  });

  it('esconde os de outro tipo', () => {
    expect(modelosDoChamado(todos, 'desenvolvimento').map((x) => x.nome)).toEqual(['Alfa', 'Zeta']);
  });

  it('não mexe na lista original', () => {
    const antes = todos.map((x) => x.nome);
    modelosDoChamado(todos, 'suporte');
    expect(todos.map((x) => x.nome)).toEqual(antes);
  });
});

describe('juntarNoTexto', () => {
  it('campo vazio recebe o texto do modelo', () => {
    expect(juntarNoTexto('', 'modelo')).toBe('modelo');
    expect(juntarNoTexto('  \n ', 'modelo')).toBe('modelo');
  });

  it('campo com texto recebe o modelo depois, após uma linha em branco', () => {
    expect(juntarNoTexto('Oi!  ', 'modelo')).toBe('Oi!\n\nmodelo');
  });
});

describe('mensagemErroModelos', () => {
  it('tabela inexistente aponta a migration, ao carregar ou ao salvar', () => {
    for (const codigo of ['PGRST205', '42P01']) {
      expect(mensagemErroModelos(codigo, 'carregar')).toContain('migration');
      expect(mensagemErroModelos(codigo, 'salvar')).toContain('migration');
    }
  });

  it('recusa do RLS fala de permissão', () => {
    expect(mensagemErroModelos('42501', 'salvar')).toContain('Gerenciar TI');
  });

  it('nome repetido só vale ao salvar', () => {
    expect(mensagemErroModelos('23505', 'salvar')).toBe('Já existe um modelo com esse nome.');
    expect(mensagemErroModelos('23505', 'excluir')).toBe('Não foi possível excluir o modelo.');
  });

  it('erro desconhecido ou sem código dá a mensagem geral da ação', () => {
    expect(mensagemErroModelos(undefined, 'carregar')).toBe('Não foi possível carregar os modelos de resposta.');
    expect(mensagemErroModelos('XX000', 'salvar')).toBe('Não foi possível salvar o modelo.');
    expect(mensagemErroModelos(undefined, 'excluir')).toBe('Não foi possível excluir o modelo.');
  });
});
