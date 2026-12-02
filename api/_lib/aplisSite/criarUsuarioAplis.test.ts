import { describe, expect, it, vi } from 'vitest';
import {
  executarAplis,
  prepararAplis,
  type DependenciasAplis,
  type PedidoAplis,
  type Preparado,
} from './criarUsuarioAplis.js';
import { HORARIO_LIVRE, type ModeloAplis } from './usuario.js';
import { ErroAplisSite } from './sessao.js';
import { AuditoriaIndisponivel, TentativaAnterior } from './usuarioAuditoria.js';

const MODELO: ModeloAplis = {
  id: 7,
  login: 'ana.modelo',
  nome: 'Ana Modelo',
  inativo: false,
  assina: false,
  libera: false,
  unidade: 2,
  grupos: [{ id: 3, nome: 'Recepção' }],
  funcionalidades: [{ id: 10, chave: 'paciente' }],
  chavesGrupos: [{ id: 12, chave: 'requisicao' }],
  setores: [{ id: 5, nome: 'Coleta' }],
  laboratorios: [1],
  horario: HORARIO_LIVRE,
};

const PEDIDO: PedidoAplis = {
  login: 'maria.silva',
  modelo: 'ana.modelo',
  senhaInicial: 'senha-boa-1',
  confirmoAtencao: false,
  nome: 'Maria da Silva',
  email: 'maria@lab.com',
  cpf: '52998224725',
};

/** Dependências falsas que registram a ordem do que foi chamado. Cada teste ajusta só o que muda. */
function deps(ajuste: Partial<DependenciasAplis> = {}) {
  const chamadas: string[] = [];
  const d: DependenciasAplis = {
    siteConfigurado: () => true,
    consultarModeloELogin: async () => ({ modelo: MODELO, existe: false }),
    tentativaAnterior: async () => null,
    reservar: async () => {
      chamadas.push('reservar');
      return { id: 41 };
    },
    registrarDesfecho: async (_id, resultado) => {
      chamadas.push(`desfecho:${resultado}`);
    },
    comSessao: async (fn) => fn({} as never),
    salvar: async () => {
      chamadas.push('salvar');
      return { sucesso: true, msg: '', idUsuario: 123 };
    },
    ...ajuste,
  };
  return { d, chamadas };
}

const pronto = (p: Preparado) => {
  if ('problemas' in p) throw new Error(`devia estar pronto: ${p.problemas.join(' ')}`);
  return p;
};

