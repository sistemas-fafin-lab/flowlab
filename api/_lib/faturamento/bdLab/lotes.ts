// api/_lib/faturamento/bdLab/lotes.ts
// Lotes da aba Faturamento → Faturas: a listagem, o detalhe (requisições e
// procedimentos de um ou de vários lotes), os lotes fechados da prévia do
// "Atualizar do apLIS", as fontes pagadoras, os locais de origem e as cobranças
// com testes do Controle de Custos. As peculiaridades do banco (DECIMAL como
// string, datas formatadas pelo MySQL, atraso do backup) estão no cabeçalho de
// ./conexao.ts.

import mysql from 'mysql2/promise';
import { cobrancasComTestes } from '../cobrancasTestesAplis.js';
import type {
  CobrancaAplis,
  LinhaCobranca,
  LinhaTesteExame,
  VinculoCobrancaExame,
} from '../cobrancasTestesAplis.js';
import {
  comConexao,
  daCache,
  dadoAte,
  dataIso,
  doCache,
  inteiroOuNulo,
  numero,
  texto,
  TTL_PADRAO,
  type EntradaCache,
  type ParametroSql,
} from './conexao.js';
import {
  calcularPendenciaProcedimento,
  chaveGlosaDemonstrativo,
  glosasDoDemonstrativo,
  procedimentoTemGlosa,
  resolverCodigoGlosa,
  type GlosaDemonstrativo,
  type GlosaResolvida,
} from './glosa.js';
import {
  escaparLike,
  filtroEventoFatur,
  like,
  MAX_BUSCA,
  SQL_RESUMO_EVENTO_FATUR,
  STLOT_LABELS,
  TAMANHO_PADRAO,
} from './sql.js';
import {
  eventosFaturamento,
  statusFaturamentoResumo,
  type StatusFaturamentoResumo,
} from './statusFaturamento.js';

export const MAX_TAMANHO = 200;
/** Teto de lotes por título — compartilhado entre a criação (titulo-criar) e a
 *  revalidação ao vivo do envio (titulo-lotes-envio), que nunca recebe mais
 *  lotes do que um título pode ter tido na criação. */
export const MAX_LOTES_TITULO = 50;

export interface LoteFaturamento {
  idLote: number;
  status: number;
  statusLabel: string;
  /** ISO YYYY-MM-DD — formatado no MySQL, ver nota de fuso no topo. */
  dtaCriacao: string | null;
  dtaFechamento: string | null;
  dtaEnvio: string | null;
  dtaCancelamento: string | null;
  protocolo: string | null;
  /** `protocolo` não vazio e repetido em outro lote, excluindo protocolo em
   *  formato de data (ver `protocoloEhData`) — issue 10 do feedback. */
  protocoloDuplicado: boolean;
  /** Em quantos lotes este protocolo aparece; null quando não duplicado. */
  protocoloDuplicadoContagem: number | null;
  /** `IdLote` dos OUTROS lotes com o mesmo protocolo (exclui o próprio); null
   *  quando não duplicado — issue 13 do feedback. */
  protocoloDuplicadoLotes: number[] | null;
  nfeNumero: string | null;
  nfeCodigoVerificacao: string | null;
  numeroRPS: number | null;
  dtaVencimento: string | null;
  prestador: string | null;
  valor: number;
  qtdRequisicoes: number;
  fontePagadora: {
    /** `fatinstituicao.IdInstituicao` — vira `operadoras.aplis_id` no título. */
    id: number | null;
    nome: string | null;
    razaoSocial: string | null;
    cpfCnpj: string | null;
  };
  /** Resumo do "Status Faturamento" (`eventofatur`, por REQUISIÇÃO — não confundir
   *  com `status`/`statusLabel`, que é o STLOT do LOTE) das requisições do lote,
   *  mais frequente primeiro. Mesma forma de `LotePendencia.statusFaturamento`. */
  statusFaturamento: StatusFaturamentoResumo[];
}

/** Fonte pagadora do apLIS, espelhada em `operadoras`. */
export interface FontePagadora {
  id: number;
  nome: string | null;
  razaoSocial: string | null;
  cpfCnpj: string | null;
}

export type FontesPagadorasResultado =
  | { fontes: FontePagadora[] }
  | { erro: { status: number; mensagem: string } };

export interface ProcedimentoRequisicao {
  codigo: string | null;
  descricao: string | null;
  quantidade: number;
  valorUnitario: number;
  valor: number;
  numGuia: string | null;
  motivoGlosa: string | null;
  /** Descrição do catálogo `fatmotivoglosa` (via `IdMotivoGlosa`) — `motivoGlosa` às
   *  vezes vem só com o código numérico (ex.: "1001"), sem texto nenhum; isto dá o
   *  texto completo pra exibir em tooltip mesmo nesses casos. */
  motivoGlosaDescricao: string | null;
  /** Glosa do procedimento com o código resolvido (ver `resolverCodigoGlosa`), ou
   *  null quando não há glosa de fato (ver `procedimentoTemGlosa`). */
  glosa: GlosaResolvida | null;
  /** `fatrequisicaoprocedimento.ValorRecebido` — 0 quando glosado integralmente. */
  valorRecebido: number;
  dtaRecebido: string | null;
  /** `valorRecebido < valor` — inclui glosa integral (valorRecebido = 0). */
  pendente: boolean;
  /** `valor - valorRecebido`, nunca negativo; 0 quando não pendente. */
  valorPendente: number;
}

export interface RequisicaoLote {
  idRequisicao: number;
  codRequisicao: string | null;
  dtaSolicitacao: string | null;
  dtaFinalizacao: string | null;
  numGuiaConvenio: string | null;
  paciente: string | null;
  valor: number;
  procedimentos: ProcedimentoRequisicao[];
  /** `requisicao.CodEventoFatur` — sinal auxiliar (tabela `eventofatur`; 5 = RECEBIDO,
   *  6 = GLOSADO ainda SEM RECURSO), alinhado à planilha do setor. */
  codEventoFatur: number | null;
  eventoFaturLabel: string | null;
  /** Algum procedimento com `pendente = true`. */
  pendente: boolean;
  /** Soma do `valorPendente` dos procedimentos. */
  valorPendente: number;
}

