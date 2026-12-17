// api/_lib/faturamento/bdLab/pontuacao.ts
// Consultas da Pontuação do setor: tarefas pendentes, guias sem lote, zero glosa
// e os usuários do apLIS para os membros das Frentes.

import mysql from 'mysql2/promise';
import type { ConvenioRecebido, ConvenioSemLote } from '../pontuacaoSetor.js';
import {
  ID_FONTE_PAGADORA_CORTESIA,
  ID_FONTE_PAGADORA_PARTICULAR,
} from '../../../../src/modules/faturamento/utils/regrasCobranca.js';
import { comConexao, dadoAte, inteiroOuNulo, numero, texto } from './conexao.js';
import { SQL_JOIN_LOTE_RECURSO, SQL_REQUISICAO_GLOSADA } from './glosasRecursos.js';
import {
  escaparLike,
  like,
  MAX_BUSCA,
  SETOR_GLOSA_FATURAMENTO,
  SQL_CONVENIO_COBRAVEL,
  SQL_SEM_LOTE_WHERE,
} from './sql.js';

// ============================================================================
// Tarefas pendentes da Pontuação do setor (.scratch/faturamento-pontuacao/)
// ============================================================================
// Só lê e conta; a regra de pontos é de faturamento/pontuacaoSetor.ts.
//
// Conferido em 27/10/2026, tarefas recebidas em set/2026 e concluídas até 30/09:
// Renata (235) 1.378 e 1.262, Rívia (202) 934 e 925, Cleber (256) 804 e 804.
// Abertas no fim de set/2026: Renata 116, Rívia 9, Cleber 0, Raquel 149,
// Maria Eduarda 422 e 42 do setor GLOSA - FATURAMENTO.

export type TarefasPendentesResultado =
  | { porUsuario: Record<number, number>; doSetor: number; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Tarefas abertas no fim do mês: incluídas antes de `ateExclusivo` (de qualquer
 * mês) e não concluídas antes dele. Endereçadas a um dos `idsUsuarios` contam
 * para ele; as do setor GLOSA - FATURAMENTO sem destinatário vão para `doSetor`.
 * `Concluido` e `DtaConclusao` andam juntos no backup (nenhuma linha com um sem
 * o outro em 27/10/2026); a consulta aceita os dois.
 */
export async function tarefasPendentesNoFimDoMes(params: {
  idsUsuarios: number[];
  /** 'YYYY-MM-DD' do primeiro dia do mês seguinte. */
  ateExclusivo: string;
}): Promise<TarefasPendentesResultado> {
  const ids = [...new Set(params.idsUsuarios)];
  // Sem membros: `1 = 0` em vez de um `IN ()` vazio, que o mysql2 não aceita.
  const doMembro = ids.length > 0 ? `t.IdDestinatario IN (${ids.map(() => '?').join(', ')})` : '1 = 0';
  const limite = `${params.ateExclusivo} 00:00:00`;
  const sql = `
    SELECT CASE WHEN ${doMembro} THEN t.IdDestinatario END AS IdUsuario,
           COUNT(*) AS Qtd
      FROM tarefa t
     WHERE t.DtaInclusao < ?
       AND (t.Concluido = 0 OR t.DtaConclusao IS NULL OR t.DtaConclusao >= ?)
       AND (${doMembro} OR (t.CodSetor = ? AND t.IdDestinatario IS NULL))
     GROUP BY IdUsuario`;

  return comConexao('tarefasPendentesNoFimDoMes', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      sql,
      [...ids, limite, limite, ...ids, SETOR_GLOSA_FATURAMENTO],
    );
    const porUsuario: Record<number, number> = {};
    let doSetor = 0;
    for (const linha of linhas) {
      const id = inteiroOuNulo(linha.IdUsuario);
      if (id === null) doSetor += numero(linha.Qtd);
      else porUsuario[id] = numero(linha.Qtd);
    }
    return { porUsuario, doSetor, dadoAte: await dadoAte(conn, 'tarefa', 'DtaInclusao', true) };
  });
}

