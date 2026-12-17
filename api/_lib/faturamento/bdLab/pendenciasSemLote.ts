// api/_lib/faturamento/bdLab/pendenciasSemLote.ts
// Pendências do Contas a Receber → Sem lote: requisições de convênio que
// deveriam estar num lote de faturamento e não estão.

import mysql from 'mysql2/promise';
import {
  comConexao,
  daCache,
  dataIso,
  doCache,
  inteiroOuNulo,
  numero,
  texto,
  type EntradaCache,
  type ParametroSql,
} from './conexao.js';
import { limiteEAteEfetivoHoje, SQL_QTD_TAREFAS } from './pendencias.js';
import { SQL_SEM_LOTE_WHERE, TAMANHO_PADRAO } from './sql.js';

// ============================================================================
// PENDÊNCIAS — REQUISIÇÕES SEM LOTE (aba Contas a Receber → Pendências → Sem lote)
// ============================================================================
// Issue 21 do feedback (27/08, investigação em dados reais do apLIS): a rodada 4
// (issue 18) tratou "pendência" como algo só a nível de LOTE — trocar a janela de
// M-2 para M-1 em `listarLotesPendentes` — sob a premissa de que toda requisição
// cobrável acaba entrando num `fatlote`. Consulta direta ao MySQL mostrou que a
// premissa estava incompleta: existe um volume real e constante (não só represado
// do mês corrente) de requisições de convênio que NUNCA entram em nenhum lote —
// `requisicao.Lote IS NULL` — logo invisíveis para `listarLotesPendentes`, que só
// olha `fatlote`. Esta função cobre essa lacuna.
//
// Exclui as duas fontes pagadoras que já têm tratamento próprio: 1102 PARTICULAR
// (lista própria, `listarParticularesPendentes`) e 100 Cortesia (não cobrável).
// Mesma janela de `listarParticularesPendentes` sobre `DtaSolicitacao` (até hoje)
// e mesmo corte de estados finais não cobráveis (`EVENTOS_NAO_COBRAVEIS`).
//
// Não se sobrepõe a `listarLotesPendentes`: aquela exige `requisicao.Lote` ligado
// a um `fatlote` sem NF; esta exige `requisicao.Lote IS NULL` — uma requisição
// nunca casa as duas condições ao mesmo tempo.
//
// `100` veio da mesma investigação direta no MySQL da issue 21 (27/08) que
// levantou o volume de requisições sem lote — não é um palpite.
// (ID_FONTE_PAGADORA_CORTESIA fica em src/modules/faturamento/utils/regrasCobranca.ts.)

export interface RequisicaoSemLotePendencia {
  idRequisicao: number;
  codRequisicao: string | null;
  dtaSolicitacao: string | null;
  dtaFinalizacao: string | null;
  paciente: string | null;
  valor: number;
  fontePagadora: { id: number | null; nome: string | null; razaoSocial: string | null };
  /** `requisicao.CodEvento` — status da requisição no fluxo do laboratório. */
  codEvento: number | null;
  eventoLabel: string | null;
  /** Clínica: Local de Origem da requisição (`requisicao.IdLocalOrigem` →
   *  `fatinstituicao.NomFantasia`) — onde a guia está parada, para o setor
   *  cobrar a unidade certa. `IdUnidade` não serve: é 1 em quase tudo. */
  localOrigem: { id: number | null; nome: string | null };
  qtdTarefas: number;
  qtdTarefasAbertas: number;
  /** 'YYYY-MM-DD HH:MM' da primeira tarefa "Recebido no Faturamento"; nulo sem ela. */
  recebidoFaturamento: string | null;
}

/** Uma clínica com guias sem lote no recorte (opções do filtro "Clínica"). */
export interface ClinicaSemLoteResumo {
  /** null = requisição sem local de origem. */
  id: number | null;
  nome: string | null;
  qtd: number;
  valor: number;
}

