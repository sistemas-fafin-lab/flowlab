import { describe, expect, it } from 'vitest';
import { lerModelo, loginExiste, type Conexao } from './usuarioModelo.js';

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
