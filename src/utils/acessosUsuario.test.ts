import { describe, expect, it } from 'vitest';
import {
  chaveConsulta,
  estadoAplis,
  estadoFlow,
  estadoLabpoints,
  nadaFoiCriado,
  semAvisosPendentes,
  textoMotivos,
  textoUsuarioAplis,
  type ConsultaAplis,
  type ConsultaFlow,
  type ConsultaLabpoints,
  type UsuarioAplisAchado,
} from './acessosUsuario';

const achado = (extra: Partial<UsuarioAplisAchado> = {}): UsuarioAplisAchado => ({
  login: 'maria.silva',
  nome: 'Maria da Silva',
  inativo: false,
  por: ['cpf'],
  forte: true,
  ...extra,
});
const aplis = (encontrados: UsuarioAplisAchado[], extra: Partial<ConsultaAplis> = {}): ConsultaAplis => ({ status: 'ok', encontrados, ...extra });

describe('textos', () => {
  it('motivos em português corrido', () => {
    expect(textoMotivos(['cpf'])).toBe('mesmo CPF');
    expect(textoMotivos(['cpf', 'email'])).toBe('mesmo CPF e mesmo e-mail');
    expect(textoMotivos(['login', 'cpf', 'nome'])).toBe('mesmo login, mesmo CPF e mesmo nome');
  });

  it('usuário do apLIS com nome, situação e motivo', () => {
    expect(textoUsuarioAplis(achado())).toBe('maria.silva (Maria da Silva): mesmo CPF');
    expect(textoUsuarioAplis(achado({ inativo: true, por: ['nome'], forte: false }))).toBe('maria.silva (Maria da Silva, inativo): mesmo nome');
    expect(textoUsuarioAplis(achado({ nome: '' }))).toBe('maria.silva: mesmo CPF');
  });
});

describe('estados sem consulta', () => {
  it('sem e-mail válido (idle): sem selo, em todos', () => {
    expect(estadoFlow(null, 'idle')).toBeNull();
    expect(estadoAplis(null, 'idle')).toBeNull();
    expect(estadoLabpoints(null, 'idle')).toBeNull();
  });

  it('carregando: "Conferindo…", sem travar', () => {
    for (const e of [estadoFlow(null, 'carregando'), estadoAplis(null, 'carregando'), estadoLabpoints(null, 'carregando')]) {
      expect(e).toMatchObject({ tom: 'consultando', bloqueado: false });
    }
  });

  it('a consulta inteira falhou: "Não conferido", sem travar (o servidor confere de novo)', () => {
    for (const e of [estadoFlow(null, 'erro'), estadoAplis(null, 'erro'), estadoLabpoints(null, 'erro')]) {
      expect(e).toMatchObject({ tom: 'incerto', selo: 'Não conferido', bloqueado: false });
      expect(e?.detalhe).toMatch(/servidor confere de novo/);
    }
  });
});

describe('estadoFlow', () => {
  const ok = (extra: Partial<ConsultaFlow>): ConsultaFlow => ({ status: 'ok', existe: false, ...extra });

  it('não existe: livre', () => {
    expect(estadoFlow(ok({}), 'ok')).toEqual({ tom: 'livre', selo: 'Não existe', bloqueado: false });
  });

  it('existe: trava o "criar no Flow" e mostra quem é', () => {
    const e = estadoFlow(ok({ existe: true, conta: { nome: 'Maria da Silva', email: 'maria@lab.com', desativada: false, removida: false } }), 'ok');
    expect(e).toMatchObject({ tom: 'existe', selo: 'Já existe', bloqueado: true });
    expect(e?.detalhe).toContain('Maria da Silva (maria@lab.com)');
    expect(e?.detalhe).toMatch(/CPF informado precisa ser o dela/);
  });

  it('desativada e removida aparecem', () => {
    const base = { nome: 'Maria', email: 'm@lab.com' };
    expect(estadoFlow(ok({ existe: true, conta: { ...base, desativada: true, removida: false } }), 'ok')?.detalhe).toMatch(/desativada/);
    expect(estadoFlow(ok({ existe: true, conta: { ...base, desativada: false, removida: true } }), 'ok')).toMatchObject({ selo: 'Conta removida', bloqueado: true });
  });

  it('conflito de CPF e e-mail: mostra o conflito', () => {
    const e = estadoFlow(ok({ existe: true, conflito: 'O CPF informado é de Fulano.' }), 'ok');
    expect(e).toMatchObject({ bloqueado: true, detalhe: 'O CPF informado é de Fulano.' });
  });

  it('Flow que não respondeu: não conferido', () => {
    expect(estadoFlow(ok({ status: 'erro' }), 'ok')).toMatchObject({ selo: 'Não conferido', bloqueado: false });
  });
});

