// api/_lib/faturamento/bdLab.ts
// Fonte de dados da aba Faturamento → Faturas: o MySQL de backup do laboratório
// (mesmo banco de api/_lib/apoio/bdLab.ts, envs DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME).
//
// Por que não a API do apLIS: o comando `faturamentoLoteListar` devolve os
// procedimentos já AGREGADOS por lote, sem nenhum identificador de requisição, e o
// `requisicaoListar` ignora um filtro por lote. Não existe caminho na API que ligue
// lote → requisições. No banco esse elo é a coluna `requisicao.Lote`, o que permite
// a estrutura que a tela precisa: lote → requisições → procedimentos.
//
// Equivalência conferida contra a API real (lotes 6423 / 6427 / 6428): o `VlrLote` do
// apLIS é exatamente `SUM(fatrequisicaoprocedimento.ValorLiquido)` das requisições do
// lote — 9.320,79 / 3.729,91 / 3.588,65 nos dois lados. E `COUNT(fatlote)` de
// julho/2026 = 211, igual ao `registros` que a API devolvia.
//
// Peculiaridades do banco que motivam o código abaixo:
//   - DECIMAL volta como string ("9320.7900") no mysql2 → converter com Number();
//   - datas são DATETIME e o mysql2 as converte usando o fuso do processo; como o
//     Vercel roda em UTC e a máquina de dev em America/Sao_Paulo, o MESMO registro
//     viraria dias diferentes. Por isso todas as datas saem formatadas pelo próprio
//     MySQL (DATE_FORMAT → 'YYYY-MM-DD'), sem passar por Date;
//   - `ValorCobrado`/`ValorRecebido` são esparsos (só preenchem depois do retorno da
//     operadora); `ValorLiquido` é o que está sempre lá e é o que a API espelha;
//   - a NF/RPS mora em `fatrps`, ligada por `fatlote.IdRPS` (NÃO por `fatrps.IdLote`,
//     que veio nulo nos lotes conferidos). `IdPreFatura` está sempre nulo neste cliente;
//   - `fattabelaprocedimento` tem uma linha por (tabela de preço, código), então a
//     descrição do mesmo código varia conforme o convênio da requisição. A descrição
//     é lida pelo caminho do convênio, que é o que o apLIS também faz;
//   - o backup atrasa ~1 dia (maior DtaCriacao em 04/08 com hoje em 05/08), então
//     lotes abertos hoje ainda não aparecem. A tela avisa a data do dado mais recente.

import mysql from 'mysql2/promise';
import { cobrancasComTestes } from './cobrancasTestesAplis.js';
import type { RequisicaoGlosaAplis } from './recursoGlosa.js';
import type { LoteEnviado } from './calendarioEnvios.js';
import type {
  CobrancaAplis,
  LinhaCobranca,
  LinhaTesteExame,
  VinculoCobrancaExame,
} from './cobrancasTestesAplis.js';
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
} from './bdLab/conexao.js';
import {
  calcularPendenciaProcedimento,
  chaveGlosaDemonstrativo,
  glosasDoDemonstrativo,
  procedimentoTemGlosa,
  resolverCodigoGlosa,
  type GlosaDemonstrativo,
  type GlosaResolvida,
} from './bdLab/glosa.js';
import {
  escaparLike,
  filtroEventoFatur,
  like,
  MAX_BUSCA,
  SETOR_GLOSA_FATURAMENTO,
  SQL_JOIN_LOTE_RECURSO,
  SQL_REQUISICAO_GLOSADA,
  SQL_RESUMO_EVENTO_FATUR,
  STATUS_ENVIADOS_PADRAO,
  STLOT_LABELS,
  TAMANHO_PADRAO,
} from './bdLab/sql.js';
import {
  eventosFaturamento,
  statusFaturamentoResumo,
  type StatusFaturamentoResumo,
} from './bdLab/statusFaturamento.js';

// O núcleo (conexão), o código da glosa, os pedaços de SQL compartilhados, o Status
// Faturamento e as consultas dos Comparativos, Indicadores, Pontuação do setor, Meta
// sugerida e Contas a Receber (recebidos, total das requisições e Pendências) moram em ./bdLab/;
// reexportados aqui para que nenhum importador mude enquanto o arquivo é dividido
// (issues 17 a 21).
export { bdLabConfigurado, comConexao } from './bdLab/conexao.js';
export {
  calcularPendenciaProcedimento,
  glosasDasRequisicoes,
  procedimentoTemGlosa,
  resolverCodigoGlosa,
  type GlosaResolvida,
  type GlosasDasRequisicoesResultado,
} from './bdLab/glosa.js';
export {
  MAX_BUSCA,
  STATUS_ENVIADOS_PADRAO,
  STLOT_LABELS,
  TAMANHO_PADRAO,
} from './bdLab/sql.js';
export {
  type EventoFaturamento,
  listarEventosFaturamento,
  type StatusFaturamentoResumo,
} from './bdLab/statusFaturamento.js';
export {
  type ListarRecebidosMesParams,
  type ListarRecebidosMesResultado,
  listarRecebidosMes,
  type RecebidoLoteMes,
  type TotalRequisicoesPeriodo,
  type TotalRequisicoesResultado,
  totalRequisicoesDoPeriodo,
} from './bdLab/recebidos.js';
export {
  detalharLotePendencia,
  type DetalharLotePendenciaResultado,
  type ListarLotesPendentesParams,
  type ListarLotesPendentesResultado,
  listarLotesPendentes,
  type LotePendencia,
  type NaoFaturaveisResumo,
  type PendenciasMeta,
  type RequisicaoPendencia,
  STATUS_PENDENCIA,
} from './bdLab/pendencias.js';
export {
  type ListarParticularesPendentesParams,
  type ListarParticularesPendentesResultado,
  listarParticularesPendentes,
  type ParticularesPendentesMeta,
  type RequisicaoParticularPendencia,
} from './bdLab/pendenciasParticulares.js';
export {
  type ClinicaSemLoteResumo,
  type ListarRequisicoesSemLoteParams,
  type ListarRequisicoesSemLoteResultado,
  listarRequisicoesSemLote,
  type RequisicaoSemLotePendencia,
  type RequisicoesSemLoteMeta,
} from './bdLab/pendenciasSemLote.js';
export {
  type ConvenioEnvioResumo,
  listarEnviosPorConvenio,
  type ListarEnviosPorConvenioParams,
  type ListarEnviosPorConvenioResultado,
  listarGlosaPorMesSolicitacao,
  listarMarcosSla,
  type ListarMarcosSlaParams,
  type ListarMarcosSlaResultado,
  listarRequisicoesConversao,
  type ListarRequisicoesConversaoParams,
  type ListarRequisicoesConversaoResultado,
  listarVolumeEnvioMensal,
  type ListarVolumeEnvioMensalParams,
  type ListarVolumeEnvioMensalResultado,
} from './bdLab/comparativos.js';
export {
  type LinhasFaturadasResultado,
  listarLinhasFaturadas,
} from './bdLab/indicadores.js';
export {
  buscarUsuariosAplisAtivos,
  guiasSemLotePorConvenio,
  type GuiasSemLotePorConvenioResultado,
  recebidosComGlosaPorConvenio,
  type RecebidosComGlosaPorConvenioResultado,
  tarefasPendentesNoFimDoMes,
  type TarefasPendentesResultado,
  type UsuarioAplis,
  usuarioAplisAtivo,
  type UsuariosAplisResultado,
} from './bdLab/pontuacao.js';
export {
  type ElegiveisMensais,
  type ListarElegiveisParams,
  listarElegiveisPorMes,
  type ListarElegiveisResultado,
} from './bdLab/metaSugerida.js';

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