describe('prepararAplis (só lê)', () => {
  it('pedido bom: devolve o resumo e não grava nada', async () => {
    const { d, chamadas } = deps();
    const p = pronto(await prepararAplis(PEDIDO, true, d));
    expect(p.resumo).toMatchObject({ login: 'ana.modelo', qtdFuncionalidades: 2, qtdAtencao: 0 });
    expect(p.novo.login).toBe('maria.silva');
    expect(chamadas).toEqual([]);
  });

  it('entrada ruim: 422 com todos os problemas, sem consultar o banco', async () => {
    const consultar = vi.fn();
    const { d } = deps({ consultarModeloELogin: consultar });
    const p = await prepararAplis({ ...PEDIDO, login: 'M', senhaInicial: 'x', modelo: ' ' }, true, d);
    expect(p).toMatchObject({ status: 422 });
    expect('problemas' in p && p.problemas).toHaveLength(3);
    expect(consultar).not.toHaveBeenCalled();
  });

  it.each([
    ['modelo inexistente', { modelo: null, existe: false }, 422, /não encontrado/],
    ['modelo inativo', { modelo: { ...MODELO, inativo: true }, existe: false }, 422, /inativo/],
    ['login igual ao do modelo', { modelo: { ...MODELO, login: 'Maria.Silva' }, existe: false }, 422, /do modelo/],
    ['login já existe no apLIS', { modelo: MODELO, existe: true }, 409, /já existe/],
    ['modelo sem nada para copiar', { modelo: { ...MODELO, grupos: [], funcionalidades: [] }, existe: false }, 422, /nada|nem funcionalidade/i],
    ['horário do modelo fora do padrão', { modelo: { ...MODELO, horario: null }, existe: false }, 422, /fora do padrão/],
  ])('recusa: %s', async (_nome, lido, status, texto) => {
    const { d } = deps({ consultarModeloELogin: async () => lido as never });
    const p = await prepararAplis(PEDIDO, true, d);
    expect(p).toMatchObject({ status });
    expect('problemas' in p && p.problemas.join(' ')).toMatch(texto);
  });

  it('backup fora do ar ou não configurado: devolve o erro do banco', async () => {
    const { d } = deps({ consultarModeloELogin: async () => ({ erro: { status: 502, mensagem: 'Banco do laboratório não configurado' } }) });
    expect(await prepararAplis(PEDIDO, true, d)).toMatchObject({ status: 502, problemas: ['Banco do laboratório não configurado'] });
  });

  it('para gravar sem credencial do site: 503, antes de ler o banco', async () => {
    const consultar = vi.fn();
    const { d } = deps({ siteConfigurado: () => false, consultarModeloELogin: consultar });
    expect(await prepararAplis(PEDIDO, true, d)).toMatchObject({ status: 503 });
    expect(consultar).not.toHaveBeenCalled();
  });

  it('para gravar, tentativa anterior bloqueia (409); na prévia vira só aviso', async () => {
    const { d } = deps({ tentativaAnterior: async () => 'INCERTO' });
    expect(await prepararAplis(PEDIDO, true, d)).toMatchObject({ status: 409 });
    const previa = pronto(await prepararAplis(PEDIDO, false, d));
    expect(previa.avisos.join(' ')).toMatch(/Já houve uma tentativa/);
  });

  it('para gravar sem poder ler o rastro: 503; na prévia segue', async () => {
    const { d } = deps({
      tentativaAnterior: async () => {
        throw new AuditoriaIndisponivel('caiu');
      },
    });
    expect(await prepararAplis(PEDIDO, true, d)).toMatchObject({ status: 503 });
    expect(pronto(await prepararAplis(PEDIDO, false, d)).avisos).toEqual([]);
  });

  it('modelo com chave de atenção: exige a confirmação ao gravar, não na prévia', async () => {
    const perigoso = { ...MODELO, funcionalidades: [{ id: 10, chave: 'laudo_libera' }] };
    const { d } = deps({ consultarModeloELogin: async () => ({ modelo: perigoso, existe: false }) });
    expect(await prepararAplis(PEDIDO, true, d)).toMatchObject({ status: 422 });
    expect(pronto(await prepararAplis(PEDIDO, false, d)).resumo.chavesAtencao).toEqual(['laudo_libera']);
    pronto(await prepararAplis({ ...PEDIDO, confirmoAtencao: true }, true, d));
  });

  it('modelo que assina ou libera: aviso de que o marcador não é herdado', async () => {
    const { d } = deps({ consultarModeloELogin: async () => ({ modelo: { ...MODELO, assina: true }, existe: false }) });
    expect(pronto(await prepararAplis(PEDIDO, false, d)).avisos.join(' ')).toMatch(/assina laudos/);
  });
});

