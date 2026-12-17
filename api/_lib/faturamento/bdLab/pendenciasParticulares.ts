// api/_lib/faturamento/bdLab/pendenciasParticulares.ts
// Pendências do Contas a Receber → Particulares: requisições da fonte pagadora
// PARTICULAR sem NF emitida.

import mysql from 'mysql2/promise';
import {
  EVENTOS_NAO_COBRAVEIS_PARTICULAR,
  ID_FONTE_PAGADORA_PARTICULAR,
} from '../../../../src/modules/faturamento/utils/regrasCobranca.js';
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
import {
  limiteEAteEfetivoHoje,
  type NaoFaturaveisResumo,
  resumoNaoFaturaveis,
  SQL_QTD_TAREFAS,
} from './pendencias.js';
import { sqlEventoCobravel, STATUS_LOTE_CANCELADO, TAMANHO_PADRAO } from './sql.js';

// ============================================================================
// PENDÊNCIAS — PARTICULARES (aba Contas a Receber → Pendências → Particulares)
// ============================================================================
// Espelha a subtab "recebido" da planilha do setor (issue 08 do feedback, regra
// revista pela issue 19): requisições da fonte pagadora PARTICULAR sem NF
// emitida. Diferente de `listarLotesPendentes` (bdLab/pendencias.ts), a unidade aqui é a
// REQUISIÇÃO, não o lote — a maioria dos particulares nunca chega a entrar num
// `fatlote` (pagamento é direto no balcão), então esperar por um lote sem IdRPS
// deixaria de fora justamente o caso mais comum.
//
// Sem exigência de laudo liberado (issue 19): a NF do particular precisa ser
// emitida no momento do PAGAMENTO, que acontece antes do laudo — exigir laudo
// liberado escondia particulares que já deveriam ter NF emitida. A lista conta
// da data de registro da requisição (`DtaSolicitacao`) até hoje — o operador
// acompanha o mês corrente, que é quando a NF do particular precisa sair.
//
// Fonte pagadora: só 1102 (PARTICULAR, ativa). A 101 é a mesma razão social mas
// está INATIVA no apLIS (fatinstituicao.Inativo = 1) — confirmado no banco real,
// não é erro de digitação, são dois IDs legítimos; a regra do grilling fixou 1102.
// (ID_FONTE_PAGADORA_PARTICULAR fica em src/modules/faturamento/utils/regrasCobranca.ts.)

export interface RequisicaoParticularPendencia {
  idRequisicao: number;
  codRequisicao: string | null;
  dtaSolicitacao: string | null;
  dtaFinalizacao: string | null;
  paciente: string | null;
  valor: number;
  codEvento: number;
  eventoLabel: string | null;
  /** Lote do apLIS, quando a requisição chegou a entrar num — a maioria não entra. */
  idLote: number | null;
  /** "Clínica": Local de Origem da requisição (`requisicao.IdLocalOrigem` →
   *  `fatinstituicao.NomFantasia`). Não é a fonte pagadora, que é sempre 1102. */
  localOrigem: { id: number | null; nome: string | null };
  /** Local de origem marcado como "não emite NF" (`idsClinicasSemNf`). Só vem
   *  `true` com `incluirSemNf`; sem ele essas requisições nem aparecem. */
  clinicaSemNf: boolean;
  qtdTarefas: number;
  qtdTarefasAbertas: number;
  /** 'YYYY-MM-DD HH:MM' da primeira tarefa "Recebido no Faturamento"; nulo sem ela. */
  recebidoFaturamento: string | null;
}

export interface ListarParticularesPendentesParams {
  /** YYYY-MM-DD — sobre DtaSolicitacao. */
  desde?: string;
  /** YYYY-MM-DD — limite superior opcional; nunca passa de hoje, só pode
   *  encurtar a janela (ver `limiteEAteEfetivoHoje`). */
  ate?: string;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** `IdInstituicao` dos locais de origem que não emitem NF (tabela
   *  `clinicas_sem_nf` no Supabase, ver clinicasSemNf.ts). */
  idsClinicasSemNf?: number[];
  /** Sem ele, as requisições de `idsClinicasSemNf` saem da lista e do total. */
  incluirSemNf?: boolean;
}

export interface ParticularesPendentesMeta {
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
  /** Requisições não faturáveis no mesmo recorte, fora de `valorTotal`. */
  naoFaturaveis: NaoFaturaveisResumo;
}

export type ListarParticularesPendentesResultado =
  | { requisicoes: RequisicaoParticularPendencia[]; meta: ParticularesPendentesMeta }
  | { erro: { status: number; mensagem: string } };