export interface LotesMeta {
  pagina: number;
  tamanho: number;
  qtdPaginas: number;
  registros: number;
  /** Data do lote mais recente que existe no backup — mede o atraso da réplica. */
  dadoAte: string | null;
  /** Só quando somenteSemTitulo=1: quantos lotes desta página foram ocultados por
   *  já ter título. `registros`/`qtdPaginas` continuam contando SEM esse filtro. */
  filtrados?: number;
  /** Só quando somenteSemTitulo=1 e a busca é um número de lote que já está num
   *  título: o modal avisa em vez de o lote simplesmente não aparecer. */
  loteBuscadoComTitulo?: { idLote: number; tituloNumero: string | null } | null;
}

export interface ListarLotesParams {
  periodoIni?: string;
  periodoFim?: string;
  idLote?: number;
  /** Vários lotes de uma vez, pelo IdLote do apLIS. Usado pela criação de título,
   *  que precisa do snapshot de N lotes sem abrir N conexões. Ignora o período. */
  idsLote?: number[];
  statusLote?: number;
  pagina?: number;
  tamanho?: number;
  /** Termo de busca textual: procura em paciente, fonte pagadora, código da requisição,
   *  número da guia e IdLote. Ignora acentuação e maiúsculas/minúsculas. */
  busca?: string;
  /** Ignora o cache em memória e o regrava. É o que o botão "Atualizar" da tela usa —
   *  sem isto ele devolveria a mesma resposta durante os 3 min de TTL. */
  ignorarCache?: boolean;
  /** Só lotes com protocolo duplicado (ver `LoteFaturamento.protocoloDuplicado`).
   *  Filtro de tela, sem efeito em bloqueio de operação. */
  somenteProtocoloDuplicado?: boolean;
  /** Calcula `protocoloDuplicado`/`protocoloDuplicadoContagem` de cada lote (custa
   *  uma agregação sobre TODA a fatlote — ver `protocolosDuplicados`). Opt-in: a
   *  aba Faturas liga; a criação de título (que só lê idLote/status/valor/guias)
   *  não precisa pagar esse full scan a cada snapshot. Ligado automaticamente
   *  quando `somenteProtocoloDuplicado` é usado, senão o filtro não teria o que
   *  filtrar. */
  comProtocoloDuplicado?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só lotes de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhum lote. Resolvida pelo
   *  handler a partir de `operadoras.is_considerada_meta` (Supabase). */
  fontesConsideradas?: number[];
  /** Filtro exato por convênio (issue 02 — filtro estruturado + deep-link da aba
   *  Envios): só lotes com este `IdFontePagadora`. Diferente de `busca`, que casa
   *  por texto aproximado no nome/razão social. Combina em AND com
   *  `fontesConsideradas` — um convênio fora da whitelist de meta continua sem
   *  aparecer aqui mesmo filtrando por ele explicitamente. */
  idFontePagadora?: number;
  /** "Status Faturamento" do apLIS (`eventofatur.CodEvento`): só lotes com ao menos
   *  uma requisição (`requisicao.CodEventoFatur`) nesse status. O status é POR
   *  REQUISIÇÃO e um lote mistura vários, por isso "ao menos uma". */
  codEventoFatur?: number;
}

// Discriminado pela PRESENÇA de `erro` (idiom de recepcaoAgendamento.ts): o tsconfig
// da api roda com strict:false e sem strictNullChecks o TS não estreita união por
// discriminante booleano — `in` estreita.
// `erro.status` é 502 quando o banco está inalcançável: a falha não é do cliente.
export type ListarLotesResultado =
  | { lotes: LoteFaturamento[]; meta: LotesMeta }
  | { erro: { status: number; mensagem: string } };

export type DetalharLoteResultado =
  | { requisicoes: RequisicaoLote[] }
  | { erro: { status: number; mensagem: string } };

// Faixa de ano aceita para um protocolo em formato de data — larga o bastante para
// cobrir o histórico da fatlote (achado das pendências: lotes desde dez/2020) sem
// deixar passar lixo óbvio como "00002026" teria se só checássemos dia/mês.
const ANO_MINIMO_PROTOCOLO_DATA = 1900;
const ANO_MAXIMO_PROTOCOLO_DATA = 2099;

/**
 * Protocolo em formato de data válida: 8 dígitos `DDMMYYYY` que formam uma data de
 * calendário real (dia 01–31, mês 01–12, ano plausível — E o dia tem que existir
 * naquele mês, tipo 31/04 não vale). AMHP-DF e Medigest usam esse formato
 * legitimamente compartilhado entre lotes (issue 10 do feedback) — protocolos assim
 * NUNCA contam como duplicidade, mesmo repetidos entre vários lotes ou operadoras.
 *
 * A validação de calendário (via `Date`, não só faixa numérica) importa: sem ela um
 * protocolo realmente duplicado que por coincidência caísse numa "data" inexistente
 * (ex.: 31042026) escaparia da marcação — a faixa dia<=31/mês<=12 sozinha aceitaria.
 */
export function protocoloEhData(protocolo: string): boolean {
  if (!/^\d{8}$/.test(protocolo)) return false;
  const dia = Number(protocolo.slice(0, 2));
  const mes = Number(protocolo.slice(2, 4));
  const ano = Number(protocolo.slice(4, 8));
  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return false;
  if (ano < ANO_MINIMO_PROTOCOLO_DATA || ano > ANO_MAXIMO_PROTOCOLO_DATA) return false;
  const data = new Date(ano, mes - 1, dia);
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
}

