import { describe, expect, it } from 'vitest';
import { buscarPorContato, lerModelo, loginExiste, type Conexao } from './usuarioModelo.js';

/** Conexão falsa: devolve as linhas da primeira chave que aparece no SQL e guarda tudo o que foi executado. */
function conexaoFalsa(respostas: Record<string, unknown[]>) {
  const executadas: { sql: string; params: unknown[] }[] = [];
  const conn: Conexao = {
    async execute(sql, params = []) {
      executadas.push({ sql, params });
      const chave = Object.keys(respostas).find((k) => sql.includes(k));
      return [chave ? respostas[chave] : [], undefined];
    },
  };
  return { conn, executadas };
}

const USUARIO = { IdUsuario: 7, LoginUsuario: 'ana.modelo', NomUsuario: 'Ana Modelo', Inativo: 0, Assina: 1, Libera: 0, IdUnidade: 2, Horario: '' };

describe('lerModelo', () => {
  it('devolve null quando o login não existe e não faz outras consultas', async () => {
    const { conn, executadas } = conexaoFalsa({});
    expect(await lerModelo(conn, 'ninguem')).toBeNull();
    expect(executadas).toHaveLength(1);
  });

  it('monta grupos, funcionalidades diretas e dos grupos, setores e laboratórios', async () => {
    const { conn } = conexaoFalsa({
      'FROM autusuario WHERE LoginUsuario': [USUARIO],
      'FROM autgrupousuario gu JOIN autgrupo g ON g.IdGrupo = gu.IdGrupo WHERE': [{ IdGrupo: 3, NomGrupo: 'Recepção' }],
      'FROM autfuncionalidadeusuario': [{ IdFuncionalidade: 10, Chave: 'paciente' }],
      'SELECT DISTINCT': [{ IdFuncionalidade: 12, Chave: 'requisicao' }],
      'FROM autusuariosetor': [{ CodSetor: 5, NomSetor: 'Coleta' }],
      'FROM autusuariolaboratorio': [{ IdLaboratorio: 1 }, { IdLaboratorio: 2 }],
    });
    const m = await lerModelo(conn, ' ana.modelo ');
    expect(m).toMatchObject({
      id: 7,
      login: 'ana.modelo',
      inativo: false,
      assina: true,
      libera: false,
      unidade: 2,
      grupos: [{ id: 3, nome: 'Recepção' }],
      funcionalidades: [{ id: 10, chave: 'paciente' }],
      chavesGrupos: [{ id: 12, chave: 'requisicao' }],
      setores: [{ id: 5, nome: 'Coleta' }],
      laboratorios: [1, 2],
    });
    expect(m?.horario).toHaveLength(7); // coluna vazia = horário livre
  });

  it('só LÊ e nunca pede coluna de segredo', async () => {
    const { conn, executadas } = conexaoFalsa({ 'FROM autusuario WHERE LoginUsuario': [USUARIO] });
    await lerModelo(conn, 'ana.modelo');
    for (const { sql } of executadas) {
      expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
      expect(sql).not.toMatch(/\b(Senha|SenhaAnt|Assinatura|TokenGPT)\b/);
      expect(sql).not.toMatch(/SELECT\s+\*/i);
    }
  });

  it('o login vai como parâmetro, nunca concatenado no SQL', async () => {
    const { conn, executadas } = conexaoFalsa({});
    await lerModelo(conn, "x' OR '1'='1");
    expect(executadas[0].sql).not.toContain('OR');
    expect(executadas[0].params).toEqual(["x' OR '1'='1"]);
  });
});

describe('loginExiste', () => {
  it('true quando há linha', async () => {
    expect(await loginExiste(conexaoFalsa({ 'LIMIT 1': [{ 1: 1 }] }).conn, 'a.b')).toBe(true);
    expect(await loginExiste(conexaoFalsa({}).conn, 'a.b')).toBe(false);
  });
});

describe('buscarPorContato', () => {
  it('sem nenhum critério não consulta o banco', async () => {
    const { conn, executadas } = conexaoFalsa({});
    expect(await buscarPorContato(conn, {})).toEqual([]);
    expect(await buscarPorContato(conn, { email: '  ', cpf: '--', nome: ' ' })).toEqual([]);
    expect(executadas).toHaveLength(0);
  });

  it('normaliza os critérios e manda tudo como parâmetro (nada concatenado no SQL)', async () => {
    const { conn, executadas } = conexaoFalsa({});
    await buscarPorContato(conn, { email: ' Maria@Lab.com ', cpf: '529.982.247-25', login: 'Maria.Silva', nome: '  Maria   da Silva ' });
    expect(executadas).toHaveLength(1);
    expect(executadas[0].params).toEqual([
      'maria.silva', 'maria.silva',
      '52998224725', '52998224725',
      'maria@lab.com', 'maria@lab.com',
      'Maria da Silva', 'Maria da Silva',
    ]);
    expect(executadas[0].sql).not.toContain('maria');
  });

  it('só LÊ: sem coluna de segredo, sem SELECT * e sem devolver e-mail nem CPF', async () => {
    const { conn, executadas } = conexaoFalsa({});
    await buscarPorContato(conn, { email: 'a@b.com' });
    const { sql } = executadas[0];
    expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
    expect(sql).not.toMatch(/\b(Senha|SenhaAnt|Assinatura|TokenGPT)\b/);
    expect(sql).not.toMatch(/SELECT\s+\*/i);
    // EMail e CPF só aparecem dentro dos marcadores (PorEmail/PorCpf), nunca na lista de colunas que volta.
    const colunasDeFora = sql.slice(0, sql.indexOf('FROM ('));
    expect(colunasDeFora).not.toMatch(/\b(EMail|CPF)\b/);
  });

  it('devolve login, nome, situação e o motivo de cada casamento', async () => {
    const { conn } = conexaoFalsa({
      'FROM autusuario': [
        { LoginUsuario: 'maria.silva', NomUsuario: 'Maria da Silva', Inativo: 0, PorLogin: 0, PorCpf: 1, PorEmail: 1, PorNome: 1 },
        { LoginUsuario: 'm.antiga', NomUsuario: 'Maria da Silva', Inativo: 1, PorLogin: 0, PorCpf: 0, PorEmail: 0, PorNome: 1 },
      ],
    });
    expect(await buscarPorContato(conn, { email: 'm@lab.com' })).toEqual([
      { login: 'maria.silva', nome: 'Maria da Silva', inativo: false, por: ['cpf', 'email', 'nome'] },
      { login: 'm.antiga', nome: 'Maria da Silva', inativo: true, por: ['nome'] },
    ]);
  });

  it('limita a quantidade de linhas', async () => {
    const { conn, executadas } = conexaoFalsa({});
    await buscarPorContato(conn, { nome: 'Maria da Silva' });
    expect(executadas[0].sql).toMatch(/LIMIT 10$/);
  });
});