const cacheParticularesPendentes = new Map<string, EntradaCache<ListarParticularesPendentesResultado>>();

function chaveParticularesPendentes(params: ListarParticularesPendentesParams): string {
  return `particularesPendentes|${params.desde ?? ''}|${params.ate ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${(params.idsClinicasSemNf ?? []).join('.')}|${params.incluirSemNf ? 1 : 0}`;
}

// Na lista de Particulares o 1040 ("Requisição para pagamento no particular") é
// COBRÁVEL: o corte dele foi pensado para o convênio (a guia não vai para o lote
// do convênio porque o paciente paga), mas com fonte pagadora 1102 é exatamente a
// requisição que precisa de NF. Conferido com a planilha do faturamento
// (10/12/2026): 7 das 10 particulares sem NF de novembro estavam no 1040 e caíam
// no resumo `naoFaturaveis` em vez da lista.
const SQL_EVENTO_COBRAVEL_PARTICULAR = sqlEventoCobravel('r', EVENTOS_NAO_COBRAVEIS_PARTICULAR);

const SQL_EVENTO_NAO_COBRAVEL_PARTICULAR = `r.CodEvento IN (${EVENTOS_NAO_COBRAVEIS_PARTICULAR.join(', ')})`;

// O particular recebe NF por REQUISIÇÃO (`fatrpsrequisicao`), nunca pelo lote:
// `fatlote.IdRPS` vem nulo em todos os lotes de particular (conferido em
// 03/12/2026). Por isso quem decide "já tem NF" é o `NOT EXISTS` abaixo, e o
// status do lote não entra na regra, com uma exceção: lote Cancelado (5), que
// não vira cobrança.
//
// Até 03/12/2026 a regra exigia lote em `STATUS_PENDENCIA`, o que tirava os
// lotes 4 Recebido: a premissa (agosto) era "lote Recebido sem IdRPS = NF
// emitida fora do apLIS". Mas os lotes de particular passam normalmente para
// Recebido, e ~95% das requisições deles têm RPS individual; as que não têm
// são pendência real (caso confirmado pelo faturamento: lotes 7111 e 7331,
// out/2026). O histórico antigo (2020–2025) sem RPS também volta, por decisão
// do usuário.
//
// O `NOT EXISTS` procura a NF-e da própria requisição —
// `rps.DataCancelamento IS NULL` porque um RPS cancelado não é "já cobrado", e
// `rps.NFeNumero IS NOT NULL` porque RPS sem número de NF-e é nota que a
// prefeitura rejeitou (ex. E232, PNFe0006) ou que ainda não foi processada: o
// faturamento precisa reemitir. Até 10/12/2026 bastava existir o RPS, o que
// escondia esses casos (planilha do faturamento, nov/2026: requisições
// 0040002952006 e 0040002956004). No banco, `NFeNumero` nunca vem vazio nem '0'.
//
// Não há exigência de laudo liberado (issue 19), só o corte dos status
// não faturáveis (`EVENTOS_NAO_COBRAVEIS_PARTICULAR`: todos menos o 1040), aplicado em `listarParticularesPendentes`.
//
// Dividida em base + corte de status para o resumo `naoFaturaveis` contar as
// requisições não faturáveis com o MESMO recorte da lista.
const SQL_PARTICULARES_BASE_WHERE = `
  r.IdFontePagadora = ${ID_FONTE_PAGADORA_PARTICULAR}
  AND (r.Lote IS NULL OR l.IdLote IS NULL OR (l.IdRPS IS NULL AND l.Status <> ${STATUS_LOTE_CANCELADO}))
  AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)
  AND NOT EXISTS (
    SELECT 1 FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
    WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
      AND rps.NFeNumero IS NOT NULL
  )`;

function normalizarParticularPendencia(
  linha: mysql.RowDataPacket,
  idsClinicasSemNf: number[],
): RequisicaoParticularPendencia {
  const idLocalOrigem = inteiroOuNulo(linha.IdLocalOrigem);
  return {
    idRequisicao: numero(linha.IdRequisicao),
    codRequisicao: texto(linha.CodRequisicao),
    dtaSolicitacao: dataIso(linha.DtaSolicitacao),
    dtaFinalizacao: dataIso(linha.DtaFinalizacao),
    paciente: texto(linha.NomPaciente),
    valor: numero(linha.Valor),
    codEvento: numero(linha.CodEvento),
    eventoLabel: texto(linha.DesEvento),
    idLote: inteiroOuNulo(linha.Lote),
    localOrigem: { id: idLocalOrigem, nome: texto(linha.NomLocalOrigem) },
    clinicaSemNf: idLocalOrigem !== null && idsClinicasSemNf.includes(idLocalOrigem),
    qtdTarefas: numero(linha.QtdTarefas),
    qtdTarefasAbertas: numero(linha.QtdTarefasAbertas),
    recebidoFaturamento: texto(linha.DtaRecebidoFaturamento),
  };
}