const cacheLotes = new Map<string, EntradaCache<ListarLotesResultado>>();
const cacheDetalhe = new Map<string, EntradaCache<DetalharLoteResultado>>();
function chaveListar(params: ListarLotesParams): string {
  return `lotes|${params.periodoIni ?? ''}|${params.periodoFim ?? ''}|${params.idLote ?? ''}|${(params.idsLote ?? []).join('.')}|${params.statusLote ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${params.somenteProtocoloDuplicado ? 1 : 0}|${params.comProtocoloDuplicado ? 1 : 0}|${(params.fontesConsideradas ?? []).join('.')}|${params.idFontePagadora ?? ''}|${params.codEventoFatur ?? ''}`;
}

// Protocolos duplicados são propriedade GLOBAL do lote, não do período filtrado:
// dois lotes podem compartilhar protocolo em janelas de tempo bem distantes (achado
// real: protocolo 760054 repetido entre ASSEFAZ e Medigest em dez/2024, fora de
// qualquer janela de 12 meses). Por isso a contagem roda sobre TODA a fatlote, numa
// única agregação (GROUP BY) em vez de subconsulta correlacionada por linha — cache
// à parte da listagem, mesmo TTL, para não pagar esse full scan a cada combinação de
// filtro/página.
let cacheProtocolosDuplicados: { mapa: Map<string, number[]>; ts: number } | null = null;

/** Protocolo (já trimado — ver TRIM no SELECT, mesmo tratamento de `texto()`) →
 *  quantos lotes o compartilham, só para os que NÃO são formato de data (ver
 *  `protocoloEhData`) e aparecem em mais de um lote.
 *
 *  `ignorarCache` fura o TTL deste mapa — usado pelo botão "Atualizar" da aba
 *  Faturas (mesmo `ignorarCache` da listagem em si), não pela criação de título:
 *  essa já força `ignorarCache` na LISTAGEM por outro motivo (snapshot do título
 *  tem que ser o estado atual dos lotes) mas nunca lê `protocoloDuplicado`, então
 *  nem chama esta função — ver `comProtocoloDuplicado` em `listarLotes`. */
