import { describe, expect, it } from 'vitest';
import {
  DadosInvalidosAplis,
  HORARIO_LIVRE,
  efetivas,
  exigeAtencao,
  gravaChave,
  lerHorario,
  montarCorpoUsuario,
  resumoModelo,
  salvarUsuarioAplis,
  validarNovoUsuarioAplis,
  type ModeloAplis,
} from './usuario.js';
import { ErroAplisSite, type SessaoAplisSite } from './sessao.js';

const CPF_VALIDO = '529.982.247-25';

const modelo = (extra: Partial<ModeloAplis> = {}): ModeloAplis => ({
  id: 7,
  login: 'ana.modelo',
  nome: 'Ana Modelo',
  inativo: false,
  assina: false,
  libera: false,
  unidade: 2,
  grupos: [{ id: 3, nome: 'Recepção' }],
  funcionalidades: [{ id: 10, chave: 'paciente' }, { id: 11, chave: 'paciente_I' }],
  chavesGrupos: [{ id: 11, chave: 'paciente_I' }, { id: 12, chave: 'requisicao' }],
  setores: [{ id: 5, nome: 'Coleta' }],
  laboratorios: [1, 2],
  horario: HORARIO_LIVRE,
  ...extra,
});

const novo = validarNovoUsuarioAplis({ login: 'Maria.Silva', nome: 'Maria  da Silva', email: 'maria@lab.com', cpf: CPF_VALIDO, senha: 'senha-boa-1' });

describe('validarNovoUsuarioAplis', () => {
  it('normaliza login, nome e CPF', () => {
    expect(novo).toEqual({ login: 'maria.silva', nome: 'Maria da Silva', email: 'maria@lab.com', cpf: '52998224725', senha: 'senha-boa-1' });
  });

  it('junta TODOS os problemas de uma vez', () => {
    try {
      validarNovoUsuarioAplis({ login: 'M', nome: 'a', email: 'x', cpf: '123', senha: 'curta' });
      throw new Error('devia recusar');
    } catch (e) {
      expect(e).toBeInstanceOf(DadosInvalidosAplis);
      expect((e as DadosInvalidosAplis).problemas).toHaveLength(5);
    }
  });

  it('CPF em branco é aceito (o site não exige)', () => {
    expect(validarNovoUsuarioAplis({ login: 'joao.s', nome: 'João Souza', email: 'j@x.com', cpf: '', senha: '12345678' }).cpf).toBe('');
  });
});

describe('montarCorpoUsuario', () => {
  it('segue a ordem do HAR e copia só o do modelo', () => {
    const corpo = montarCorpoUsuario(novo, modelo());
    const chaves = corpo.map(([k]) => k);
    expect(chaves.slice(0, 9)).toEqual(['IdUsuario', 'LoginUsuario', 'NomUsuario', 'Iniciais', 'DesUsuario', 'EMail', 'AlterarSenha', 'Inativo', 'Senha']);
    expect(chaves.slice(-3)).toEqual(['DtaCertificadoValidade', 'OAuth2', 'DePara']);
    const m = new Map(corpo);
    expect(m.get('IdUsuario')).toBe('0');
    expect(m.get('LoginUsuario')).toBe('maria.silva');
    expect(m.get('CPF')).toBe(CPF_VALIDO);
    expect(m.get('IdUnidade')).toBe('2');
    expect(m.get('Funcionalidades')).toBe('10,11'); // só as diretas: as dos grupos vêm pelo Grupos
    expect(m.get('Grupos')).toBe('3');
    expect(m.get('Laboratorios')).toBe('1,2');
    expect(m.get('Setores')).toBe('5');
    expect(m.get('Horario[6][Saida]')).toBe('23:59');
    expect(corpo.filter(([k]) => k.startsWith('Horario['))).toHaveLength(21);
  });

  it('marcadores pessoais ficam desligados mesmo se o modelo assina e libera', () => {
    const m = new Map(montarCorpoUsuario(novo, modelo({ assina: true, libera: true })));
    expect(m.get('Assina')).toBe('0');
    expect(m.get('Libera')).toBe('0');
    expect(m.get('Certificado')).toBe('0');
    expect(m.get('CRM')).toBe('');
    expect(m.get('AlterarSenha')).toBe('1');
  });

  it('unidade nula vai em branco', () => {
    expect(new Map(montarCorpoUsuario(novo, modelo({ unidade: null }))).get('IdUnidade')).toBe('');
  });

  it('modelo sem grupo nem funcionalidade é recusado', () => {
    expect(() => montarCorpoUsuario(novo, modelo({ grupos: [], funcionalidades: [] }))).toThrow(DadosInvalidosAplis);
  });

  it('horário fora do padrão NÃO vira acesso livre', () => {
    expect(() => montarCorpoUsuario(novo, modelo({ horario: null }))).toThrow(/fora do padrão/);
  });
});

