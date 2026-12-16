import { describe, expect, it, vi } from 'vitest';
import {
  criarTarefaGuia,
  finalizarTarefaGuia,
  montarCorpoTarefa,
  TentativaAnterior,
  type DependenciasTarefas,
  type SessaoTarefas,
} from './tarefasAplis.js';

const json = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200 });

function sessao(respostas: Record<string, () => Response | Promise<Response>>): SessaoTarefas & { chamadas: [string, unknown][] } {
  const chamadas: [string, unknown][] = [];
  return {
    chamadas,
    async get(_caminho, query) {
      chamadas.push([`get:${query.f}`, query]);
      const r = respostas[`get:${query.f}`];
      if (!r) throw new Error(`inesperado: get ${query.f}`);
      return r();
    },
    async post(_caminho, funcao, form) {
      chamadas.push([funcao ?? '', form]);
      const r = respostas[funcao ?? ''];
      if (!r) throw new Error(`inesperado: ${funcao}`);
      return r();
    },
  };
}

const TIPOS = () => json([{ CodTarefaTipo: 43, DesTarefaTipo: 'Guia Devolvida', TarClassifica: 1 }, { CodTarefaTipo: 32 }]);

function deps(s: SessaoTarefas, extra: Partial<DependenciasTarefas> = {}) {
  const d = {
    configurado: () => true,
    hoje: () => new Date('2026-12-07T15:00:00Z'),
    reservar: vi.fn(async () => ({ id: 7 })),
    registrarDesfecho: vi.fn(async () => undefined),
    registrarNaGuia: vi.fn(async () => undefined),
    comSessao: <T>(fn: (x: SessaoTarefas) => Promise<T>) => fn(s),
    ...extra,
  };
  return d as typeof d & DependenciasTarefas;
}

const pedido = { guiaId: 'g1', eventoId: 10, codRequisicao: '0085012345678', tipo: 43, mensagem: 'Guia devolvida\nMotivo: X', usuarioId: 'u1', destino: { codSetor: 24, nome: 'Atendimento' } };

describe('criarTarefaGuia', () => {
  it('confere o tipo no setor de destino, envia uma vez e guarda o código', async () => {
    const s = sessao({ listarTipo: TIPOS, salvar: () => json({ sucesso: true, msg: '', codTarefa: '12345' }) });
    const d = deps(s);
    const r = await criarTarefaGuia(pedido, d);
    expect(r).toMatchObject({ desfecho: 'CRIADO', codTarefa: '12345' });
    expect(s.chamadas.map((c) => c[0])).toEqual(['listarTipo', 'salvar']);
    expect(s.chamadas[0][1]).toMatchObject({ CodSetor: '24' });
    expect(d.reservar).toHaveBeenCalledWith(expect.objectContaining({ acao: 'criar', eventoId: 10, tipoTarefa: 43 }));
    expect(d.registrarDesfecho).toHaveBeenCalledWith(7, 'CRIADO', { codTarefa: '12345', erro: undefined });
    expect(d.registrarNaGuia).toHaveBeenCalledWith('g1', 'criada', '12345', 'tarefa_criada', 'u1', expect.anything());
  });

  it('destino no setor da Admissão vai no CodSetor e fica no rastro', async () => {
    const s = sessao({ listarTipo: TIPOS, salvar: () => json({ sucesso: true, codTarefa: '9' }) });
    const d = deps(s);
    const r = await criarTarefaGuia({ ...pedido, destino: { codSetor: 2, nome: 'Admissão' } }, d);
    expect(r.mensagem).toContain('Admissão');
    expect(s.chamadas[0][1]).toMatchObject({ CodSetor: '2', IdDestinatario: '' });
    expect(new Map(s.chamadas[1][1] as [string, string][]).get('CodSetor')).toBe('2');
    expect(d.reservar).toHaveBeenCalledWith(expect.objectContaining({ destino: { codSetor: 2, nome: 'Admissão' } }));
  });

  it('quem admitiu: login vira o usuário do apLIS (correspondência exata)', async () => {
    const s = sessao({
      'get:usuario': () => json([{ id: 9, value: 'Outro', login: 'maria.silva2' }, { id: 251, value: 'Maria Silva', login: 'Maria.Silva' }]),
      listarTipo: TIPOS,
      salvar: () => json({ sucesso: true, codTarefa: '10' }),
    });
    const r = await criarTarefaGuia({ ...pedido, destino: { loginAplis: 'maria.silva', nome: 'Maria Silva' } }, deps(s));
    expect(r.desfecho).toBe('CRIADO');
    expect(s.chamadas[1][1]).toMatchObject({ IdDestinatario: '251', CodSetor: '' });
  });

  it('quem admitiu sem usuário no apLIS → NAO_ENVIADO, nada é salvo', async () => {
    const s = sessao({ 'get:usuario': () => json([]), listarTipo: TIPOS });
    const r = await criarTarefaGuia({ ...pedido, destino: { loginAplis: 'ninguem' } }, deps(s));
    expect(r.desfecho).toBe('NAO_ENVIADO');
    expect(s.chamadas.map((c) => c[0])).toEqual(['get:usuario']);
  });

  it('site recusa → RECUSADO_SITE e a guia fica com tarefa não criada', async () => {
    const d = deps(sessao({ listarTipo: TIPOS, salvar: () => json({ sucesso: false, msg: '<b>Sem permissão</b>' }) }));
    const r = await criarTarefaGuia(pedido, d);
    expect(r).toMatchObject({ desfecho: 'RECUSADO_SITE', mensagem: 'Sem permissão' });
    expect(d.registrarNaGuia).toHaveBeenCalledWith('g1', 'falhou', null, 'tarefa_falhou', 'u1', expect.anything());
  });

  it('tipo fora da lista do setor → NAO_ENVIADO, sem chamar salvar', async () => {
    const s = sessao({ listarTipo: () => json([]) });
    const r = await criarTarefaGuia(pedido, deps(s));
    expect(r.desfecho).toBe('NAO_ENVIADO');
    expect(s.chamadas.map((c) => c[0])).toEqual(['listarTipo']);
  });

  it('login recusado → NAO_ENVIADO', async () => {
    const d = deps(sessao({}), { comSessao: async () => { throw new Error('Login no apLIS recusado'); } });
    expect((await criarTarefaGuia(pedido, d)).desfecho).toBe('NAO_ENVIADO');
  });

  it('resposta perdida depois do envio → INCERTO (não repete)', async () => {
    const d = deps(sessao({ listarTipo: TIPOS, salvar: () => { throw new Error('timeout'); } }));
    const r = await criarTarefaGuia(pedido, d);
    expect(r.desfecho).toBe('INCERTO');
    expect(d.registrarNaGuia).toHaveBeenCalledWith('g1', 'incerta', null, 'tarefa_incerta', 'u1', expect.anything());
  });

  it('segunda tentativa para o mesmo evento → BLOQUEADO, nada é enviado', async () => {
    const s = sessao({});
    const d = deps(s, { reservar: vi.fn(async () => { throw new TentativaAnterior('g1'); }) });
    expect((await criarTarefaGuia(pedido, d)).desfecho).toBe('BLOQUEADO');
    expect(s.chamadas).toEqual([]);
    expect(d.registrarNaGuia).not.toHaveBeenCalled();
  });

  it('sem a conta de automação configurada → NAO_ENVIADO', async () => {
    const s = sessao({});
    const r = await criarTarefaGuia(pedido, deps(s, { configurado: () => false }));
    expect(r.desfecho).toBe('NAO_ENVIADO');
    expect(s.chamadas).toEqual([]);
  });
});