async function protocolosDuplicados(
  conn: mysql.Connection,
  ignorarCache: boolean,
): Promise<Map<string, number[]>> {
  if (!ignorarCache && cacheProtocolosDuplicados
      && Date.now() - cacheProtocolosDuplicados.ts <= TTL_PADRAO) {
    return cacheProtocolosDuplicados.mapa;
  }
  // TRIM no GROUP BY: sem isso, um protocolo com espaço a mais gravado por engano
  // ("760054" vs " 760054") formaria um grupo à parte da contagem, e o filtro
  // `TRIM(l.Protocolo) IN (...)` de filtroLotes (que usa esta mesma lista) deixaria
  // de bater com o valor cru da coluna.
  //
  // GROUP_CONCAT trunca em 1024 bytes por padrão (group_concat_max_len) — um
  // protocolo com dezenas de lotes no grupo cortaria a lista e faria o próprio
  // IdLote sobrar como "duplicado com" ele mesmo, além de subcontar. A sessão do
  // pool não tem esse limite elevado em nenhum outro lugar, então garante aqui.
  await conn.execute('SET SESSION group_concat_max_len = 1000000');
  // GROUP_CONCAT traz os IdLote do grupo — issue 13 do feedback: o badge de
  // duplicidade precisa apontar QUAIS lotes, não só quantos.
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT TRIM(Protocolo) AS Protocolo,
            GROUP_CONCAT(IdLote ORDER BY IdLote) AS Lotes
       FROM fatlote
      WHERE Protocolo IS NOT NULL AND TRIM(Protocolo) <> ''
      GROUP BY TRIM(Protocolo)
     HAVING COUNT(*) > 1`,
    [],
  );
  const mapa = new Map<string, number[]>();
  for (const linha of linhas) {
    const protocolo = texto(linha.Protocolo);
    if (!protocolo || protocoloEhData(protocolo)) continue;
    const lotes = texto(linha.Lotes)?.split(',').map((n) => Number(n)) ?? [];
    mapa.set(protocolo, lotes);
  }
  cacheProtocolosDuplicados = { mapa, ts: Date.now() };
  return mapa;
}

/** A busca é um número de lote? Só dígitos, 4 ou mais (os lotes atuais têm 4;
 *  com menos, "65" digitado no meio do caminho puxaria o lote 65 de 2020). O
 *  número entra interpolado no ORDER BY, então o regex é a validação. */
export function idLoteDaBusca(busca: string | undefined): number | null {
  const termo = busca?.trim() ?? '';
  return /^\d{4,9}$/.test(termo) ? Number(termo) : null;
}

/** Ordem da listagem. Com busca por número de lote, o lote exato vem primeiro,
 *  depois os que COMEÇAM com os dígitos e só então o resto (que casou por guia,
 *  requisição ou paciente) — antes era só por data, e buscar "6700" trazia 35
 *  lotes com o 6700 na 33ª posição. */
function ordemLotes(params: ListarLotesParams): string {
  const id = idLoteDaBusca(params.busca);
  const porData = 'l.DtaCriacao DESC, l.IdLote DESC';
  if (id === null) return porData;
  return `(l.IdLote = ${id}) DESC, (CAST(l.IdLote AS CHAR) LIKE '${id}%') DESC, ${porData}`;
}

/**
 * Cláusula WHERE + parâmetros comuns à listagem e à contagem.
 * `periodoFim` é inclusivo: `< periodoFim + 1 dia` pega o dia inteiro sem depender de
 * como o DATETIME guarda a hora.
 */
function filtroLotes(
  params: ListarLotesParams,
  protocolosDuplicadosList: string[],
): { where: string; valores: ParametroSql[] } {
  const condicoes: string[] = [];
  const valores: ParametroSql[] = [];

  if (params.idsLote !== undefined && params.idsLote.length > 0) {
    // Math.trunc porque estes entram como bind mas alimentam um IN construído aqui.
    const ids = params.idsLote.map((n) => Math.trunc(n));
    condicoes.push(`l.IdLote IN (${ids.map(() => '?').join(', ')})`);
    valores.push(...ids);
  } else if (params.idLote !== undefined) {
    condicoes.push('l.IdLote = ?');
    valores.push(params.idLote);
  } else {
    // Busca por número de lote acha o lote exato mesmo fora do período: quem
    // digita o número sabe qual lote quer, e o período padrão (mês corrente)
    // escondia lotes do mês anterior — no lugar deles vinham lotes do período
    // que só casavam por guia/requisição.
    const idExato = idLoteDaBusca(params.busca);
    condicoes.push(
      `((l.DtaCriacao >= ? AND l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY))${idExato !== null ? ' OR l.IdLote = ?' : ''})`,
    );
    valores.push(`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`);
    if (idExato !== null) valores.push(idExato);
  }
  if (params.statusLote !== undefined) {
    condicoes.push('l.Status = ?');
    valores.push(params.statusLote);
  }
  if (params.idFontePagadora !== undefined) {
    condicoes.push('l.IdFontePagadora = ?');
    valores.push(params.idFontePagadora);
  }
  if (params.codEventoFatur !== undefined) {
    condicoes.push(filtroEventoFatur());
    valores.push(params.codEventoFatur);
  }
  if (params.fontesConsideradas !== undefined) {
    // Lista vazia = nenhuma fonte pagadora está na whitelist agora: `1 = 0` em vez
    // de um `IN ()` vazio, que o mysql2 não aceita como SQL válido.
    if (params.fontesConsideradas.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`l.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
      valores.push(...params.fontesConsideradas);
    }
  }
  if (params.somenteProtocoloDuplicado) {
    // Lista vazia = nenhum protocolo duplicado existe agora: `1 = 0` em vez de um
    // `IN ()` vazio, que o mysql2 não aceita como SQL válido.
    if (protocolosDuplicadosList.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`TRIM(l.Protocolo) IN (${protocolosDuplicadosList.map(() => '?').join(', ')})`);
      valores.push(...protocolosDuplicadosList);
    }
  }
  if (params.busca !== undefined && params.busca.trim() !== '') {
    const termo = escaparLike(params.busca.trim().slice(0, MAX_BUSCA));
    const likeBusca: string[] = [];
    const adiciona = (sql: string): void => {
      likeBusca.push(sql);
      valores.push(termo);
    };

    // Lote e fonte pagadora — a fonte usa EXISTS para funcionar também na COUNT(*), que
    // não tem os LEFT JOINs da listagem.
    adiciona(like('CAST(l.IdLote AS CHAR)'));
    adiciona(`EXISTS (SELECT 1 FROM fatinstituicao fp
                       WHERE fp.IdInstituicao = l.IdFontePagadora AND ${like('fp.NomFantasia')})`);
    adiciona(`EXISTS (SELECT 1 FROM fatinstituicao fp
                       WHERE fp.IdInstituicao = l.IdFontePagadora AND ${like('fp.RazaoSocial')})`);
    // Paciente, código da requisição e guia — todos entram pelo índice de requisicao.Lote,
    // então o LIKE com curinga à esquerda só varre as requisições daquele lote.
    adiciona(`EXISTS (SELECT 1 FROM requisicao r
                       WHERE r.Lote = l.IdLote AND ${like('r.CodRequisicao')})`);
    adiciona(`EXISTS (SELECT 1 FROM requisicao r
                       WHERE r.Lote = l.IdLote AND ${like('r.NumGuiaConvenio')})`);
    adiciona(`EXISTS (SELECT 1 FROM requisicao r
                       JOIN paciente p ON p.CodPaciente = r.CodPaciente
                       WHERE r.Lote = l.IdLote AND ${like('p.NomPaciente')})`);
    adiciona(`EXISTS (SELECT 1 FROM requisicao r
                       JOIN fatrequisicaoautorizacao fra ON fra.IdRequisicao = r.IdRequisicao
                       WHERE r.Lote = l.IdLote AND ${like('fra.NumGuia')})`);
    condicoes.push(`(${likeBusca.join(' OR ')})`);
  }
  return { where: condicoes.join(' AND '), valores };
}

// Valor e contagem de requisições vêm por subconsulta correlacionada, não por JOIN +
// GROUP BY: agrupar o cabeçalho junto de fatrequisicaoprocedimento multiplicaria as
// linhas do LEFT JOIN de fatrps e distorceria as somas. `requisicao.Lote` é indexado,
// e a página de 200 em janela de 12 meses mediu 635ms.
//
// A contagem só considera requisição que tenha procedimento cobrado — é exatamente o
// que detalharLote devolve, então o número da coluna sempre bate com o que aparece ao
// expandir a linha. Existem requisições no lote sem nenhuma linha em
// fatrequisicaoprocedimento (2 em 4.598 em julho/2026); elas valem R$ 0 na cobrança, e
// contá-las faria o lote 6193 anunciar "1 requisição" e abrir vazio.
const SQL_LISTA = `
  SELECT (SELECT COUNT(*) FROM fatlote l WHERE %WHERE%) AS TotalRegistros,
         l.IdLote, l.Status, l.IdFontePagadora,
         DATE_FORMAT(l.DtaCriacao,      '%Y-%m-%d') AS DtaCriacao,
         DATE_FORMAT(l.DtaFechamento,   '%Y-%m-%d') AS DtaFechamento,
         DATE_FORMAT(l.DtaEnvio,        '%Y-%m-%d') AS DtaEnvio,
         DATE_FORMAT(l.DtaCancelamento, '%Y-%m-%d') AS DtaCancelamento,
         l.Protocolo,
         fp.NomFantasia, fp.RazaoSocial, fp.CNPJ, fp.Particular,
         lab.RazaoSocial AS Prestador,
         rps.NumeroRPS, rps.NFeNumero, rps.NFeCodigoVerificacao,
         DATE_FORMAT(rps.DataVencimento, '%Y-%m-%d') AS DataVencimento,
         (SELECT COUNT(*) FROM requisicao r
           WHERE r.Lote = l.IdLote
             AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f
                          WHERE f.IdRequisicao = r.IdRequisicao)) AS QtdRequisicoes,
         (SELECT COALESCE(SUM(frp.ValorLiquido), 0)
            FROM requisicao r
            JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
           WHERE r.Lote = l.IdLote) AS Valor,
         ${SQL_RESUMO_EVENTO_FATUR} AS StatusFaturamentoResumoBruto
    FROM fatlote l
    LEFT JOIN fatinstituicao fp  ON fp.IdInstituicao  = l.IdFontePagadora
    LEFT JOIN fatinstituicao lab ON lab.IdInstituicao = l.IdLaboratorio
    LEFT JOIN fatrps rps         ON rps.IdRPS         = l.IdRPS
   WHERE %WHERE%
   ORDER BY %ORDER%
   LIMIT %LIMIT% OFFSET %OFFSET%`;