// ============================================================================
// Guias sem lote da Pontuação do setor (.scratch/faturamento-pontuacao/)
// ============================================================================
// Só lê e conta; a regra de pontos é de faturamento/pontuacaoSetor.ts. A
// pendência é a mesma condição da aba Pendências → Sem lote
// (`SQL_SEM_LOTE_WHERE`), e o universo, as requisições de convênio cobráveis
// (`SQL_CONVENIO_COBRAVEL`) solicitadas no mês.

export type GuiasSemLotePorConvenioResultado =
  | { convenios: ConvenioSemLote[] }
  | { erro: { status: number; mensagem: string } };

/** Convênios com requisição solicitada em [`desde`, `ateExclusivo`) e quantas
 *  delas estão sem lote hoje, por nome. `fontesConsideradas` é a mesma lista
 *  da aba; vazia não qualifica nenhuma fonte. */
export async function guiasSemLotePorConvenio(params: {
  /** 'YYYY-MM-DD'. */
  desde: string;
  /** 'YYYY-MM-DD'. */
  ateExclusivo: string;
  fontesConsideradas: number[];
}): Promise<GuiasSemLotePorConvenioResultado> {
  const fontes = params.fontesConsideradas;
  const daFonte = fontes.length > 0 ? `r.IdFontePagadora IN (${fontes.map(() => '?').join(', ')})` : '1 = 0';
  const sql = `
    SELECT r.IdFontePagadora, COALESCE(fp.NomFantasia, fp.RazaoSocial) AS Nome,
           SUM(CASE WHEN ${SQL_SEM_LOTE_WHERE} THEN 1 ELSE 0 END) AS Pendentes
      FROM requisicao r
      LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
     WHERE r.DtaSolicitacao >= ? AND r.DtaSolicitacao < ?
       AND ${SQL_CONVENIO_COBRAVEL}
       AND ${daFonte}
     GROUP BY r.IdFontePagadora, Nome
     ORDER BY Nome`;

  return comConexao('guiasSemLotePorConvenio', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      sql,
      [`${params.desde} 00:00:00`, `${params.ateExclusivo} 00:00:00`, ...fontes],
    );
    return {
      convenios: linhas.map((linha) => ({
        idFontePagadora: numero(linha.IdFontePagadora),
        nome: texto(linha.Nome) ?? `Fonte ${numero(linha.IdFontePagadora)}`,
        pendentes: numero(linha.Pendentes),
      })),
    };
  });
}

// ============================================================================
// Zero glosa da Pontuação do setor (.scratch/faturamento-pontuacao/)
// ============================================================================
// Só lê e conta; a regra de pontos é de faturamento/pontuacaoSetor.ts. O
// recebimento é o mesmo da lista de recebidos do mês (`listarRecebidosMes`:
// `fatrequisicaostatus.DtaRecebido` no mês, pago com `VlrRecebido > 0`), e a
// glosa, a de Glosas e Recursos (`SQL_REQUISICAO_GLOSADA`). A requisição com
// baixa zerada no mês (glosa total) conta como glosada, mas sozinha não põe o
// convênio na conta: ele não recebeu nada. A glosa é o status de hoje no backup,
// como a pendência das guias sem lote; o Fechamento congela o número. As fontes
// são as da meta, o mesmo recorte que o widget "Recebido no mês" faz no cliente.

export type RecebidosComGlosaPorConvenioResultado =
  | { convenios: ConvenioRecebido[] }
  | { erro: { status: number; mensagem: string } };

/** Convênios com baixa em [`desde`, `ateExclusivo`), por nome: requisições pagas
 *  e glosadas. Fora Particular e Cortesia; `fontesConsideradas` é a lista da
 *  meta, como em `guiasSemLotePorConvenio`; vazia não qualifica nenhuma fonte. */