describe('executarAplis (grava, uma vez)', () => {
  const preparar = async (d: DependenciasAplis) => pronto(await prepararAplis(PEDIDO, true, d));

  it('sucesso: reserva ANTES do site, chama o site uma vez e registra CRIADO', async () => {
    const { d, chamadas } = deps();
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(chamadas).toEqual(['reservar', 'salvar', 'desfecho:CRIADO']);
    expect(r).toMatchObject({
      status: 'criado',
      idUsuario: 123,
      login: 'maria.silva',
      modelo: 'ana.modelo',
      copiado: { grupos: 1, funcionalidades: 2, setores: 1 },
    });
  });

  it('o corpo enviado não é devolvido e a senha não aparece no resultado', async () => {
    const { d } = deps();
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(JSON.stringify(r)).not.toContain('senha-boa-1');
  });

  it('o site recusa: RECUSADO_SITE com a mensagem, e o login fica livre', async () => {
    const { d, chamadas } = deps({ salvar: async () => ({ sucesso: false, msg: 'Login já existe', idUsuario: null }) });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r).toMatchObject({ status: 'recusado', mensagem: 'Login já existe', idUsuario: null });
    expect(chamadas).toContain('desfecho:RECUSADO_SITE');
  });

  it('login no site falha ANTES de enviar: NAO_ENVIADO (libera o login)', async () => {
    const salvar = vi.fn();
    const { d, chamadas } = deps({
      comSessao: async () => {
        throw new ErroAplisSite('Login no apLIS recusado (captcha ativado).');
      },
      salvar,
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r).toMatchObject({ status: 'nao_enviado', mensagem: 'Login no apLIS recusado (captcha ativado).' });
    expect(salvar).not.toHaveBeenCalled();
    expect(chamadas).toEqual(['reservar', 'desfecho:NAO_ENVIADO']);
  });

  it('erro qualquer ao entrar no site vira mensagem genérica, sem vazar detalhe', async () => {
    const { d } = deps({
      comSessao: async () => {
        throw new TypeError('fetch failed: https://interno/segredo');
      },
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.status).toBe('nao_enviado');
    expect(r.mensagem).not.toMatch(/segredo/);
  });

  it('a resposta se perde DEPOIS de enviar: INCERTO, sem repetir a chamada', async () => {
    const salvar = vi.fn(async () => {
      throw new TypeError('terminated');
    });
    const { d, chamadas } = deps({ salvar });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.status).toBe('incerto');
    expect(r.mensagem).toMatch(/Confira no apLIS se o login maria\.silva existe/);
    expect(salvar).toHaveBeenCalledTimes(1);
    expect(chamadas).toEqual(['reservar', 'desfecho:INCERTO']);
  });

  it('INCERTO por erro do site: o motivo (HTTP, formato) vai para a tela e para a auditoria', async () => {
    const desfechos: { resultado: string; mensagem?: string }[] = [];
    const { d } = deps({
      salvar: async () => {
        throw new ErroAplisSite('/areas/cadastro/usuario-ajax.php: sessão recusada pelo apLIS.');
      },
      registrarDesfecho: async (_id, resultado, extras) => {
        desfechos.push({ resultado, mensagem: extras?.mensagem });
      },
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.status).toBe('incerto');
    expect(r.mensagem).toContain('sessão recusada pelo apLIS');
    expect(desfechos).toEqual([{ resultado: 'INCERTO', mensagem: '/areas/cadastro/usuario-ajax.php: sessão recusada pelo apLIS.' }]);
  });

  it('INCERTO por erro de rede qualquer: só o NOME do erro, sem vazar detalhe interno', async () => {
    const { d } = deps({
      salvar: async () => {
        throw new TypeError('fetch failed https://interno/segredo');
      },
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.mensagem).toContain('TypeError');
    expect(r.mensagem).not.toContain('segredo');
  });

  it('já existe tentativa (outra chamada reservou antes): bloqueado, sem falar com o site', async () => {
    const comSessao = vi.fn();
    const { d } = deps({
      reservar: async () => {
        throw new TentativaAnterior('maria.silva');
      },
      comSessao,
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.status).toBe('bloqueado');
    expect(comSessao).not.toHaveBeenCalled();
  });

  it('sem auditoria gravável, NADA é enviado ao site', async () => {
    const comSessao = vi.fn();
    const { d } = deps({
      reservar: async () => {
        throw new AuditoriaIndisponivel('rls');
      },
      comSessao,
    });
    const r = await executarAplis(await preparar(d), 'admin-1', d);
    expect(r.status).toBe('sem_auditoria');
    expect(comSessao).not.toHaveBeenCalled();
  });

  it('reserva com os dados do admin e do modelo, sem a senha', async () => {
    const reservar = vi.fn(async () => ({ id: 41 }));
    const { d } = deps({ reservar });
    await executarAplis(await preparar(d), 'admin-1', d);
    expect(reservar).toHaveBeenCalledWith({
      userId: 'admin-1',
      loginAplis: 'maria.silva',
      modeloLogin: 'ana.modelo',
      idModelo: 7,
      grupos: 1,
      funcionalidades: 2,
      setores: 1,
    });
  });

  it('duas criações do mesmo login ao mesmo tempo: só uma chega ao site', async () => {
    // O banco garante com o índice único; aqui o falso reproduz isso: o segundo reservar falha.
    let reservado = false;
    const salvar = vi.fn(async () => ({ sucesso: true, msg: '', idUsuario: 1 }));
    const { d } = deps({
      reservar: async () => {
        if (reservado) throw new TentativaAnterior('maria.silva');
        reservado = true;
        return { id: 41 };
      },
      salvar,
    });
    const p = await preparar(d);
    const [a, b] = await Promise.all([executarAplis(p, 'admin-1', d), executarAplis(p, 'admin-2', d)]);
    expect([a.status, b.status].sort()).toEqual(['bloqueado', 'criado']);
    expect(salvar).toHaveBeenCalledTimes(1);
  });
});