function normalizarLote(
  linha: mysql.RowDataPacket,
  duplicados: Map<string, number[]>,
  rotulosEventoFatur: Map<number, string>,
): LoteFaturamento {
  const status = inteiroOuNulo(linha.Status) ?? 0;
  const protocolo = texto(linha.Protocolo);
  const idLote = numero(linha.IdLote);
  // Grupo inteiro (inclui o próprio lote); o campo exposto na resposta é só o
  // resto do grupo — ver `protocoloDuplicadoLotes`.
  const grupo = protocolo ? duplicados.get(protocolo) ?? [] : [];
  const contagemDuplicado = grupo.length;
  const outrosLotes = grupo.filter((id) => id !== idLote);
  return {
    idLote,
    status,
    // Código fora da tabela conhecida ainda tem que renderizar algo legível.
    statusLabel: STLOT_LABELS[status] ?? `Status ${status}`,
    dtaCriacao: dataIso(linha.DtaCriacao),
    dtaFechamento: dataIso(linha.DtaFechamento),
    dtaEnvio: dataIso(linha.DtaEnvio),
    dtaCancelamento: dataIso(linha.DtaCancelamento),
    protocolo,
    protocoloDuplicado: contagemDuplicado > 0,
    protocoloDuplicadoContagem: contagemDuplicado > 0 ? contagemDuplicado : null,
    protocoloDuplicadoLotes: contagemDuplicado > 0 ? outrosLotes : null,
    nfeNumero: texto(linha.NFeNumero),
    nfeCodigoVerificacao: texto(linha.NFeCodigoVerificacao),
    numeroRPS: inteiroOuNulo(linha.NumeroRPS),
    dtaVencimento: dataIso(linha.DataVencimento),
    prestador: texto(linha.Prestador),
    valor: numero(linha.Valor),
    qtdRequisicoes: numero(linha.QtdRequisicoes),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia),
      razaoSocial: texto(linha.RazaoSocial),
      cpfCnpj: texto(linha.CNPJ),
    },
    statusFaturamento: statusFaturamentoResumo(linha.StatusFaturamentoResumoBruto, rotulosEventoFatur),
  };
}

export type CobrancasTestesAplisResultado =
  | { cobrancas: CobrancaAplis[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Todas as cobranças do apLIS com os testes de cada uma, para o vínculo do catálogo
 * de exames do Controle de Custos (regra em cobrancasTestesAplis.ts). As três
 * tabelas têm poucas dezenas de linhas: lê tudo e a tela filtra o autocomplete.
 *
 * Sem cache aqui: a tela (useCobrancasTestesAplis) lê uma vez por carregamento da
 * aba Exames, para o formulário e os nomes do indicador "Ligado".
 */
export async function listarCobrancasTestesAplis(): Promise<CobrancasTestesAplisResultado> {
  return comConexao('listarCobrancasTestesAplis', async (conn) => {
    const [cobrancas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT IdExameTipo, NomExameTipo, COALESCE(Inativo, 0) AS Inativo
         FROM fatexametipo
        ORDER BY NomExameTipo`,
      [],
    );
    const [vinculos] = await conn.execute<mysql.RowDataPacket[]>(
      'SELECT IdExameTipo, CodExame FROM fatexameexametipo',
      [],
    );
    const [testes] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT pe.IdExame, pt.IdTeste, pt.NomTeste, COALESCE(pt.Inativo, 0) AS Inativo
         FROM pattesteexame AS pe
         INNER JOIN patteste AS pt ON pt.IdTeste = pe.IdTeste`,
      [],
    );
    return {
      cobrancas: cobrancasComTestes(
        cobrancas.map((linha): LinhaCobranca => ({
          IdExameTipo: numero(linha.IdExameTipo),
          NomExameTipo: texto(linha.NomExameTipo) ?? '',
          Inativo: numero(linha.Inativo),
        })),
        vinculos.map((linha): VinculoCobrancaExame => ({
          IdExameTipo: numero(linha.IdExameTipo),
          CodExame: numero(linha.CodExame),
        })),
        testes.map((linha): LinhaTesteExame => ({
          IdExame: numero(linha.IdExame),
          IdTeste: numero(linha.IdTeste),
          NomTeste: texto(linha.NomTeste) ?? '',
          Inativo: numero(linha.Inativo),
        })),
      ),
    };
  });
}

/**
 * Fontes pagadoras ativas, para espelhar em `operadoras`.
 *
 * `FontePagadora = 1` separa convênios de laboratórios de apoio e do próprio
 * prestador, que dividem a mesma tabela `fatinstituicao`.
 *
 * Sem cache: roda só no botão de sincronizar, e servir um dado de 3 minutos
 * atrás seria justamente o que o operador está tentando evitar ao clicar.
 */
export async function listarFontesPagadoras(): Promise<FontesPagadorasResultado> {
  return comConexao('listarFontesPagadoras', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT IdInstituicao, NomFantasia, RazaoSocial, CNPJ
         FROM fatinstituicao
        WHERE FontePagadora = 1 AND COALESCE(Inativo, 0) = 0
        ORDER BY NomFantasia`,
      [],
    );
    return {
      fontes: linhas.map((linha) => ({
        id: numero(linha.IdInstituicao),
        nome: texto(linha.NomFantasia),
        razaoSocial: texto(linha.RazaoSocial),
        cpfCnpj: texto(linha.CNPJ),
      })),
    };
  });
}

/** Local de origem do apLIS (`fatinstituicao` com `Local = 1`), para o modal
 *  "Clínicas sem NF" de Pendências → Particulares. */
export interface LocalOrigemBusca {
  id: number;
  nome: string | null;
  razaoSocial: string | null;
  inativo: boolean;
}

export type BuscarLocaisOrigemResultado =
  | { locais: LocalOrigemBusca[] }
  | { erro: { status: number; mensagem: string } };

/** Teto da busca de locais de origem: é um autocomplete, não uma listagem. */
export const MAX_LOCAIS_ORIGEM = 20;

/**
 * Locais de origem cujo nome fantasia ou razão social contém `termo`, ignorando
 * acento e caixa. `Local = 1` separa os locais de origem das fontes pagadoras
 * puras na mesma `fatinstituicao` (conferido em 19/10/2026: todo
 * `requisicao.IdLocalOrigem` de 2026 aponta para um `Local = 1`, salvo 1 caso).
 * Os inativos vêm por último, marcados: ainda podem ter requisição antiga.
 *
 * Sem cache: é um autocomplete, cada termo é uma consulta diferente.
 */
export async function buscarLocaisOrigem(termo: string): Promise<BuscarLocaisOrigemResultado> {
  const escapado = escaparLike(termo.trim().slice(0, MAX_BUSCA));
  return comConexao('buscarLocaisOrigem', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT IdInstituicao, NomFantasia, RazaoSocial, COALESCE(Inativo, 0) AS Inativo
         FROM fatinstituicao
        WHERE Local = 1 AND (${like('NomFantasia')} OR ${like('RazaoSocial')})
        ORDER BY COALESCE(Inativo, 0), NomFantasia
        LIMIT ${MAX_LOCAIS_ORIGEM}`,
      [escapado, escapado],
    );
    return {
      locais: linhas.map((linha) => ({
        id: numero(linha.IdInstituicao),
        nome: texto(linha.NomFantasia),
        razaoSocial: texto(linha.RazaoSocial),
        inativo: numero(linha.Inativo) === 1,
      })),
    };
  });
}