/** Recebido no apLIS de um lote — a conferência das baixas dos títulos. */
export interface RecebidoLoteAplis {
  /** `fatlote.Status` (STLOT). */
  status: number;
  statusLabel: string;
  /** SUM(fatrequisicaoprocedimento.ValorRecebido) das requisições do lote. */
  recebido: number;
  /** YYYY-MM-DD do primeiro/último `DtaRecebido` com valor; null sem recebimento. */
  primeiroRecebimento: string | null;
  ultimoRecebimento: string | null;
  /** YYYY-MM-DD de `fatlote.DtaFechamento` (o mais recente: o apLIS sobrescreve
   *  ao refechar); null com o lote aberto. */
  fechamento: string | null;
}

export type RecebidosDosLotesResultado =
  | { porLote: Record<number, RecebidoLoteAplis>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/** Ids por `IN (...)`: ~1.700 lotes com título hoje → 2 consultas (medido 14/10). */
const BLOCO_RECEBIDOS = 1000;

/**
 * Recebido no apLIS por lote: `SUM(ValorRecebido)` e a faixa de `DtaRecebido`
 * dos procedimentos das requisições do lote (`requisicao.Lote`). É o mesmo dado
 * da tela de Baixa do apLIS (`listarBaixa`, conferido no lote 6329: R$ 2.034,81
 * em 22/09/2026). `fatrps.DataRecebido` não serve: vem vazio na maioria dos lotes.
 *
 * A data ignora procedimento com ValorRecebido 0 (glosa total): o operador usa
 * a data para achar o depósito. Lote que não existe no MySQL fica fora do mapa.
 * Sem cache: o operador quer o estado logo depois de lançar a baixa.
 */
export async function recebidosDosLotes(idsLote: number[]): Promise<RecebidosDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {}, dadoAte: null };

  return comConexao('recebidosDosLotes', async (conn) => {
    const porLote: Record<number, RecebidoLoteAplis> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote, l.Status,
                DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d') AS Fechamento,
                SUM(p.ValorRecebido) AS Recebido,
                DATE_FORMAT(MIN(CASE WHEN p.ValorRecebido > 0 THEN p.DtaRecebido END), '%Y-%m-%d') AS Primeiro,
                DATE_FORMAT(MAX(CASE WHEN p.ValorRecebido > 0 THEN p.DtaRecebido END), '%Y-%m-%d') AS Ultimo
           FROM fatlote l
           LEFT JOIN requisicao r ON r.Lote = l.IdLote
           LEFT JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})
          GROUP BY l.IdLote, l.Status, l.DtaFechamento`,
        bloco,
      );
      for (const linha of linhas) {
        const status = numero(linha.Status);
        porLote[numero(linha.IdLote)] = {
          status,
          statusLabel: STLOT_LABELS[status] ?? `Status ${status}`,
          recebido: numero(linha.Recebido),
          primeiroRecebimento: dataIso(linha.Primeiro),
          ultimoRecebimento: dataIso(linha.Ultimo),
          fechamento: dataIso(linha.Fechamento),
        };
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** Totais de um lote no apLIS para o saldo por operadora. */
export interface SaldoLoteAplis {
  /** SUM(fatrequisicaoprocedimento.ValorLiquido) das requisições do lote. */
  liquido: number;
  /** SUM(fatrequisicaoprocedimento.ValorRecebido) das requisições do lote. */
  recebido: number;
}

export type SaldosAplisDosLotesResultado =
  | { porLote: Record<number, SaldoLoteAplis>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Líquido e recebido no apLIS por lote — o saldo do lote é líquido − recebido.
 * Mesma origem de `recebidosDosLotes` (procedimentos das requisições do lote);
 * lote que não existe no MySQL fica fora do mapa. Sem cache.
 */
export async function saldosAplisDosLotes(idsLote: number[]): Promise<SaldosAplisDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {}, dadoAte: null };

  return comConexao('saldosAplisDosLotes', async (conn) => {
    const porLote: Record<number, SaldoLoteAplis> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote,
                SUM(p.ValorLiquido) AS Liquido,
                SUM(p.ValorRecebido) AS Recebido
           FROM fatlote l
           LEFT JOIN requisicao r ON r.Lote = l.IdLote
           LEFT JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})
          GROUP BY l.IdLote`,
        bloco,
      );
      for (const linha of linhas) {
        porLote[numero(linha.IdLote)] = { liquido: numero(linha.Liquido), recebido: numero(linha.Recebido) };
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** O que a sincronização dos títulos copia de cada lote do apLIS. */
export interface DadosLoteTitulo {
  /** `fatlote.Status` (STLOT). */
  status: number;
  /** YYYY-MM-DD; null com o lote não enviado. */
  dtaEnvio: string | null;
  /** YYYY-MM-DD do fechamento mais recente (o apLIS sobrescreve ao refechar). */
  dtaFechamento: string | null;
  protocolo: string | null;
  nfeNumero: string | null;
  numeroRps: number | null;
  /** Quem fechou o lote (ver `responsaveisFechamento`); null sem o evento. */
  responsavelFechamento: string | null;
}

export type DadosDosLotesResultado =
  | { porLote: Map<number, DadosLoteTitulo>; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Dados de hoje de cada lote informado — a sincronização dos títulos com o
 * apLIS (sincronizarTitulosAplis.ts). Lote que não existe no MySQL fica fora do
 * mapa. Blocos de 1.000 lotes, como `recebidosDosLotes`. Sem cache.
 */
export async function dadosDosLotes(idsLote: number[]): Promise<DadosDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: new Map(), dadoAte: null };

  return comConexao('dadosDosLotes', async (conn) => {
    const porLote = new Map<number, DadosLoteTitulo>();
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT l.IdLote, l.Status,
                DATE_FORMAT(l.DtaEnvio, '%Y-%m-%d') AS DtaEnvio,
                DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d') AS DtaFechamento,
                l.Protocolo, rps.NumeroRPS, rps.NFeNumero
           FROM fatlote l
           LEFT JOIN fatrps rps ON rps.IdRPS = l.IdRPS
          WHERE l.IdLote IN (${bloco.map(() => '?').join(', ')})`,
        bloco,
      );
      const responsaveis = await responsaveisNaConexao(conn, bloco);
      for (const linha of linhas) {
        const idLote = numero(linha.IdLote);
        porLote.set(idLote, {
          status: numero(linha.Status),
          dtaEnvio: dataIso(linha.DtaEnvio),
          dtaFechamento: dataIso(linha.DtaFechamento),
          protocolo: texto(linha.Protocolo),
          nfeNumero: texto(linha.NFeNumero),
          numeroRps: inteiroOuNulo(linha.NumeroRPS),
          responsavelFechamento: responsaveis[idLote] ?? null,
        });
      }
    }
    return { porLote, dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao') };
  });
}

/** Recebido no apLIS de um lote numa data — as baixas sugeridas dos títulos. */
export interface RecebidoLoteNaData {
  /** YYYY-MM-DD (`DATE(DtaRecebido)`). */
  data: string;
  valor: number;
}

export type RecebidosPorDataDosLotesResultado =
  | { porLote: Record<number, RecebidoLoteNaData[]> }
  | { erro: { status: number; mensagem: string } };

/**
 * Recebido no apLIS por lote e por data: `SUM(ValorRecebido)` dos procedimentos
 * das requisições do lote agrupado por `DATE(DtaRecebido)`, só com
 * `ValorRecebido > 0` (glosa total não é depósito). Cada data vira uma baixa
 * sugerida (.scratch/faturamento-baixas-automaticas-aplis/spec.md). Lote sem
 * recebimento fica fora do mapa. Blocos de 1.000 lotes, como `recebidosDosLotes`.
 *
 * O GROUP BY repete o DATE_FORMAT do SELECT: a réplica roda com
 * `only_full_group_by` e recusa `GROUP BY DATE(...)` com o SELECT formatado.
 */
export async function recebidosPorDataDosLotes(idsLote: number[]): Promise<RecebidosPorDataDosLotesResultado> {
  const ids = [...new Set(idsLote.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porLote: {} };

  return comConexao('recebidosPorDataDosLotes', async (conn) => {
    const porLote: Record<number, RecebidoLoteNaData[]> = {};
    for (let i = 0; i < ids.length; i += BLOCO_RECEBIDOS) {
      const bloco = ids.slice(i, i + BLOCO_RECEBIDOS);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        `SELECT r.Lote AS IdLote,
                DATE_FORMAT(p.DtaRecebido, '%Y-%m-%d') AS Data,
                SUM(p.ValorRecebido) AS Valor
           FROM requisicao r
           JOIN fatrequisicaoprocedimento p ON p.IdRequisicao = r.IdRequisicao
          WHERE r.Lote IN (${bloco.map(() => '?').join(', ')})
            AND p.ValorRecebido > 0
            AND p.DtaRecebido IS NOT NULL
          GROUP BY r.Lote, DATE_FORMAT(p.DtaRecebido, '%Y-%m-%d')
          ORDER BY r.Lote, Data`,
        bloco,
      );
      for (const linha of linhas) {
        const data = dataIso(linha.Data);
        if (!data) continue;
        const idLote = numero(linha.IdLote);
        (porLote[idLote] ??= []).push({ data, valor: numero(linha.Valor) });
      }
    }
    return { porLote };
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

export type ResponsaveisFechamentoResultado =
  | { porLote: Record<number, string> }
  | { erro: { status: number; mensagem: string } };

/**
 * Quem fechou cada lote: o usuário do ÚLTIMO evento de mudança para Faturado
 * (fathistorico Tipo 54, StatusLote 3; os eventos do lote têm IdRequisicao
 * NULL). Não é `fatlote.IdLogin` — esse é quem criou o lote, e difere de quem
 * fechou em ~12% dos lotes de 2026.
 *
 * Lote sem esse evento (ainda aberto, ou fechado antes de o apLIS registrar
 * histórico) fica fora do mapa. O índice de fathistorico começa por
 * DtaHistorico, então a consulta filtra pelo de IdRequisicao (~140 mil linhas
 * de eventos de lote): ~2 s pelo túnel, uma vez por criação de título.
 */
export async function responsaveisFechamento(idsLote: number[]): Promise<ResponsaveisFechamentoResultado> {
  const ids = idsLote.map((n) => Math.trunc(n));
  if (ids.length === 0) return { porLote: {} };

  return comConexao('responsaveisFechamento', async (conn) => ({ porLote: await responsaveisNaConexao(conn, ids) }));
}

/** `responsaveisFechamento` numa conexão já aberta (também usado por `dadosDosLotes`). */
async function responsaveisNaConexao(conn: mysql.Connection, ids: number[]): Promise<Record<number, string>> {
  if (ids.length === 0) return {};
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT h.IdLote, u.NomUsuario
       FROM fathistorico h
       JOIN (SELECT IdLote, MAX(IdHistorico) AS IdHistorico
               FROM fathistorico
              WHERE Tipo = 54 AND StatusLote = 3 AND IdRequisicao IS NULL
                AND IdLote IN (${ids.map(() => '?').join(', ')})
              GROUP BY IdLote) ultimo ON ultimo.IdHistorico = h.IdHistorico
       JOIN autusuario u ON u.IdUsuario = h.IdUsuario`,
    ids,
  );

  const porLote: Record<number, string> = {};
  for (const linha of linhas) {
    const nome = texto(linha.NomUsuario);
    if (nome) porLote[numero(linha.IdLote)] = nome;
  }
  return porLote;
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

// LOTES ENVIADOS NO MÊS — confirmação automática do Calendário de envios (issue 07)
// ============================================================================

/** Um lote enviado no mês, para casar com os Agendamentos de envio (casarLotes), com os nomes para a tela. */
export interface LoteEnviadoAplis extends LoteEnviado {
  nomeFontePagadora: string | null;
  /** Nomes dos convênios do lote, para a lista "Envios não planejados". */
  nomesConvenios: string | null;
}

export type ListarLotesEnviadosResultado =
  | { lotes: LoteEnviadoAplis[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Lotes com `DtaEnvio` no mês `mes` ('YYYY-MM') e status "enviados" da aba Envios
 * (STATUS_ENVIADOS_PADRAO), fora as fontes Particular. Lote sem `DtaEnvio` (comum no
 * apLIS mesmo faturado) não entra: não há data para casar. Sem cache: o mês aberto
 * deve ver o backup de hoje. Algumas centenas de lotes por mês; as subconsultas por
 * lote usam o índice de `requisicao.Lote`.
 */
export async function listarLotesEnviadosDoMes(mes: string): Promise<ListarLotesEnviadosResultado> {
  return comConexao('listarLotesEnviadosDoMes', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT l.IdLote, l.IdFontePagadora, fp.NomFantasia,
              DATE_FORMAT(l.DtaEnvio, '%Y-%m-%d') AS DtaEnvio,
              (SELECT GROUP_CONCAT(DISTINCT r.IdConvenio) FROM requisicao r WHERE r.Lote = l.IdLote) AS Convenios,
              (SELECT GROUP_CONCAT(DISTINCT c.NomConvenio ORDER BY c.NomConvenio SEPARATOR ', ')
                 FROM requisicao r JOIN fatconvenio c ON c.IdConvenio = r.IdConvenio
                WHERE r.Lote = l.IdLote) AS NomesConvenios
         FROM fatlote l
         JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora
        WHERE l.Status IN (${STATUS_ENVIADOS_PADRAO.map(() => '?').join(', ')})
          AND fp.Particular = 0
          AND l.DtaEnvio >= ?
          AND l.DtaEnvio < DATE_ADD(?, INTERVAL 1 MONTH)
        ORDER BY l.DtaEnvio, l.IdLote`,
      [...STATUS_ENVIADOS_PADRAO, `${mes}-01 00:00:00`, `${mes}-01 00:00:00`],
    );
    return {
      lotes: linhas.map((linha) => ({
        idLote: numero(linha.IdLote),
        fontePagadora: numero(linha.IdFontePagadora),
        nomeFontePagadora: texto(linha.NomFantasia),
        convenios: (texto(linha.Convenios) ?? '').split(',').filter(Boolean).map(Number),
        nomesConvenios: texto(linha.NomesConvenios),
        // O WHERE garante a DtaEnvio.
        dataEnvio: dataIso(linha.DtaEnvio) as string,
      })),
    };
  });
}

// ============================================================================
// GLOSAS E RECURSOS — histórico do legado (aba "Histórico (apLIS)")
// ============================================================================
// Leitura ao vivo, mesmo padrão acima: nada é persistido no Supabase.
// Fonte da glosa: fatrequisicaoprocedimento.IdMotivoGlosa (não
// fatdemonstrativoguiaprocedimento — decisão registrada no design doc, a glosa
// lançada só na conciliação do demonstrativo de pagamento não aparece aqui).
// Ver docs/plans/faturamento/glosas-recursos-legado-design.md.
//
// `IdMotivoGlosa` sozinho NÃO basta: o catálogo `fatmotivoglosa` (motivos ANS)
// é reaproveitado pelo apLIS tanto pra glosa de fato (valor recusado pelo
// convênio) quanto pra estado de autorização ainda em análise (ex.
// "3051 DOCUMENTAÇÃO EM ANÁLISE" com DesMotivoGlosa "400 | Em Analise |
// Procedimento necessita analise PDMA" — feedback do setor, 24/08).
//
// Regra confirmada com o cliente (24/08, pós-feedback): só conta como glosa a
// requisição de um lote com `fatlote.Status` (STLOT) = 3 Faturado — literal,
// não os demais status "já enviado" (4 Recebido, 6 Exportado TOTVS, 7
// Recebido - parcial). Cogitado e descartado usar os 4 status de "já
// enviado" (manteria ~25 mil linhas em vez de ~2.699), mas o cliente foi
// explícito: só o 3.

export interface GlosaRequisicaoLegado {
  idRequisicaoProcedimento: number;
  idRequisicao: number;
  codRequisicao: string | null;
  numGuiaConvenio: string | null;
  paciente: string | null;
  dtaSolicitacao: string | null;
  procedimentoCodigo: string | null;
  procedimentoDescricao: string | null;
  valor: number;
  idMotivoGlosa: number | null;
  /** Código oficial do catálogo `fatmotivoglosa` (ex.: código ANS). */
  motivoCodigo: number | null;
  /** Descrição do catálogo — complementar a `desMotivoGlosa`, não redundante:
   *  ver achado da seção 2 do design doc. */
  motivoDescricao: string | null;
  /** Texto lançado na própria requisição, geralmente mais operacional/específico. */
  desMotivoGlosa: string | null;
  /** Código de glosa do demonstrativo de pagamento do convênio (`CodGlosa`) — o
   *  código que a operadora de fato devolveu; pode diferir do catálogo acima.
   *  Vários separados por vírgula quando reimportações divergem. */
  codigoDemonstrativo: string | null;
  /** Valor glosado segundo o demonstrativo do convênio; null sem demonstrativo
   *  (`valor` acima é o valor COBRADO do procedimento, não o glosado). */
  valorGlosado: number | null;
  fontePagadora: { id: number | null; nome: string | null };
}

export interface ListarGlosasLegadoParams {
  periodoIni: string;
  periodoFim: string;
  fontePagadoraId?: number;
  pagina?: number;
  tamanho?: number;
  busca?: string;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só glosas de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhuma. */
  fontesConsideradas?: number[];
}

export type ListarGlosasLegadoResultado =
  | { glosas: GlosaRequisicaoLegado[]; meta: LotesMeta }
  | { erro: { status: number; mensagem: string } };

const cacheGlosasLegado = new Map<string, EntradaCache<ListarGlosasLegadoResultado>>();

function chaveGlosasLegado(params: ListarGlosasLegadoParams): string {
  return `glosasLegado|${params.periodoIni}|${params.periodoFim}|${params.fontePagadoraId ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

/** Mesmo raciocínio de `filtroLotes`: sem EXISTS aqui porque paciente/fonte pagadora
 *  já entram por LEFT JOIN 1:1 (um CodPaciente/IdFontePagadora só casa uma linha),
 *  diferente de fatlote onde a busca precisa varrer requisições por fora. */
function filtroGlosasLegado(
  params: ListarGlosasLegadoParams,
): { where: string; valores: ParametroSql[] } {
  const condicoes: string[] = [
    'frp.IdMotivoGlosa IS NOT NULL',
    // Só lotes no status Faturado contam como glosa. Ver comentário no topo
    // da seção.
    'fl.Status = 3',
  ];
  const valores: ParametroSql[] = [];

  condicoes.push('r.DtaSolicitacao >= ?');
  valores.push(`${params.periodoIni} 00:00:00`);
  condicoes.push('r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)');
  valores.push(`${params.periodoFim} 00:00:00`);

  if (params.fontePagadoraId !== undefined) {
    condicoes.push('r.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }
  if (params.fontesConsideradas !== undefined) {
    if (params.fontesConsideradas.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
      valores.push(...params.fontesConsideradas);
    }
  }
  if (params.busca !== undefined && params.busca.trim() !== '') {
    const termo = escaparLike(params.busca.trim().slice(0, MAX_BUSCA));
    // Mesmas colunas exibidas na tabela do Histórico — fonte pagadora, procedimento e
    // motivo entram aqui porque cp/tp/fmg/fi já são LEFT JOIN 1:1 (ver comentário acima
    // da função), tanto na listagem quanto na contagem.
    const likeBusca = [
      like('p.NomPaciente'),
      like('r.CodRequisicao'),
      like('r.NumGuiaConvenio'),
      like('fi.NomFantasia'),
      like('fi.RazaoSocial'),
      like('tp.Codigo'),
      like('tp.Descricao'),
      like('fmg.Descricao'),
      like('frp.DesMotivoGlosa'),
    ];
    valores.push(...likeBusca.map(() => termo));
    condicoes.push(`(${likeBusca.join(' OR ')})`);
  }

  return { where: condicoes.join(' AND '), valores };
}

const SQL_LISTA_GLOSAS_LEGADO = `
  SELECT frp.IdRequisicaoProcedimento, r.IdRequisicao, r.CodRequisicao,
         r.NumGuiaConvenio, p.NomPaciente,
         DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
         tp.Codigo AS ProcCodigo, tp.Descricao AS ProcDescricao,
         frp.ValorLiquido,
         frp.IdMotivoGlosa, frp.DesMotivoGlosa,
         fmg.Codigo AS MotivoCodigo, fmg.Descricao AS MotivoDescricao,
         r.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial
    FROM requisicao r
    JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
    JOIN fatlote fl ON fl.IdLote = r.Lote
    LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
   WHERE %WHERE%
   ORDER BY r.DtaSolicitacao DESC, frp.IdRequisicaoProcedimento DESC
   LIMIT %LIMIT% OFFSET %OFFSET%`;

function normalizarGlosaLegado(
  linha: mysql.RowDataPacket,
  demonstrativo: Map<string, GlosaDemonstrativo>,
): GlosaRequisicaoLegado {
  return {
    idRequisicaoProcedimento: numero(linha.IdRequisicaoProcedimento),
    idRequisicao: numero(linha.IdRequisicao),
    codRequisicao: texto(linha.CodRequisicao),
    numGuiaConvenio: texto(linha.NumGuiaConvenio),
    paciente: texto(linha.NomPaciente),
    dtaSolicitacao: dataIso(linha.DtaSolicitacao),
    procedimentoCodigo: texto(linha.ProcCodigo),
    procedimentoDescricao: texto(linha.ProcDescricao),
    valor: numero(linha.ValorLiquido),
    idMotivoGlosa: inteiroOuNulo(linha.IdMotivoGlosa),
    motivoCodigo: inteiroOuNulo(linha.MotivoCodigo),
    motivoDescricao: texto(linha.MotivoDescricao),
    desMotivoGlosa: texto(linha.DesMotivoGlosa),
    ...(() => {
      const glosa = demonstrativo.get(chaveGlosaDemonstrativo(numero(linha.IdRequisicao), texto(linha.ProcCodigo)));
      return { codigoDemonstrativo: glosa?.codigos ?? null, valorGlosado: glosa?.valor ?? null };
    })(),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
    },
  };
}

/**
 * Glosas do legado (fatrequisicaoprocedimento com IdMotivoGlosa preenchido),
 * paginadas por período. Período obrigatório: sem ele a consulta varreria as
 * 23 mil linhas com motivo de glosa preenchido (ver risco 3 do design doc).
 */
export async function listarGlosasLegado(
  params: ListarGlosasLegadoParams,
): Promise<ListarGlosasLegadoResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;
  const { where, valores } = filtroGlosasLegado(params);

  const chave = chaveGlosasLegado(params);
  const temBusca = Boolean(params.busca?.trim());
  const cacheHit = params.ignorarCache ? null : daCache(cacheGlosasLegado, chave, temBusca);
  if (cacheHit) return cacheHit;

  return comConexao('listarGlosasLegado', async (conn) => {
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n
         FROM requisicao r
         JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
         JOIN fatlote fl ON fl.IdLote = r.Lote
         LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
         LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
         LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
         LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
         LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = r.IdFontePagadora
        WHERE ${where}`,
      valores,
    );
    const registros = numero(contagem[0]?.n);

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA_GLOSAS_LEGADO
        .replace('%WHERE%', where)
        .replace('%LIMIT%', String(limite))
        .replace('%OFFSET%', String(deslocamento)),
      valores,
    );

    const demonstrativo = await glosasDoDemonstrativo(
      conn,
      linhas.map((linha) => numero(linha.IdRequisicao)),
    );


    return {
      glosas: linhas.map((linha) => normalizarGlosaLegado(linha, demonstrativo)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao'),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheGlosasLegado, chave, resultado);
    return resultado;
  });
}

// --- Lotes de recurso (fatloterecurso) — seção própria, sem período obrigatório ---

export interface ProcedimentoRecursoLegado {
  idProcedimento: number;
  idRequisicao: number;
  numGuia: string | null;
  valorRecurso: number;
  idMotivoGlosa: number | null;
  motivoDescricao: string | null;
  justificativa: string | null;
}

/**
 * `statusLabel` não deriva do código cru: não há tabela de label conhecida para
 * `fatloterecurso.Status` (risco 1 do design doc). Deriva das colunas de data.
 */
function statusLabelRecurso(linha: mysql.RowDataPacket): string {
  if (texto(linha.DtaCancelamento)) return 'Cancelado';
  if (texto(linha.DtaFinalizacao)) return 'Finalizado';
  if (texto(linha.DtaEnvio)) return 'Enviado';
  return 'Criado';
}

export interface LoteRecursoLegado {
  idLoteRecurso: number;
  status: number;
  statusLabel: string;
  dtaCriacao: string | null;
  dtaEnvio: string | null;
  dtaFinalizacao: string | null;
  dtaCancelamento: string | null;
  protocolo: string | null;
  protocoloRecursado: string | null;
  fontePagadora: { id: number | null; nome: string | null };
  valorTotal: number;
  qtdProcedimentos: number;
}

export interface ListarRecursosLegadoParams {
  status?: number;
  fontePagadoraId?: number;
  busca?: string;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só recursos de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhum. */
  fontesConsideradas?: number[];
}

export type ListarRecursosLegadoResultado =
  | { recursos: LoteRecursoLegado[]; meta: LotesMeta }
  | { erro: { status: number; mensagem: string } };

export type DetalharRecursoLegadoResultado =
  | { procedimentos: ProcedimentoRecursoLegado[] }
  | { erro: { status: number; mensagem: string } };

const cacheRecursosLegado = new Map<string, EntradaCache<ListarRecursosLegadoResultado>>();
const cacheDetalheRecurso = new Map<string, EntradaCache<DetalharRecursoLegadoResultado>>();

function chaveRecursosLegado(params: ListarRecursosLegadoParams): string {
  return `recursosLegado|${params.status ?? ''}|${params.fontePagadoraId ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

function filtroRecursosLegado(
  params: ListarRecursosLegadoParams,
): { where: string; valores: ParametroSql[] } {
  const condicoes: string[] = ['1=1'];
  const valores: ParametroSql[] = [];

  if (params.status !== undefined) {
    condicoes.push('lr.Status = ?');
    valores.push(params.status);
  }
  if (params.fontePagadoraId !== undefined) {
    condicoes.push('lr.IdFontePagadora = ?');
    valores.push(params.fontePagadoraId);
  }
  if (params.fontesConsideradas !== undefined) {
    if (params.fontesConsideradas.length === 0) {
      condicoes.push('1 = 0');
    } else {
      condicoes.push(`lr.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
      valores.push(...params.fontesConsideradas);
    }
  }
  if (params.busca !== undefined && params.busca.trim() !== '') {
    const termo = escaparLike(params.busca.trim().slice(0, MAX_BUSCA));
    const likeBusca: string[] = [];
    const adiciona = (sql: string): void => {
      likeBusca.push(sql);
      valores.push(termo);
    };
    adiciona(like('CAST(lr.IdLoteRecurso AS CHAR)'));
    adiciona(like('lr.Protocolo'));
    adiciona(like('lr.ProtocoloRecursado'));
    adiciona(like('fi.NomFantasia'));
    adiciona(like('fi.RazaoSocial'));
    adiciona(`EXISTS (SELECT 1 FROM fatloterecursoprocedimento lrpb
                       WHERE lrpb.IdLoteRecurso = lr.IdLoteRecurso AND ${like('lrpb.NumGuia')})`);
    condicoes.push(`(${likeBusca.join(' OR ')})`);
  }

  return { where: condicoes.join(' AND '), valores };
}

const SQL_LISTA_RECURSOS_LEGADO = `
  SELECT lr.IdLoteRecurso, lr.Status,
         DATE_FORMAT(lr.DtaCriacao,      '%Y-%m-%d') AS DtaCriacao,
         DATE_FORMAT(lr.DtaEnvio,        '%Y-%m-%d') AS DtaEnvio,
         DATE_FORMAT(lr.DtaFinalizacao,  '%Y-%m-%d') AS DtaFinalizacao,
         DATE_FORMAT(lr.DtaCancelamento, '%Y-%m-%d') AS DtaCancelamento,
         lr.Protocolo, lr.ProtocoloRecursado,
         lr.IdFontePagadora, fi.NomFantasia, fi.RazaoSocial,
         (SELECT COUNT(*) FROM fatloterecursoprocedimento lrp
           WHERE lrp.IdLoteRecurso = lr.IdLoteRecurso) AS QtdProcedimentos,
         (SELECT COALESCE(SUM(lrp.VlrRecurso), 0) FROM fatloterecursoprocedimento lrp
           WHERE lrp.IdLoteRecurso = lr.IdLoteRecurso) AS ValorTotal
    FROM fatloterecurso lr
    LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
   WHERE %WHERE%
   ORDER BY lr.DtaCriacao DESC, lr.IdLoteRecurso DESC
   LIMIT %LIMIT% OFFSET %OFFSET%`;

function normalizarRecursoLegado(linha: mysql.RowDataPacket): LoteRecursoLegado {
  const status = inteiroOuNulo(linha.Status) ?? 0;
  return {
    idLoteRecurso: numero(linha.IdLoteRecurso),
    status,
    statusLabel: statusLabelRecurso(linha),
    dtaCriacao: dataIso(linha.DtaCriacao),
    dtaEnvio: dataIso(linha.DtaEnvio),
    dtaFinalizacao: dataIso(linha.DtaFinalizacao),
    dtaCancelamento: dataIso(linha.DtaCancelamento),
    protocolo: texto(linha.Protocolo),
    protocoloRecursado: texto(linha.ProtocoloRecursado),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
    },
    valorTotal: numero(linha.ValorTotal),
    qtdProcedimentos: numero(linha.QtdProcedimentos),
  };
}

/**
 * Lotes de recurso (fatloterecurso). Só 425 linhas no total (levantamento do
 * design doc) — não precisa de período obrigatório como as glosas.
 */
export async function listarRecursosLegado(
  params: ListarRecursosLegadoParams,
): Promise<ListarRecursosLegadoResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;
  const { where, valores } = filtroRecursosLegado(params);

  const chave = chaveRecursosLegado(params);
  const temBusca = Boolean(params.busca?.trim());
  const cacheHit = params.ignorarCache ? null : daCache(cacheRecursosLegado, chave, temBusca);
  if (cacheHit) return cacheHit;

  return comConexao('listarRecursosLegado', async (conn) => {
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n
         FROM fatloterecurso lr
         LEFT JOIN fatinstituicao fi ON fi.IdInstituicao = lr.IdFontePagadora
        WHERE ${where}`,
      valores,
    );
    const registros = numero(contagem[0]?.n);

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      SQL_LISTA_RECURSOS_LEGADO
        .replace('%WHERE%', where)
        .replace('%LIMIT%', String(limite))
        .replace('%OFFSET%', String(deslocamento)),
      valores,
    );


    return {
      recursos: linhas.map(normalizarRecursoLegado),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        dadoAte: await dadoAte(conn, 'fatloterecurso', 'DtaCriacao'),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheRecursosLegado, chave, resultado);
    return resultado;
  });
}

const SQL_DETALHE_RECURSO = `
  SELECT lrp.IdProcedimento, lrp.IdRequisicao, lrp.NumGuia, lrp.VlrRecurso,
         lrp.IdMotivoGlosa, fmg.Descricao AS MotivoDescricao, lrp.Justificativa
    FROM fatloterecursoprocedimento lrp
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = lrp.IdMotivoGlosa
   WHERE lrp.IdLoteRecurso = ?
   ORDER BY lrp.IdProcedimento`;

/** Procedimentos de um lote de recurso, sob demanda ao expandir a linha —
 *  mesmo padrão de `detalharLote`. */
export async function detalharRecursoLegado(
  idLoteRecurso: number,
  ignorarCache = false,
): Promise<DetalharRecursoLegadoResultado> {
  const chave = `detalheRecurso|${idLoteRecurso}`;
  const cacheHit = ignorarCache ? null : daCache(cacheDetalheRecurso, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('detalharRecursoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_DETALHE_RECURSO, [idLoteRecurso]);

    const procedimentos: ProcedimentoRecursoLegado[] = linhas.map((linha) => ({
      idProcedimento: numero(linha.IdProcedimento),
      idRequisicao: numero(linha.IdRequisicao),
      numGuia: texto(linha.NumGuia),
      valorRecurso: numero(linha.VlrRecurso),
      idMotivoGlosa: inteiroOuNulo(linha.IdMotivoGlosa),
      motivoDescricao: texto(linha.MotivoDescricao),
      justificativa: texto(linha.Justificativa),
    }));

    return { procedimentos };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheDetalheRecurso, chave, resultado);
    return resultado;
  });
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

// --- Tarefas da requisição (modal do ícone de tarefas da aba Pendências) ---
// Todas as tarefas do apLIS da requisição, de qualquer setor. A maioria vai
// para um USUÁRIO (`IdDestinatario`), não para um setor (`CodSetor` vem nulo em
// ~99,8% das linhas, conferido em 27/10/2026), por isso o "Para" cai no setor
// e, sem ele, no usuário destinatário.

/** Tarefa do apLIS de uma requisição, em texto puro. */
export interface TarefaRequisicaoAplis {
  codTarefa: number;
  /** 'YYYY-MM-DD HH:MM' no horário do laboratório. */
  data: string | null;
  tipo: string | null;
  remetente: string | null;
  /** Setor de destino ou, sem setor, o usuário destinatário. */
  destino: string | null;
  mensagem: string | null;
  concluida: boolean;
  /** 'YYYY-MM-DD HH:MM'. */
  dataConclusao: string | null;
  obsConclusao: string | null;
}

export type ListarTarefasRequisicaoResultado =
  | { tarefas: TarefaRequisicaoAplis[] }
  | { erro: { status: number; mensagem: string } };

const ENTIDADES_HTML: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

// Só tags HTML conhecidas: a mensagem também é texto livre do operador, e um
// "valor < 50 e glosa > 10" não pode perder o trecho entre os sinais.
const TAG_HTML = /<\/?(?:a|b|i|u|p|br|hr|div|span|font|strong|em|small|center|img|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6])\b[^<>]*>/gi;

/** Código numérico de entidade (`&#233;`, `&#x27;`) → caractere; inválido fica como veio. */
function caractereDaEntidade(entidade: string, codigo: string): string {
  const n = codigo[1] === 'x' || codigo[1] === 'X' ? parseInt(codigo.slice(2), 16) : Number(codigo.slice(1));
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entidade;
}

/** A mensagem da tarefa às vezes traz HTML do próprio apLIS (ex.: link
 *  "Clique <a onclick=…>aqui</a>"). O modal e o card do recurso mostram texto
 *  puro: quebra de linha vira `\n`, as tags conhecidas somem e as entidades
 *  comuns são decodificadas. */
export function textoDaMensagemTarefa(html: string | null): string | null {
  if (html === null) return null;
  const limpo = html
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(TAG_HTML, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entidade, nome: string) => {
      if (nome.startsWith('#')) return caractereDaEntidade(entidade, nome);
      return ENTIDADES_HTML[nome.toLowerCase()] ?? entidade;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return limpo || null;
}

const SQL_TAREFAS_REQUISICAO = `
  SELECT t.CodTarefa, DATE_FORMAT(t.DtaInclusao, '%Y-%m-%d %H:%i') AS DtaInclusao,
         tt.DesTarefaTipo, ur.NomUsuario AS NomRemetente,
         COALESCE(s.NomSetor, ud.NomUsuario) AS Destino,
         t.MsgTarefa, t.Concluido,
         DATE_FORMAT(t.DtaConclusao, '%Y-%m-%d %H:%i') AS DtaConclusao, t.ObsConclusao
    FROM tarefa t
    LEFT JOIN tarefatipo tt ON tt.CodTarefaTipo = t.CodTarefaTipo
    LEFT JOIN autusuario ur ON ur.IdUsuario = t.IdRemetente
    LEFT JOIN autusuario ud ON ud.IdUsuario = t.IdDestinatario
    LEFT JOIN setor s ON s.CodSetor = t.CodSetor
   WHERE t.IdRequisicao = ?
   ORDER BY t.DtaInclusao DESC, t.CodTarefa DESC`;

/** Tarefas da requisição, da mais recente para a mais antiga. Sem cache: são
 *  poucas linhas por requisição e o modal abre sob demanda. */
export async function listarTarefasRequisicao(
  idRequisicao: number,
): Promise<ListarTarefasRequisicaoResultado> {
  return comConexao('listarTarefasRequisicao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_TAREFAS_REQUISICAO, [idRequisicao]);
    return {
      tarefas: linhas.map((linha) => ({
        codTarefa: numero(linha.CodTarefa),
        data: texto(linha.DtaInclusao),
        tipo: texto(linha.DesTarefaTipo),
        remetente: texto(linha.NomRemetente),
        destino: texto(linha.Destino),
        mensagem: textoDaMensagemTarefa(texto(linha.MsgTarefa)),
        concluida: numero(linha.Concluido) === 1,
        dataConclusao: texto(linha.DtaConclusao),
        obsConclusao: textoDaMensagemTarefa(texto(linha.ObsConclusao)),
      })),
    };
  });
}

// --- Imagens da requisição (requisicaoimagem) — usado pelo botão "Ver imagens" dos
// antigos históricos de glosas e recursos (glosas tem IdRequisicao na própria linha; recursos só no
// procedimento, ao expandir). Levantamento no banco (26/10/2026): ~1,2M linhas, mas a
// réplica só traz o blob (`Img`) e o `DtaImg` das fotos do tipo 10 (~24 mil); pedido,
// frasco, guia, CPF etc. ficam só no S3 do apLIS (../faturamento/s3Aplis.ts), de onde
// a rota do arquivo os busca. `disponivel` aqui diz só se a réplica tem o blob.

export interface ImagemRequisicaoLegado {
  id: number;
  nomeArquivo: string;
  extensao: string | null;
  tipo: number | null;
  /** Data em que o arquivo foi digitalizado/anexado — a réplica só a tem para o tipo 10. */
  data: string | null;
  disponivel: boolean;
}

export type ListarImagensRequisicaoLegadoResultado =
  | { imagens: ImagemRequisicaoLegado[] }
  | { erro: { status: number; mensagem: string } };

const SQL_LISTA_IMAGENS_REQUISICAO = `
  SELECT IdRequisicaoImagem, NomArquivo, ExtArquivo, Tipo,
         DATE_FORMAT(DtaImg, '%Y-%m-%d') AS DtaImg,
         (Img IS NOT NULL) AS Disponivel
    FROM requisicaoimagem
   WHERE IdRequisicao = ? AND Inativo = 0
   ORDER BY IdRequisicaoImagem`;

/** Só metadados — sem o blob, que pode ser grande e só é buscado ao abrir a imagem. */
export async function listarImagensRequisicaoLegado(
  idRequisicao: number,
): Promise<ListarImagensRequisicaoLegadoResultado> {
  return comConexao('listarImagensRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_LISTA_IMAGENS_REQUISICAO, [idRequisicao]);
    const imagens: ImagemRequisicaoLegado[] = linhas.map((linha) => ({
      id: numero(linha.IdRequisicaoImagem),
      nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${numero(linha.IdRequisicaoImagem)}`,
      extensao: texto(linha.ExtArquivo),
      tipo: inteiroOuNulo(linha.Tipo),
      data: dataIso(linha.DtaImg),
      disponivel: Boolean(linha.Disponivel),
    }));
    return { imagens };
  });
}

export interface ArquivoImagemRequisicaoLegado {
  /** null quando a réplica não tem o blob — o arquivo pode estar no S3 do apLIS. */
  bytes: Buffer | null;
  extensao: string | null;
  nomeArquivo: string;
  /** Requisição dona da imagem: a rota confere se ela está na foto de glosas (S-12). */
  idRequisicao: number;
}

export type BuscarImagemRequisicaoLegadoResultado =
  | { arquivo: ArquivoImagemRequisicaoLegado | null }
  | { erro: { status: number; mensagem: string } };

const SQL_ARQUIVO_IMAGEM_REQUISICAO = `
  SELECT Img, ExtArquivo, NomArquivo, IdRequisicao
    FROM requisicaoimagem
   WHERE IdRequisicaoImagem = ? AND Inativo = 0`;

/** `arquivo: null` quando o id não existe/está inativo; `bytes: null` quando a
 *  réplica não tem o blob (só o tipo 10 vem com ele). */
export async function buscarImagemRequisicaoLegado(
  idRequisicaoImagem: number,
): Promise<BuscarImagemRequisicaoLegadoResultado> {
  return comConexao('buscarImagemRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_ARQUIVO_IMAGEM_REQUISICAO, [
      idRequisicaoImagem,
    ]);
    const linha = linhas[0];
    if (!linha) return { arquivo: null };
    return {
      arquivo: {
        bytes: (linha.Img as Buffer | null) ?? null,
        extensao: texto(linha.ExtArquivo),
        nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${idRequisicaoImagem}`,
        idRequisicao: numero(linha.IdRequisicao),
      },
    };
  });
}