describe('finalizarTarefaGuia', () => {
  it('conclui com a observação e marca a guia', async () => {
    const s = sessao({ finalizar: () => json({ sucesso: true, msg: '' }) });
    const d = deps(s);
    const r = await finalizarTarefaGuia({ guiaId: 'g1', codTarefa: '12345', observacao: 'Guia recebida', usuarioId: 'u1' }, d);
    expect(r.desfecho).toBe('CRIADO');
    expect(s.chamadas[0][1]).toEqual([['CodTarefa[]', '12345'], ['ObsConclusao', 'Guia recebida']]);
    expect(d.registrarNaGuia).toHaveBeenCalledWith('g1', 'concluida', '12345', 'tarefa_concluida', 'u1', expect.anything());
  });

  it('falha mantém a tarefa aberta na guia', async () => {
    const d = deps(sessao({ finalizar: () => json({ sucesso: false, msg: 'já concluída' }) }));
    await finalizarTarefaGuia({ guiaId: 'g1', codTarefa: '12345', observacao: 'x', usuarioId: null }, d);
    expect(d.registrarNaGuia).toHaveBeenCalledWith('g1', 'criada', '12345', 'tarefa_conclusao_falhou', null, expect.anything());
  });
});

describe('montarCorpoTarefa', () => {
  it('prazo em dd/mm/aaaa no fuso de Brasília e destino no setor', () => {
    const corpo = Object.fromEntries(
      montarCorpoTarefa({ codRequisicao: '0085012345678', tipo: 32, mensagem: 'm', prazo: new Date('2026-12-08T01:30:00Z'), destino: { codSetor: 37 } }),
    );
    expect(corpo).toMatchObject({ cmd: 'nova', CodRequisicao: '0085012345678', DtaLimite: '07/12/2026', CodSetor: '37', CodTarefaTipo: '32', Prioridade: '1', IdDestinatario: '' });
  });

  it('destino num usuário (homologação) deixa o setor vazio', () => {
    const corpo = Object.fromEntries(
      montarCorpoTarefa({ codRequisicao: '0085012345678', tipo: 43, mensagem: 'm', prazo: new Date('2026-12-08T01:30:00Z'), destino: { idDestinatario: 123 } }),
    );
    expect(corpo).toMatchObject({ IdDestinatario: '123', CodSetor: '' });
  });
});