export interface ListarRequisicoesSemLoteParams {
  /** YYYY-MM-DD — sobre DtaSolicitacao. */
  desde?: string;
  /** YYYY-MM-DD — limite superior opcional; nunca passa de hoje, só pode
   *  encurtar a janela (mesma regra de `limiteEAteEfetivoHoje`). */
  ate?: string;
  operadoraId?: number;
  /** `requisicao.IdLocalOrigem`; 0 = requisições sem local de origem. */
  localOrigemId?: number;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só requisições de fonte pagadora com
   *  `IdFontePagadora` nesta lista aparecem. Lista vazia não qualifica nenhuma. */
  fontesConsideradas?: number[];
}

export interface RequisicoesSemLoteMeta {
  pagina: number;
  tamanho: number;
  qtdPaginas: number;
  registros: number;
  /** Soma do valor de TODAS as requisições que casam o filtro, não só a página
   *  atual — é o número que o widget-resumo do Dashboard mostra. */
  valorTotal: number;
  /** Hoje — limite superior da janela, calculado no MySQL a partir de CURDATE().
   *  A réplica do apLIS atrasa ~1 dia, então os dados vão de fato até D-1. */
  limite: string;
  /** Clínicas com guias no recorte SEM o filtro de clínica (para o filtro não
   *  perder as outras opções ao escolher uma), mais guias primeiro. */
  clinicas: ClinicaSemLoteResumo[];
}

export type ListarRequisicoesSemLoteResultado =
  | { requisicoes: RequisicaoSemLotePendencia[]; meta: RequisicoesSemLoteMeta }
  | { erro: { status: number; mensagem: string } };

const cacheRequisicoesSemLote = new Map<string, EntradaCache<ListarRequisicoesSemLoteResultado>>();

