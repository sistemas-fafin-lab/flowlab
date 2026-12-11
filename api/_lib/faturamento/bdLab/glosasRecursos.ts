// api/_lib/faturamento/bdLab/glosasRecursos.ts
// Glosas e Recursos: a foto que a sincronização da tela lê (requisições glosadas
// ou recursadas do mês e os lotes de recurso delas), as requisições ainda
// glosadas e o detalhe do recurso de uma requisição. Também a definição de
// requisição glosada (`SQL_REQUISICAO_GLOSADA`, com `SQL_JOIN_LOTE_RECURSO`), que
// a Pontuação do setor usa, e o status do lote de recurso, que o histórico do
// legado usa. Importa de tarefasImagensRequisicao.ts o texto puro da mensagem
// da tarefa, para as observações do recurso.

import mysql from 'mysql2/promise';
import { STATUS_FOTO, type RequisicaoGlosaAplis } from '../recursoGlosa.js';
import { comConexao, dadoAte, dataIso, inteiroOuNulo, numero, texto, type ParametroSql } from './conexao.js';
import { BLOCO_RECEBIDOS, SETOR_GLOSA_FATURAMENTO } from './sql.js';
import { textoDaMensagemTarefa } from './tarefasImagensRequisicao.js';

// Último lote de recurso da requisição, em `lr`; pede `r` e o lote de faturamento
// `l` no FROM. `fatloterecursoprocedimento` não tem índice em IdRequisicao (~4 mil
// linhas): entra por tabela derivada agrupada, não por EXISTS correlacionado.
// Lote de recurso criado antes do lote de faturamento atual é de um faturamento
// anterior da requisição (refaturada, por exemplo, para outro convênio) e não conta.
export const SQL_JOIN_LOTE_RECURSO = `
    LEFT JOIN (SELECT lrp.IdRequisicao, MAX(lrc.DtaCriacao) AS UltimoRecurso
                 FROM fatloterecursoprocedimento lrp
                 JOIN fatloterecurso lrc ON lrc.IdLoteRecurso = lrp.IdLoteRecurso
                GROUP BY lrp.IdRequisicao) lr
           ON lr.IdRequisicao = r.IdRequisicao
          AND lr.UltimoRecurso >= DATE(l.DtaCriacao)`;

// Requisição glosada para o módulo Glosas e Recursos: num status de glosa/recurso
// ou num lote de recurso do faturamento atual. Única definição; a Pontuação do
// setor (zero glosa) usa a mesma. Pede `SQL_JOIN_LOTE_RECURSO`.
export const SQL_REQUISICAO_GLOSADA = `(r.CodEventoFatur IN (${STATUS_FOTO.join(', ')}) OR lr.IdRequisicao IS NOT NULL)`;

/**
 * `statusLabel` não deriva do código cru: não há tabela de label conhecida para
 * `fatloterecurso.Status` (risco 1 do design doc). Deriva das colunas de data.
 */
export function statusLabelRecurso(linha: mysql.RowDataPacket): string {
  if (texto(linha.DtaCancelamento)) return 'Cancelado';
  if (texto(linha.DtaFinalizacao)) return 'Finalizado';
  if (texto(linha.DtaEnvio)) return 'Enviado';
  return 'Criado';
}

// --- Foto de glosas e recursos (.scratch/glosas-recursos-dashboard/spec.md) ---
// A sincronização da tela Glosas e Recursos lê aqui as requisições glosadas ou
// recursadas de um mês de faturamento e os lotes de recurso delas. Regra de
// negócio (glosa fixada etc.) fica em recursoGlosa.ts.

/** Requisição glosada ou recursada, como entra na foto do FlowLab. */
export interface RequisicaoGlosaRecursoAplis extends RequisicaoGlosaAplis {
  idRequisicao: number;
  codRequisicao: string | null;
  numGuia: string | null;
  paciente: string | null;
  /** Lote de faturamento original (`requisicao.Lote`). */
  idLoteFaturamento: number;
  /** `fatlote.Protocolo` do lote de faturamento original. */
  protocoloLoteFaturamento: string | null;
  /** YYYY-MM do fechamento (`fatlote.DtaFechamento`; sem ele, `DtaCriacao`) do lote de faturamento original. */
  competencia: string;
  fontePagadora: { id: number | null; nome: string | null };
  /** Lote de recurso mais recente da requisição; null fora de lote. */
  idLoteRecurso: number | null;
  /** YYYY-MM-DD do último `DtaRecebido` dos procedimentos: a data da glosa; null sem retorno. */
  dataRecebimento: string | null;
  /** Procedimentos glosados ('código descrição'), sem repetição. */
  procedimentos: string[];
  /** Motivos de glosa do catálogo `fatmotivoglosa` ('código descrição'), sem repetição. */
  motivos: string[];
}