/** Lista os lotes de faturamento paginados, já normalizados. */
export async function listarLotes(params: ListarLotesParams): Promise<ListarLotesResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;

  // `ignorarCache` não entra em chaveListar de propósito: a releitura tem que
  // sobrescrever a MESMA entrada, senão o "Atualizar" gravaria numa chave paralela e a
  // navegação normal continuaria vendo o dado velho.
  const chave = chaveListar(params);
  const temBusca = Boolean(params.busca?.trim());
  const cacheHit = params.ignorarCache ? null : daCache(cacheLotes, chave, temBusca);
  if (cacheHit) return cacheHit;

  return comConexao('listarLotes', async (conn) => {
    // Só paga o full scan de protocolosDuplicados quando alguém de fato vai usar o
    // resultado — comProtocoloDuplicado (aba Faturas) ou somenteProtocoloDuplicado
    // (que sem o mapa não teria o que filtrar). A criação de título (idsLote) não
    // liga nenhum dos dois: ela só lê idLote/status/valor/guias do snapshot.
    const precisaDuplicados = Boolean(params.comProtocoloDuplicado || params.somenteProtocoloDuplicado);
    const duplicados = precisaDuplicados
      ? await protocolosDuplicados(conn, Boolean(params.ignorarCache))
      : new Map<string, number[]>();
    const { where, valores } = filtroLotes(params, [...duplicados.keys()]);
    const rotulosEventoFatur = await eventosFaturamento(conn, Boolean(params.ignorarCache));


    // LIMIT/OFFSET entram interpolados, não como placeholder: em prepared statement o
    // mysql2 manda os dois como string e o MySQL responde "Incorrect arguments to
    // mysqld_stmt_execute". São inteiros já validados pelo handler, e o Math.trunc
    // fecha a porta de qualquer forma — nenhum texto do cliente chega aqui.
    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    // Contagem e página numa ida só ao túnel: o total vem como subconsulta escalar
    // (TotalRegistros) com o mesmo WHERE — o alias `l` interno sombreia o externo.
    // Os `?` aparecem duas vezes no texto (contagem, depois a lista), então os
    // valores também. Medido 24/09 (12 meses): 230 ms contra 460 ms das duas
    // consultas; COUNT(*) OVER() ficou em 1,1 s por calcular as subconsultas de
    // todas as linhas do período antes do LIMIT. Diferente do apLIS, que saturava
    // o total em 2000: aqui a contagem é exata.
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA
        .replaceAll('%WHERE%', where)
        .replace('%ORDER%', ordemLotes(params))
        .replace('%LIMIT%', String(limite))
        .replace('%OFFSET%', String(deslocamento)),
      [...valores, ...valores],
    );
    // Página além da última volta vazia, sem linha para carregar o total — só
    // nesse caso raro a contagem vai à parte.
    let registros = numero(linhas[0]?.TotalRegistros);
    if (linhas.length === 0 && pagina > 1) {
      const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT COUNT(*) AS n FROM fatlote l WHERE ${where}`,
        valores,
      );
      registros = numero(contagem[0]?.n);
    }

    return {
      lotes: linhas.map((linha) => normalizarLote(linha, duplicados, rotulosEventoFatur)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        // Até quando o backup está atualizado (a réplica atrasa ~1 dia).
        dadoAte: await dadoAte(conn, 'fatlote', 'DtaCriacao'),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheLotes, chave, resultado);
    return resultado;
  });
}

/** Lote fechado no apLIS, com o flag de fonte pagadora Particular — a prévia do
 *  "Atualizar do apLIS" descarta esses (particulares têm fluxo próprio). */
export interface LoteFechadoAplis {
  lote: LoteFaturamento;
  particular: boolean;
}

export type ListarLotesFechadosResultado =
  | { lotes: LoteFechadoAplis[] }
  | { erro: { status: number; mensagem: string } };

/** Teto de segurança da prévia: um mês tem ~200 lotes fechados; isto só impede
 *  que um corte muito antigo devolva a fatlote inteira. */
const MAX_LOTES_FECHADOS = 2000;

/**
 * Lotes fechados no apLIS a partir de `desde` (YYYY-MM-DD, validado pelo
 * handler), fora Cancelado (5) e Prejuízo (8) — a fonte da prévia do
 * "Atualizar do apLIS". `DtaFechamento` é DATETIME em hora local do apLIS, então
 * comparar com a data pura pega o dia inteiro de `desde`, sem conversão de fuso.
 *
 * Mesmo SELECT da aba Faturas (SQL_LISTA), sem paginação e sem cache: o operador
 * clicou para ver o estado de agora. A dedupe contra títulos existentes fica no
 * handler, que é quem fala com o Supabase.
 */
export async function listarLotesFechadosDesde(desde: string): Promise<ListarLotesFechadosResultado> {
  return comConexao('listarLotesFechadosDesde', async (conn) => {
    const rotulosEventoFatur = await eventosFaturamento(conn, false);
    const where = 'l.DtaFechamento IS NOT NULL AND l.DtaFechamento >= ? AND l.Status NOT IN (5, 8)';
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA
        .replaceAll('%WHERE%', where)
        .replace('%ORDER%', 'l.DtaFechamento, l.IdLote')
        .replace('%LIMIT%', String(MAX_LOTES_FECHADOS))
        .replace('%OFFSET%', '0'),
      [desde, desde],
    );
    return {
      lotes: linhas.map((linha) => ({
        lote: normalizarLote(linha, new Map(), rotulosEventoFatur),
        particular: numero(linha.Particular) === 1,
      })),
    };
  });
}

// Uma consulta só, achatada (requisição × procedimento), agrupada em memória: são
// dezenas de linhas por lote (o maior lote de julho deu 50) e duas viagens ao túnel
// custariam mais que o agrupamento.
//
// O caminho do código do procedimento é
// fatrequisicaoprocedimento → fatconvenioprocedimento → fattabelaprocedimento, ou
// seja, a descrição vem da tabela de preço do convênio daquela requisição.
//
// A guia autorizada vem por SUBCONSULTA, não por JOIN: em
// fatrequisicaoautorizacao o IdRequisicaoProcedimento é índice não-único e nulável
// (schema-backup-banco.csv), ou seja, o banco permite N autorizações por procedimento.
// Com LEFT JOIN cada autorização extra duplicaria a linha e o `req.valor` somaria o
// mesmo ValorLiquido duas vezes — a requisição apareceria valendo mais do que vale.
// O COALESCE ainda cobre o outro lado da mesma coluna: quando a autorização é da
// requisição inteira (IdRequisicaoProcedimento NULL) o JOIN por procedimento não
// achava nada e a guia sumia da tela mesmo existindo no banco.
const SQL_DETALHE = `
  SELECT r.IdRequisicao, r.CodRequisicao,
         DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
         DATE_FORMAT(r.DtaFinalizacao, '%Y-%m-%d') AS DtaFinalizacao,
         r.NumGuiaConvenio, p.NomPaciente,
         tp.Codigo, tp.Descricao,
         frp.Quantidade, frp.ValorUnitario, frp.ValorLiquido,
         frp.ValorRecebido, DATE_FORMAT(frp.DtaRecebido, '%Y-%m-%d') AS DtaRecebido,
         frp.DesMotivoGlosa, fmg.Descricao AS MotivoGlosaDescricao,
         frp.IdMotivoGlosa, fmg.Codigo AS MotivoGlosaCodigo,
         r.CodEventoFatur, ef.DesEvento AS DesEventoFatur,
         COALESCE(
           (SELECT fra.NumGuia FROM fatrequisicaoautorizacao fra
             WHERE fra.IdRequisicaoProcedimento = frp.IdRequisicaoProcedimento
               AND COALESCE(fra.NumGuia, '') <> ''
             ORDER BY fra.DtaAutorizacao DESC, fra.IdRequisicaoAutorizacao DESC
             LIMIT 1),
           (SELECT fra.NumGuia FROM fatrequisicaoautorizacao fra
             WHERE fra.IdRequisicao = r.IdRequisicao
               AND fra.IdRequisicaoProcedimento IS NULL
               AND COALESCE(fra.NumGuia, '') <> ''
             ORDER BY fra.DtaAutorizacao DESC, fra.IdRequisicaoAutorizacao DESC
             LIMIT 1)
         ) AS NumGuia
    FROM requisicao r
    LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
    JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN eventofatur ef ON ef.CodEvento = r.CodEventoFatur
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
   WHERE r.Lote = ?
   ORDER BY r.CodRequisicao, tp.Codigo`;

// ── Código da glosa ─────────────────────────────────────────────────────────
function novaRequisicaoLote(linha: mysql.RowDataPacket): RequisicaoLote {
  return {
    idRequisicao: numero(linha.IdRequisicao),
    codRequisicao: texto(linha.CodRequisicao),
    dtaSolicitacao: dataIso(linha.DtaSolicitacao),
    dtaFinalizacao: dataIso(linha.DtaFinalizacao),
    numGuiaConvenio: texto(linha.NumGuiaConvenio),
    paciente: texto(linha.NomPaciente),
    valor: 0,
    procedimentos: [],
    codEventoFatur: inteiroOuNulo(linha.CodEventoFatur),
    eventoFaturLabel: texto(linha.DesEventoFatur),
    pendente: false,
    valorPendente: 0,
  };
}

/** Acumula um procedimento (linha de SQL_DETALHE) na requisição, mutando `req`.
 *  `demonstrativo` = glosas do demonstrativo do lote (ver `glosasDoDemonstrativo`);
 *  vazio quando o chamador não precisa do código (criação de título). */
function acumularProcedimento(
  req: RequisicaoLote,
  linha: mysql.RowDataPacket,
  demonstrativo: Map<string, GlosaDemonstrativo>,
): void {
  const valor = numero(linha.ValorLiquido);
  // `numero()` trata NULL como 0 — aqui isso funde dois estados do apLIS (ValorRecebido
  // ainda NULL, operadora não retornou; e ValorRecebido = 0, glosa integral já
  // retornada). Não dá pra distinguir sem outra coluna, e a regra da issue 09 quer os
  // dois como pendente mesmo: nenhum dos dois é dinheiro recebido.
  const valorRecebido = numero(linha.ValorRecebido);
  const { pendente, valorPendente } = calcularPendenciaProcedimento(valor, valorRecebido);

  // Somar em ponto flutuante vaza resíduo (404,84 + 46,13 = 450.96999999999997) e
  // o contrato da rota não deve carregar isso; o total do lote não passa por aqui,
  // vem somado pelo DECIMAL do MySQL.
  req.valor = Math.round((req.valor + valor) * 100) / 100;
  if (pendente) {
    req.pendente = true;
    req.valorPendente = Math.round((req.valorPendente + valorPendente) * 100) / 100;
  }
  const codigo = texto(linha.Codigo);
  const desMotivoGlosa = texto(linha.DesMotivoGlosa);
  const idMotivoGlosa = inteiroOuNulo(linha.IdMotivoGlosa);
  const dtaRecebido = dataIso(linha.DtaRecebido);
  const glosaDemonstrativo = demonstrativo.get(chaveGlosaDemonstrativo(req.idRequisicao, codigo)) ?? null;
  const temGlosa = procedimentoTemGlosa({
    temDemonstrativo: glosaDemonstrativo !== null,
    idMotivoGlosa,
    desMotivoGlosa,
    valor,
    valorRecebido,
    dtaRecebido,
  });
  req.procedimentos.push({
    codigo,
    descricao: texto(linha.Descricao),
    quantidade: numero(linha.Quantidade),
    valorUnitario: numero(linha.ValorUnitario),
    valor,
    numGuia: texto(linha.NumGuia),
    motivoGlosa: desMotivoGlosa,
    motivoGlosaDescricao: texto(linha.MotivoGlosaDescricao),
    glosa: temGlosa
      ? resolverCodigoGlosa({
        demonstrativo: glosaDemonstrativo,
        motivoCodigo: inteiroOuNulo(linha.MotivoGlosaCodigo),
        motivoDescricao: texto(linha.MotivoGlosaDescricao),
        desMotivoGlosa,
        valorNaoRecebido: dtaRecebido !== null ? valorPendente : null,
      })
      : null,
    valorRecebido,
    dtaRecebido,
    pendente,
    valorPendente,
  });
}

export type DetalharVariosResultado =
  | { porLote: Record<number, RequisicaoLote[]> }
  | { erro: { status: number; mensagem: string } };

/**
 * Mesmo detalhe de `detalharLote`, para vários lotes numa conexão só.
 *
 * A criação de um título precisa das guias de todos os lotes selecionados; com
 * `detalharLote` num laço seriam N conexões ao túnel, cada uma pagando o
 * handshake. Aqui é uma consulta só.
 *
 * Não usa nem grava o cache: o snapshot do título tem que ser o estado do banco
 * agora, não o de até 3 minutos atrás.
 */
export async function detalharVariosLotes(idsLote: number[]): Promise<DetalharVariosResultado> {
  const ids = idsLote.map((n) => Math.trunc(n));
  if (ids.length === 0) return { porLote: {} };

  return comConexao('detalharVariosLotes', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_DETALHE.replace('WHERE r.Lote = ?', `WHERE r.Lote IN (${ids.map(() => '?').join(', ')})`)
        .replace('SELECT r.IdRequisicao,', 'SELECT r.Lote, r.IdRequisicao,'),
      ids,
    );

    const porLote: Record<number, RequisicaoLote[]> = {};
    const porRequisicao = new Map<number, RequisicaoLote>();
    for (const linha of linhas) {
      const idLote = numero(linha.Lote);
      const idRequisicao = numero(linha.IdRequisicao);
      let req = porRequisicao.get(idRequisicao);
      if (!req) {
        req = novaRequisicaoLote(linha);
        porRequisicao.set(idRequisicao, req);
        (porLote[idLote] ??= []).push(req);
      }
      // Sem o código da glosa: o título só congela guias/valores, e a busca no
      // demonstrativo custaria ~0,8 s a mais em cada criação.
      acumularProcedimento(req, linha, new Map());
    }

    return { porLote };
  });
}

/** Requisições de um lote, cada uma com seus procedimentos cobrados. */
export async function detalharLote(
  idLote: number,
  ignorarCache = false,
): Promise<DetalharLoteResultado> {
  const chave = `detalhe|${idLote}`;
  const cacheHit = ignorarCache ? null : daCache(cacheDetalhe, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('detalharLote', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_DETALHE, [idLote]);
    const demonstrativo = await glosasDoDemonstrativo(
      conn,
      linhas.map((linha) => numero(linha.IdRequisicao)),
    );

    const porRequisicao = new Map<number, RequisicaoLote>();
    for (const linha of linhas) {
      const idRequisicao = numero(linha.IdRequisicao);
      let req = porRequisicao.get(idRequisicao);
      if (!req) {
        req = novaRequisicaoLote(linha);
        porRequisicao.set(idRequisicao, req);
      }
      acumularProcedimento(req, linha, demonstrativo);
    }

    return { requisicoes: [...porRequisicao.values()] };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheDetalhe, chave, resultado);
    return resultado;
  });
}