export async function recebidosComGlosaPorConvenio(params: {
  /** 'YYYY-MM-DD'. */
  desde: string;
  /** 'YYYY-MM-DD'. */
  ateExclusivo: string;
  fontesConsideradas: number[];
}): Promise<RecebidosComGlosaPorConvenioResultado> {
  const fontes = params.fontesConsideradas;
  const daFonte = fontes.length > 0 ? `r.IdFontePagadora IN (${fontes.map(() => '?').join(', ')})` : '1 = 0';
  const sql = `
    SELECT r.IdFontePagadora, COALESCE(fp.NomFantasia, fp.RazaoSocial) AS Nome,
           SUM(CASE WHEN s.VlrRecebido > 0 THEN 1 ELSE 0 END) AS Recebidas,
           SUM(CASE WHEN ${SQL_REQUISICAO_GLOSADA} THEN 1 ELSE 0 END) AS Glosadas
      FROM fatrequisicaostatus s
      JOIN requisicao r ON r.IdRequisicao = s.IdRequisicao
      LEFT JOIN fatlote l ON l.IdLote = r.Lote${SQL_JOIN_LOTE_RECURSO}
      LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
     WHERE s.DtaRecebido >= ? AND s.DtaRecebido < ?
       AND r.IdFontePagadora NOT IN (${ID_FONTE_PAGADORA_PARTICULAR}, ${ID_FONTE_PAGADORA_CORTESIA})
       AND ${daFonte}
     GROUP BY r.IdFontePagadora, Nome
     ORDER BY Nome`;

  return comConexao('recebidosComGlosaPorConvenio', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      sql,
      [`${params.desde} 00:00:00`, `${params.ateExclusivo} 00:00:00`, ...fontes],
    );
    return {
      convenios: linhas.map((linha) => ({
        idFontePagadora: numero(linha.IdFontePagadora),
        nome: texto(linha.Nome) ?? `Fonte ${numero(linha.IdFontePagadora)}`,
        recebidas: numero(linha.Recebidas),
        glosadas: numero(linha.Glosadas),
      })),
    };
  });
}

// ============================================================================
// Usuários do apLIS para os membros das Frentes (.scratch/faturamento-pontuacao/,
// issue 07)
// ============================================================================
// O membro é escolhido pelo usuário do apLIS, porque é por ele que as tarefas
// são contadas. autusuario tem Senha, CPF, TokenGPT: daqui só sai o nome (e o id,
// que é a chave). Só os ativos (`Inativo = 0`) entram.

export interface UsuarioAplis {
  idUsuarioAplis: number;
  nome: string;
}

export type UsuariosAplisResultado =
  | { usuarios: UsuarioAplis[] }
  | { erro: { status: number; mensagem: string } };

/** Teto de usuários devolvidos pela busca: é um autocomplete. */
const MAX_USUARIOS_BUSCA = 20;

const usuariosDasLinhas = (linhas: mysql.RowDataPacket[]): UsuarioAplis[] =>
  linhas.map((linha) => ({
    idUsuarioAplis: numero(linha.IdUsuario),
    nome: texto(linha.NomUsuario) ?? `Usuário ${numero(linha.IdUsuario)}`,
  }));

/** Usuários ativos do apLIS cujo nome contém `busca` (sem acento e caixa), por nome. */
export async function buscarUsuariosAplisAtivos(busca: string): Promise<UsuariosAplisResultado> {
  const termo = escaparLike(busca.trim().slice(0, MAX_BUSCA));
  return comConexao('buscarUsuariosAplisAtivos', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT u.IdUsuario, u.NomUsuario
         FROM autusuario u
        WHERE u.Inativo = 0 AND ${like('u.NomUsuario')}
        ORDER BY u.NomUsuario
        LIMIT ${MAX_USUARIOS_BUSCA}`,
      [termo],
    );
    return { usuarios: usuariosDasLinhas(linhas) };
  });
}

/** O usuário ativo do apLIS com esse id; null quando não existe ou está inativo. */
export async function usuarioAplisAtivo(
  idUsuarioAplis: number,
): Promise<{ usuario: UsuarioAplis | null } | { erro: { status: number; mensagem: string } }> {
  return comConexao('usuarioAplisAtivo', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      'SELECT u.IdUsuario, u.NomUsuario FROM autusuario u WHERE u.IdUsuario = ? AND u.Inativo = 0',
      [idUsuarioAplis],
    );
    return { usuario: usuariosDasLinhas(linhas)[0] ?? null };
  });
}