describe('lerHorario', () => {
  it('vazio = horário livre', () => {
    expect(lerHorario('')).toEqual(HORARIO_LIVRE);
    expect(lerHorario(null)).toEqual(HORARIO_LIVRE);
  });
  it('sete dias no padrão são lidos', () => {
    const texto = [1, 2, 3, 4, 5, 6, 7].map((d) => `${d}^08:00^18:00`).join('|');
    expect(lerHorario(texto)?.[0]).toEqual(['1', '08:00', '18:00']);
  });
  it('preenchido fora do padrão é null (não se adivinha)', () => {
    expect(lerHorario('1^8:00^18:00')).toBeNull();
    expect(lerHorario('lixo')).toBeNull();
  });
});

describe('resumoModelo', () => {
  it('soma as diretas e as dos grupos sem contar duas vezes', () => {
    const m = modelo();
    expect(efetivas(m).size).toBe(3); // 10, 11 e 12
    const r = resumoModelo(m);
    expect(r.qtdFuncionalidades).toBe(3);
    expect(r.qtdDiretas).toBe(2);
    expect(r.horarioRestrito).toBe(false);
  });

  it('lista as chaves de atenção e os marcadores que não são herdados', () => {
    const r = resumoModelo(modelo({ libera: true, funcionalidades: [{ id: 20, chave: 'laudo_libera' }, { id: 21, chave: 'cad_usuario' }], chavesGrupos: [] }));
    expect(r.chavesAtencao).toEqual(['cad_usuario', 'laudo_libera']);
    expect(r.qtdAtencao).toBe(2);
    expect(r.naoHerda).toEqual(['libera laudos']);
  });

  it('horário restrito aparece no resumo', () => {
    const horario = lerHorario([1, 2, 3, 4, 5, 6, 7].map((d) => `${d}^08:00^18:00`).join('|'));
    expect(resumoModelo(modelo({ horario })).horarioRestrito).toBe(true);
  });
});

describe('chaves de atenção', () => {
  it('sufixos que gravam', () => {
    for (const k of ['x_I', 'x_A', 'x_E', 'x_C', 'x_D', 'x_In', 'x_Ina', 'x_DA', 'x_EX', 'x_EDT', 'x_R']) expect(gravaChave(k)).toBe(true);
    expect(gravaChave('paciente')).toBe(false);
  });
  it('pedaços que dão poder além de gravar, sem diferença de maiúscula', () => {
    expect(exigeAtencao('Laudo_LIBERA')).toBe(true);
    expect(exigeAtencao('cad_param')).toBe(true);
    expect(exigeAtencao('relatorio_senha')).toBe(true);
    expect(exigeAtencao('paciente')).toBe(false);
  });
});

describe('salvarUsuarioAplis', () => {
  // `corpoResposta` como objeto vira JSON; como string é devolvido cru (para simular HTML ou lixo).
  const sessaoQueResponde = (corpoResposta: unknown, chamadas: unknown[] = [], status = 200) =>
    ({
      post: async (caminho: string, funcao: string, form: unknown) => {
        chamadas.push([caminho, funcao, form]);
        return {
          status,
          headers: { get: () => 'text/html' },
          text: async () => (typeof corpoResposta === 'string' ? corpoResposta : JSON.stringify(corpoResposta)),
        };
      },
    }) as unknown as SessaoAplisSite;

  it('chama usuario-ajax.php?f=salvar uma vez e devolve id e mensagem sem HTML', async () => {
    const chamadas: unknown[] = [];
    const corpo = montarCorpoUsuario(novo, modelo());
    const r = await salvarUsuarioAplis(sessaoQueResponde({ sucesso: true, idUsuario: '123', msg: '<b>ok</b>' }, chamadas), corpo);
    expect(chamadas).toEqual([['/areas/cadastro/usuario-ajax.php', 'salvar', corpo]]);
    expect(r).toEqual({ sucesso: true, msg: 'ok', idUsuario: 123 });
  });

  it('recusa do site não é erro: sucesso=false com a mensagem', async () => {
    const r = await salvarUsuarioAplis(sessaoQueResponde({ sucesso: false, msg: 'Login já existe' }), []);
    expect(r).toEqual({ sucesso: false, msg: 'Login já existe', idUsuario: null });
  });

  it('resposta sem `sucesso` = o site mudou', async () => {
    await expect(salvarUsuarioAplis(sessaoQueResponde({ erro: 1 }), [])).rejects.toBeInstanceOf(ErroAplisSite);
    await expect(salvarUsuarioAplis(sessaoQueResponde(null), [])).rejects.toBeInstanceOf(ErroAplisSite);
  });

  it('resposta que não é JSON (HTML): o erro diz o HTTP e o tamanho, sem copiar o corpo', async () => {
    const html = '<html><body>Acesso negado para fulano.silva</body></html>';
    const erro = await salvarUsuarioAplis(sessaoQueResponde(html, [], 200), []).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroAplisSite);
    expect(erro.message).toContain('HTTP 200');
    expect(erro.message).toContain(`${html.length} caracteres`);
    expect(erro.message).not.toContain('fulano.silva');
  });

  it('JSON com BOM e espaços em volta é aceito', async () => {
    const bom = String.fromCharCode(0xfeff);
    const r = await salvarUsuarioAplis(sessaoQueResponde(`${bom}  {"sucesso": true, "idUsuario": 9}\n`), []);
    expect(r).toMatchObject({ sucesso: true, idUsuario: 9 });
  });
});