/** Lote de recurso (`fatloterecurso`) de alguma requisição da foto. */
export interface LoteRecursoAplis {
  idLoteRecurso: number;
  status: number;
  statusLabel: string;
  /** `fatloterecurso.Protocolo`: protocolo do recurso na operadora. */
  protocolo: string | null;
  /** `fatloterecurso.ProtocoloRecursado`: protocolo do faturamento recorrido. */
  protocoloFaturamento: string | null;
  fontePagadora: { id: number | null; nome: string | null };
  dtaCriacao: string | null;
  dtaEnvio: string | null;
  dtaFinalizacao: string | null;
  dtaCancelamento: string | null;
}

export interface GlosasRecursosDoPeriodoParams {
  /** YYYY-MM do lote de faturamento original. */
  competencia: string;
  fontePagadoraId?: number;
}

export type GlosasRecursosDoPeriodoResultado =
  | { requisicoes: RequisicaoGlosaRecursoAplis[]; lotesRecurso: LoteRecursoAplis[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

// Mês de faturamento da foto: o fechamento do lote, como a emissão do título
// (lote criado em 31/12/2025 e fechado em 12/01/2026 — 4799 — é de janeiro e
// cai nos meses que a rotina diária sincroniza). Lote sem fechamento fica na criação.
const SQL_MES_FATURAMENTO = 'COALESCE(l.DtaFechamento, l.DtaCriacao)';

const SQL_REQUISICOES_GLOSA_RECURSO = `
  SELECT r.IdRequisicao, r.CodRequisicao, r.NumGuiaConvenio, pa.NomPaciente,
         r.Lote, l.Protocolo AS ProtocoloLote, DATE_FORMAT(${SQL_MES_FATURAMENTO}, '%Y-%m') AS Competencia,
         r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial, r.CodEventoFatur,
         SUM(p.ValorLiquido) AS Liquido, SUM(COALESCE(p.ValorRecebido, 0)) AS Recebido,
         DATE_FORMAT(MAX(p.DtaRecebido), '%Y-%m-%d') AS DtaRecebido
    FROM requisicao r
    JOIN fatlote l ON l.IdLote = r.Lote
    JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao${SQL_JOIN_LOTE_RECURSO}
    LEFT JOIN paciente pa ON pa.CodPaciente = r.CodPaciente
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
   WHERE %WHERE%
   GROUP BY r.IdRequisicao, r.CodRequisicao, r.NumGuiaConvenio, pa.NomPaciente, r.Lote, l.Protocolo,
            l.DtaCriacao, l.DtaFechamento, r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial, r.CodEventoFatur`;

// Procedimento glosado: com motivo de glosa ou recebido abaixo do líquido
// (o recurso pago sobrescreve o recebido, mas o motivo fica).
const SQL_PROCEDIMENTOS_GLOSADOS = `
  SELECT DISTINCT p.IdRequisicao, tp.Codigo AS ProcCodigo, tp.Descricao AS ProcDescricao,
         fmg.Codigo AS MotivoCodigo, fmg.Descricao AS MotivoDescricao
    FROM fatrequisicaoprocedimento p
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = p.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = p.IdMotivoGlosa
   WHERE p.IdRequisicao IN (%IDS%)
     AND (p.IdMotivoGlosa IS NOT NULL OR COALESCE(p.ValorRecebido, 0) < p.ValorLiquido)
   ORDER BY p.IdRequisicao, tp.Codigo`;

/** 'código descrição', sem as partes vazias; null se nenhuma. */
function codigoEDescricao(codigo: unknown, descricao: unknown): string | null {
  const partes = [texto(codigo), texto(descricao)].filter((p): p is string => p !== null);
  return partes.length > 0 ? partes.join(' ') : null;
}

/**
 * Requisições do mês de faturamento (fechamento do lote original — SQL_MES_FATURAMENTO)
 * nos status de glosa/recurso, ou presentes em algum lote de recurso criado a
 * partir do lote de faturamento atual, e os
 * lotes de recurso delas. Requisição em mais de um lote de recurso (32 em
 * 23/10/2026: 1º e 2º recurso) fica com o mais recente, e o recursado é o
 * desse lote. Sem cache: o "Atualizar" quer o estado da réplica agora.
 */
export async function glosasRecursosDoPeriodo(
  params: GlosasRecursosDoPeriodoParams,
): Promise<GlosasRecursosDoPeriodoResultado> {
  const condicoes = [
    `${SQL_MES_FATURAMENTO} >= ?`,
    `${SQL_MES_FATURAMENTO} < DATE_ADD(?, INTERVAL 1 MONTH)`,
    SQL_REQUISICAO_GLOSADA,
  ];
  const inicio = `${params.competencia}-01 00:00:00`;
  const valores: ParametroSql[] = [inicio, inicio];
  if (params.fontePagadoraId !== undefined) {
    condicoes.push('r.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }

  return comConexao('glosasRecursosDoPeriodo', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_REQUISICOES_GLOSA_RECURSO.replace('%WHERE%', condicoes.join(' AND ')),
      valores,
    );
    const ids = linhas.map((linha) => numero(linha.IdRequisicao));

    // Recursado por requisição × lote de recurso; fica o lote mais recente. Só
    // conta lote de recurso do faturamento atual (ver SQL_REQUISICOES_GLOSA_RECURSO).
    const recurso = new Map<number, { idLoteRecurso: number; recursado: number }>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT lrp.IdRequisicao, lrp.IdLoteRecurso, SUM(COALESCE(lrp.VlrRecurso, 0)) AS Recursado
           FROM fatloterecursoprocedimento lrp
           JOIN fatloterecurso lrc ON lrc.IdLoteRecurso = lrp.IdLoteRecurso
           JOIN requisicao r ON r.IdRequisicao = lrp.IdRequisicao
           JOIN fatlote l ON l.IdLote = r.Lote
          WHERE lrp.IdRequisicao IN (${bloco.map(() => '?').join(', ')})
            AND lrc.DtaCriacao >= DATE(l.DtaCriacao)
          GROUP BY lrp.IdRequisicao, lrp.IdLoteRecurso`,
        bloco,
      );
      for (const item of itens) {
        const idRequisicao = numero(item.IdRequisicao);
        const idLoteRecurso = numero(item.IdLoteRecurso);
        const atual = recurso.get(idRequisicao);
        if (!atual || idLoteRecurso > atual.idLoteRecurso) {
          recurso.set(idRequisicao, { idLoteRecurso, recursado: numero(item.Recursado) });
        }
      }
    }

    const glosados = new Map<number, { procedimentos: Set<string>; motivos: Set<string> }>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        SQL_PROCEDIMENTOS_GLOSADOS.replace('%IDS%', bloco.map(() => '?').join(', ')),
        bloco,
      );
      for (const item of itens) {
        const idRequisicao = numero(item.IdRequisicao);
        const daRequisicao = glosados.get(idRequisicao) ?? { procedimentos: new Set<string>(), motivos: new Set<string>() };
        const procedimento = codigoEDescricao(item.ProcCodigo, item.ProcDescricao);
        const motivo = codigoEDescricao(item.MotivoCodigo, item.MotivoDescricao);
        if (procedimento) daRequisicao.procedimentos.add(procedimento);
        if (motivo) daRequisicao.motivos.add(motivo);
        glosados.set(idRequisicao, daRequisicao);
      }
    }

    const idsLoteRecurso = [...new Set([...recurso.values()].map((r) => r.idLoteRecurso))];
    const lotesRecurso: LoteRecursoAplis[] = [];
    for (let i = 0; i < idsLoteRecurso.length; i += BLOCO_RECEBIDOS) {
      const bloco = idsLoteRecurso.slice(i, i + BLOCO_RECEBIDOS);
      const [itens] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT lr.IdLoteRecurso, lr.Status, lr.Protocolo, lr.ProtocoloRecursado,
                lr.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial,
                DATE_FORMAT(lr.DtaCriacao,      '%Y-%m-%d') AS DtaCriacao,
                DATE_FORMAT(lr.DtaEnvio,        '%Y-%m-%d') AS DtaEnvio,
                DATE_FORMAT(lr.DtaFinalizacao,  '%Y-%m-%d') AS DtaFinalizacao,
                DATE_FORMAT(lr.DtaCancelamento, '%Y-%m-%d') AS DtaCancelamento
           FROM fatloterecurso lr
           LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
          WHERE lr.IdLoteRecurso IN (${bloco.map(() => '?').join(', ')})`,
        bloco,
      );
      for (const item of itens) {
        lotesRecurso.push({
          idLoteRecurso: numero(item.IdLoteRecurso),
          status: inteiroOuNulo(item.Status) ?? 0,
          statusLabel: statusLabelRecurso(item),
          protocolo: texto(item.Protocolo),
          protocoloFaturamento: texto(item.ProtocoloRecursado),
          fontePagadora: {
            id: inteiroOuNulo(item.IdFontePagadora),
            nome: texto(item.NomFantasia) ?? texto(item.RazaoSocial),
          },
          dtaCriacao: dataIso(item.DtaCriacao),
          dtaEnvio: dataIso(item.DtaEnvio),
          dtaFinalizacao: dataIso(item.DtaFinalizacao),
          dtaCancelamento: dataIso(item.DtaCancelamento),
        });
      }
    }

    // Lote de recurso apontado mas ausente em fatloterecurso: a requisição fica
    // fora de lote, senão a foto quebraria a chave estrangeira.
    const lotesLidos = new Set(lotesRecurso.map((l) => l.idLoteRecurso));
    const requisicoes: RequisicaoGlosaRecursoAplis[] = linhas.map((linha) => {
      const idRequisicao = numero(linha.IdRequisicao);
      const candidato = recurso.get(idRequisicao);
      const doRecurso = candidato && lotesLidos.has(candidato.idLoteRecurso) ? candidato : undefined;
      return {
        idRequisicao,
        codRequisicao: texto(linha.CodRequisicao),
        numGuia: texto(linha.NumGuiaConvenio),
        paciente: texto(linha.NomPaciente),
        idLoteFaturamento: numero(linha.Lote),
        protocoloLoteFaturamento: texto(linha.ProtocoloLote),
        competencia: texto(linha.Competencia) ?? params.competencia,
        fontePagadora: {
          id: inteiroOuNulo(linha.IdFontePagadora),
          nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        },
        status: inteiroOuNulo(linha.CodEventoFatur),
        liquido: numero(linha.Liquido),
        recebido: numero(linha.Recebido),
        idLoteRecurso: doRecurso?.idLoteRecurso ?? null,
        recursado: doRecurso?.recursado ?? null,
        dataRecebimento: dataIso(linha.DtaRecebido),
        procedimentos: [...(glosados.get(idRequisicao)?.procedimentos ?? [])],
        motivos: [...(glosados.get(idRequisicao)?.motivos ?? [])],
      };
    });

    return { requisicoes, lotesRecurso, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/**
 * Das requisições pedidas, as que ainda são glosadas no apLIS em QUALQUER mês
 * (mesma regra da foto, SQL_REQUISICAO_GLOSADA, sem o filtro de período). A
 * sincronização usa para separar a requisição que saiu da glosa (some da foto)
 * da que só mudou de mês (fica, com a glosa fixada, até o mês novo sincronizar).
 */
export async function requisicoesAindaGlosadas(
  ids: number[],
): Promise<Set<number> | { erro: { status: number; mensagem: string } }> {
  if (ids.length === 0) return new Set();
  return comConexao('requisicoesAindaGlosadas', async (conn) => {
    const glosadas = new Set<number>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT r.IdRequisicao
           FROM requisicao r
           JOIN fatlote l ON l.IdLote = r.Lote${SQL_JOIN_LOTE_RECURSO}
          WHERE r.IdRequisicao IN (${bloco.map(() => '?').join(', ')})
            AND ${SQL_REQUISICAO_GLOSADA}`,
        bloco,
      );
      for (const linha of linhas) glosadas.add(numero(linha.IdRequisicao));
    }
    return glosadas;
  });
}

/** Procedimento da requisição no lote de recurso, com o que foi argumentado. */
export interface JustificativaRecursoAplis {
  idProcedimento: number;
  /** Código + descrição do procedimento na tabela do convênio. */
  procedimento: string | null;
  valorRecurso: number;
  motivoGlosa: string | null;
  justificativa: string | null;
}

/** Tarefa do apLIS da requisição direcionada ao setor GLOSA - FATURAMENTO. */
export interface ObservacaoRecursoAplis {
  codTarefa: number;
  /** 'YYYY-MM-DD HH:MM' no horário do laboratório. */
  data: string | null;
  tipo: string | null;
  remetente: string | null;
  mensagem: string | null;
  concluida: boolean;
  obsConclusao: string | null;
}

export type DetalheRecursoRequisicaoResultado =
  | { justificativas: JustificativaRecursoAplis[]; observacoes: ObservacaoRecursoAplis[] }
  | { erro: { status: number; mensagem: string } };

const SQL_JUSTIFICATIVAS_RECURSO = `
  SELECT lrp.IdProcedimento, lrp.VlrRecurso, lrp.Justificativa,
         tp.Codigo, tp.Descricao, fmg.Descricao AS MotivoDescricao
    FROM fatloterecursoprocedimento lrp
    LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicaoProcedimento = lrp.IdRequisicaoProcedimento
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = lrp.IdMotivoGlosa
   WHERE lrp.IdLoteRecurso = ? AND lrp.IdRequisicao = ?
   ORDER BY lrp.IdProcedimento`;

const SQL_OBSERVACOES_RECURSO = `
  SELECT t.CodTarefa, DATE_FORMAT(t.DtaInclusao, '%Y-%m-%d %H:%i') AS DtaInclusao,
         tt.DesTarefaTipo, u.NomUsuario, t.MsgTarefa, t.Concluido, t.ObsConclusao
    FROM tarefa t
    LEFT JOIN tarefatipo tt ON tt.CodTarefaTipo = t.CodTarefaTipo
    LEFT JOIN autusuario u ON u.IdUsuario = t.IdRemetente
   WHERE t.IdRequisicao = ? AND t.CodSetor = ?
   ORDER BY t.DtaInclusao DESC, t.CodTarefa DESC`;

/**
 * Justificativa (procedimentos da requisição no lote de recurso) e
 * observações (tarefas do setor GLOSA - FATURAMENTO) do card "Detalhes do
 * recurso". Sem lote de recurso, a justificativa vem vazia. Sem cache: são
 * poucas linhas por requisição.
 */
export async function detalheRecursoRequisicao(
  idRequisicao: number,
  idLoteRecurso: number | null,
): Promise<DetalheRecursoRequisicaoResultado> {
  return comConexao('detalheRecursoRequisicao', async (conn) => {
    const [linhasJustificativa] = idLoteRecurso === null
      ? [[] as mysql.RowDataPacket[]]
      : await conn.execute<mysql.RowDataPacket[]>(SQL_JUSTIFICATIVAS_RECURSO, [idLoteRecurso, idRequisicao]);
    const [linhasTarefa] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_OBSERVACOES_RECURSO,
      [idRequisicao, SETOR_GLOSA_FATURAMENTO],
    );

    return {
      justificativas: linhasJustificativa.map((linha) => {
        const codigo = texto(linha.Codigo);
        const descricao = texto(linha.Descricao);
        return {
          idProcedimento: numero(linha.IdProcedimento),
          procedimento: [codigo, descricao].filter(Boolean).join(' – ') || null,
          valorRecurso: numero(linha.VlrRecurso),
          motivoGlosa: texto(linha.MotivoDescricao),
          justificativa: texto(linha.Justificativa),
        };
      }),
      observacoes: linhasTarefa.map((linha) => ({
        codTarefa: numero(linha.CodTarefa),
        data: texto(linha.DtaInclusao),
        tipo: texto(linha.DesTarefaTipo),
        remetente: texto(linha.NomUsuario),
        mensagem: textoDaMensagemTarefa(texto(linha.MsgTarefa)),
        concluida: numero(linha.Concluido) === 1,
        obsConclusao: textoDaMensagemTarefa(texto(linha.ObsConclusao)),
      })),
    };
  });
}