function chaveRequisicoesSemLote(params: ListarRequisicoesSemLoteParams): string {
  return `requisicoesSemLote|${params.desde ?? ''}|${params.ate ?? ''}|${params.operadoraId ?? ''}|${params.localOrigemId ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

function normalizarRequisicaoSemLote(linha: mysql.RowDataPacket): RequisicaoSemLotePendencia {
  return {
    idRequisicao: numero(linha.IdRequisicao),
    codRequisicao: texto(linha.CodRequisicao),
    dtaSolicitacao: dataIso(linha.DtaSolicitacao),
    dtaFinalizacao: dataIso(linha.DtaFinalizacao),
    paciente: texto(linha.NomPaciente),
    valor: numero(linha.Valor),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia),
      razaoSocial: texto(linha.RazaoSocial),
    },
    codEvento: inteiroOuNulo(linha.CodEvento),
    eventoLabel: texto(linha.DesEvento),
    localOrigem: { id: inteiroOuNulo(linha.IdLocalOrigem), nome: texto(linha.NomLocalOrigem) },
    qtdTarefas: numero(linha.QtdTarefas),
    qtdTarefasAbertas: numero(linha.QtdTarefasAbertas),
    recebidoFaturamento: texto(linha.DtaRecebidoFaturamento),
  };
}

/** Requisições de convênio sem nenhum lote vinculado, solicitadas até hoje,
 *  paginadas. Mais antiga primeiro — é a que está esperando cobrança há mais
 *  tempo. */
export async function listarRequisicoesSemLote(
  params: ListarRequisicoesSemLoteParams,
): Promise<ListarRequisicoesSemLoteResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;

  const chave = chaveRequisicoesSemLote(params);
  const cacheHit = params.ignorarCache ? null : daCache(cacheRequisicoesSemLote, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarRequisicoesSemLote', async (conn) => {
    const { limite: limiteJanela, ateEfetivo } = await limiteEAteEfetivoHoje(conn, params.ate);

    const condicoes = [
      SQL_SEM_LOTE_WHERE,
      'r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)',
    ];
    const valores: ParametroSql[] = [ateEfetivo];
    if (params.desde) {
      condicoes.push('r.DtaSolicitacao >= ?');
      valores.push(`${params.desde} 00:00:00`);
    }
    if (params.operadoraId !== undefined) {
      condicoes.push('r.IdFontePagadora = ?');
      valores.push(params.operadoraId);
    }
    if (params.fontesConsideradas !== undefined) {
      if (params.fontesConsideradas.length === 0) {
        condicoes.push('1 = 0');
      } else {
        condicoes.push(`r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
        valores.push(...params.fontesConsideradas);
      }
    }
    // Recorte sem o filtro de clínica: universo das opções do filtro.
    const whereRecorte = condicoes.join(' AND ');
    const valoresRecorte = [...valores];
    if (params.localOrigemId === 0) {
      condicoes.push('NULLIF(r.IdLocalOrigem, 0) IS NULL');
    } else if (params.localOrigemId !== undefined) {
      condicoes.push('r.IdLocalOrigem = ?');
      valores.push(params.localOrigemId);
    }
    const where = condicoes.join(' AND ');

    // Mesma troca de subconsulta correlacionada por LEFT JOIN + GROUP BY de
    // listarParticularesPendentes (bdLab/pendenciasParticulares.ts), e pelo mesmo motivo: o total ignora LIMIT.
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.ValorReq), 0) AS ValorTotal
         FROM (
           SELECT r.IdRequisicao, COALESCE(SUM(frp.ValorLiquido), 0) AS ValorReq
             FROM requisicao r
             LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
            WHERE ${where}
            GROUP BY r.IdRequisicao
         ) t`,
      valores,
    );
    const registros = numero(contagem[0]?.n);
    const valorTotal = numero(contagem[0]?.ValorTotal);

    const [linhasClinicas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT t.IdLocalOrigem, lo.NomFantasia, COUNT(*) AS Qtd, COALESCE(SUM(t.ValorReq), 0) AS Valor
         FROM (
           SELECT r.IdRequisicao, NULLIF(r.IdLocalOrigem, 0) AS IdLocalOrigem,
                  COALESCE(SUM(frp.ValorLiquido), 0) AS ValorReq
             FROM requisicao r
             LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
            WHERE ${whereRecorte}
            GROUP BY r.IdRequisicao, NULLIF(r.IdLocalOrigem, 0)
         ) t
         LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = t.IdLocalOrigem
        GROUP BY t.IdLocalOrigem, lo.NomFantasia
        ORDER BY Qtd DESC, lo.NomFantasia ASC`,
      valoresRecorte,
    );

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, r.CodRequisicao,
              DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
              DATE_FORMAT(r.DtaFinalizacao, '%Y-%m-%d') AS DtaFinalizacao,
              p.NomPaciente, r.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              r.CodEvento, ev.DesEvento,
              NULLIF(r.IdLocalOrigem, 0) AS IdLocalOrigem, lo.NomFantasia AS NomLocalOrigem,
              COALESCE((SELECT SUM(frp.ValorLiquido) FROM fatrequisicaoprocedimento frp
                         WHERE frp.IdRequisicao = r.IdRequisicao), 0) AS Valor,
              ${SQL_QTD_TAREFAS}
         FROM requisicao r
         LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
         LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
         LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
        WHERE ${where}
        ORDER BY r.DtaSolicitacao ASC, r.IdRequisicao ASC
        LIMIT ${limite} OFFSET ${deslocamento}`,
      valores,
    );

    return {
      requisicoes: linhas.map(normalizarRequisicaoSemLote),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        valorTotal,
        limite: limiteJanela,
        clinicas: linhasClinicas.map((linha) => ({
          id: inteiroOuNulo(linha.IdLocalOrigem),
          nome: texto(linha.NomFantasia),
          qtd: numero(linha.Qtd),
          valor: numero(linha.Valor),
        })),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheRequisicoesSemLote, chave, resultado);
    return resultado;
  });
}