describe('estadoAplis', () => {
  it('nada encontrado: livre, lembrando o atraso do backup', () => {
    const e = estadoAplis(aplis([]), 'ok');
    expect(e).toMatchObject({ tom: 'livre', bloqueado: false });
    expect(e?.detalhe).toMatch(/1 dia de atraso/);
  });

  it('achado FORTE (mesmo login ou CPF de ativo): trava e lista', () => {
    const e = estadoAplis(aplis([achado(), achado({ login: 'm.silva', por: ['login'] })]), 'ok');
    expect(e).toMatchObject({ tom: 'existe', selo: 'Já existe', bloqueado: true });
    expect(e?.detalhe).toContain('maria.silva (Maria da Silva): mesmo CPF');
    expect(e?.detalhe).toContain('m.silva (Maria da Silva): mesmo login');
  });

  it('só indício (e-mail, nome, CPF de inativo): avisa mas NÃO trava', () => {
    const e = estadoAplis(aplis([achado({ forte: false, por: ['email'], login: 'recepcao', nome: 'Recepção' })]), 'ok');
    expect(e).toMatchObject({ tom: 'aviso', selo: 'Possível duplicado', bloqueado: false });
    expect(e?.detalhe).toContain('recepcao');
  });

  it('forte e fraco juntos: trava, e só os fortes aparecem no texto', () => {
    const e = estadoAplis(aplis([achado(), achado({ login: 'outra', forte: false, por: ['nome'] })]), 'ok');
    expect(e?.bloqueado).toBe(true);
    expect(e?.detalhe).not.toContain('outra');
  });

  it('banco do apLIS fora: não conferido, com a mensagem, sem travar', () => {
    const e = estadoAplis(aplis([], { status: 'indisponivel', mensagem: 'Banco fora' }), 'ok');
    expect(e).toMatchObject({ selo: 'Não conferido', bloqueado: false, detalhe: 'Banco fora' });
  });
});

describe('estadoLabpoints', () => {
  const lp = (extra: Partial<ConsultaLabpoints>): ConsultaLabpoints => ({ status: 'ok', existe: false, ...extra });

  it('não existe: livre', () => {
    expect(estadoLabpoints(lp({}), 'ok')).toEqual({ tom: 'livre', selo: 'Não existe', bloqueado: false });
  });

  it('existe: trava e diz que nada será alterado', () => {
    const e = estadoLabpoints(lp({ existe: true, setor: 'ti' }), 'ok');
    expect(e).toMatchObject({ tom: 'existe', selo: 'Já existe', bloqueado: true });
    expect(e?.detalhe).toMatch(/setor ti/);
    expect(e?.detalhe).toMatch(/Nada será alterado/);
    expect(estadoLabpoints(lp({ existe: true }), 'ok')?.detalhe).not.toMatch(/setor/);
  });

  it('não configurado: trava (não há como criar lá neste ambiente)', () => {
    expect(estadoLabpoints(lp({ status: 'nao_configurado' }), 'ok')).toMatchObject({ selo: 'Não configurado', bloqueado: true });
  });

  it('indisponível: não conferido, sem travar', () => {
    expect(estadoLabpoints(lp({ status: 'indisponivel', mensagem: 'fora' }), 'ok')).toMatchObject({ selo: 'Não conferido', bloqueado: false, detalhe: 'fora' });
  });
});

describe('chaveConsulta', () => {
  it('ignora maiúsculas, espaços e máscara do CPF: uma consulta só vale para o e-mail e CPF que a geraram', () => {
    expect(chaveConsulta(' Maria@Lab.com ', '529.982.247-25')).toBe(chaveConsulta('maria@lab.com', '52998224725'));
    expect(chaveConsulta('maria@lab.com', '')).not.toBe(chaveConsulta('outra@lab.com', ''));
  });
});

describe('semAvisosPendentes', () => {
  it('tira só os avisos que começam com algum dos prefixos', () => {
    const avisos = ['A conta do LabPoints não foi criada: x', 'E-mail de boas-vindas não enviado: y', 'A conta do Flow foi criada, mas a do LabPoints não: z'];
    expect(semAvisosPendentes(avisos, ['A conta do LabPoints não foi criada', 'A conta do Flow foi criada, mas a do LabPoints não'])).toEqual([
      'E-mail de boas-vindas não enviado: y',
    ]);
  });
});

describe('nadaFoiCriado', () => {
  it('sem conta no Flow e sem nenhum acesso criado: nada foi criado (fechar não pode virar aviso de sucesso)', () => {
    expect(nadaFoiCriado({ semFlow: true, extras: [] })).toBe(true);
  });

  it('sem conta no Flow, mas com um acesso que deu certo: algo foi criado', () => {
    expect(nadaFoiCriado({ semFlow: true, extras: ['A conta do LabPoints foi criada.'] })).toBe(false);
  });

  it('com a conta do Flow criada: sempre algo foi criado, mesmo sem extras', () => {
    expect(nadaFoiCriado({ semFlow: false, extras: [] })).toBe(false);
    expect(nadaFoiCriado({ extras: [] })).toBe(false);
  });
});