/** Requisições particulares sem NF, solicitadas até hoje, paginadas. Mais antiga
 *  primeiro — é a que está esperando cobrança há mais tempo. */
export async function listarParticularesPendentes(
  params: ListarParticularesPendentesParams,
): Promise<ListarParticularesPendentesResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;

  const chave = chaveParticularesPendentes(params);
  const cacheHit = params.ignorarCache ? null : daCache(cacheParticularesPendentes, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarParticularesPendentes', async (conn) => {
    const { limite: limiteJanela, ateEfetivo } = await limiteEAteEfetivoHoje(conn, params.ate);

    const condicoes = [
      SQL_PARTICULARES_BASE_WHERE,
      'r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)',
    ];
    const valores: ParametroSql[] = [ateEfetivo];
    if (params.desde) {
      condicoes.push('r.DtaSolicitacao >= ?');
      valores.push(`${params.desde} 00:00:00`);
    }
    // Requisição sem local de origem não é de clínica sem NF: continua na lista.
    const idsClinicasSemNf = params.idsClinicasSemNf ?? [];
    if (!params.incluirSemNf && idsClinicasSemNf.length > 0) {
      condicoes.push(
        `(r.IdLocalOrigem IS NULL OR r.IdLocalOrigem NOT IN (${idsClinicasSemNf.map(() => '?').join(', ')}))`,
      );
      valores.push(...idsClinicasSemNf);
    }
    const whereRecorte = condicoes.join(' AND ');
    const where = `${whereRecorte} AND ${SQL_EVENTO_COBRAVEL_PARTICULAR}`;

    // Mesma troca de subconsulta correlacionada por LEFT JOIN + GROUP BY de
    // listarLotesPendentes (bdLab/pendencias.ts), e pelo mesmo motivo: o total ignora LIMIT.
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.ValorReq), 0) AS ValorTotal
         FROM (
           SELECT r.IdRequisicao, COALESCE(SUM(frp.ValorLiquido), 0) AS ValorReq
             FROM requisicao r
             LEFT JOIN fatlote l ON l.IdLote = r.Lote
             LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
            WHERE ${where}
            GROUP BY r.IdRequisicao
         ) t`,
      valores,
    );
    const registros = numero(contagem[0]?.n);
    const valorTotal = numero(contagem[0]?.ValorTotal);

    const [linhasNaoFaturaveis] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.CodEvento, ev.DesEvento,
              COUNT(DISTINCT r.IdRequisicao) AS Qtd, COALESCE(SUM(frp.ValorLiquido), 0) AS Valor
         FROM requisicao r
         LEFT JOIN fatlote l ON l.IdLote = r.Lote
         JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
         LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
        WHERE ${whereRecorte} AND ${SQL_EVENTO_NAO_COBRAVEL_PARTICULAR}
        GROUP BY r.CodEvento, ev.DesEvento
        ORDER BY Valor DESC`,
      valores,
    );

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, r.CodRequisicao,
              DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
              DATE_FORMAT(r.DtaFinalizacao, '%Y-%m-%d') AS DtaFinalizacao,
              p.NomPaciente, r.CodEvento, ev.DesEvento, r.Lote,
              r.IdLocalOrigem, lo.NomFantasia AS NomLocalOrigem,
              COALESCE((SELECT SUM(frp.ValorLiquido) FROM fatrequisicaoprocedimento frp
                         WHERE frp.IdRequisicao = r.IdRequisicao), 0) AS Valor,
              ${SQL_QTD_TAREFAS}
         FROM requisicao r
         LEFT JOIN fatlote l ON l.IdLote = r.Lote
         LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
         LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
         LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
        WHERE ${where}
        ORDER BY r.DtaSolicitacao ASC, r.IdRequisicao ASC
        LIMIT ${limite} OFFSET ${deslocamento}`,
      valores,
    );

    return {
      requisicoes: linhas.map((linha) => normalizarParticularPendencia(linha, idsClinicasSemNf)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        valorTotal,
        limite: limiteJanela,
        naoFaturaveis: resumoNaoFaturaveis(linhasNaoFaturaveis),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheParticularesPendentes, chave, resultado);
    return resultado;
  });
}
