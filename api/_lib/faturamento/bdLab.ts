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
import { STATUS_FOTO } from './recursoGlosa.js';
import type { RequisicaoGlosaAplis } from './recursoGlosa.js';
import type { LoteEnviado } from './calendarioEnvios.js';
import type { LinhaFaturada } from './indicadoresFaturamento.js';
import type { ConvenioRecebido, ConvenioSemLote } from './pontuacaoSetor.js';
import type { EnvioMensalConvenio } from '../../../src/modules/faturamento/utils/comparativos.js';
import type { LinhaSlaRequisicao } from '../../../src/modules/faturamento/utils/slaFaturamento.js';
import {
  EVENTOS_NAO_COBRAVEIS,
  EVENTOS_NAO_COBRAVEIS_PARTICULAR,
  ID_FONTE_PAGADORA_CORTESIA,
  ID_FONTE_PAGADORA_PARTICULAR,
  STATUS_LOTE_NAO_FATURADO,
} from '../../../src/modules/faturamento/utils/regrasCobranca.js';
import type { LinhaConversaoRequisicao } from '../../../src/modules/faturamento/utils/conversaoRequisicoes.js';
import type { GlosaMensal } from '../../../src/modules/faturamento/utils/glosaPorMes.js';
import type { ProcedimentoGlosado } from '../../../src/modules/faturamento/utils/rankingCodigosGlosa.js';
import type {
  CobrancaAplis,
  LinhaCobranca,
  LinhaTesteExame,
  VinculoCobrancaExame,
} from './cobrancasTestesAplis.js';

/** Timeout de conexão. O túnel pode estar fora do ar; falha rápido. */
const CONNECT_TIMEOUT_MS = 8_000;

export const MAX_TAMANHO = 200;
export const TAMANHO_PADRAO = 50;
/** Teto de lotes por título — compartilhado entre a criação (titulo-criar) e a
 *  revalidação ao vivo do envio (titulo-lotes-envio), que nunca recebe mais
 *  lotes do que um título pode ter tido na criação. */
export const MAX_LOTES_TITULO = 50;
/** Teto do termo de busca: ele vira 7 predicados LIKE, não faz sentido aceitar texto longo. */
export const MAX_BUSCA = 100;

// Tabela de código STLOT ("Status de Lote") do apLIS, lida de tabelacodigoitem.
// `fatlote.Status` guarda só o número. Os códigos 9 a 14 foram criados no apLIS
// em outubro de 2026 (conferido em 30/10/2026); a lista precisa acompanhar a tabela.
export const STLOT_LABELS: Record<number, string> = {
  1: 'Em Processamento',
  2: 'Conciliação',
  3: 'Faturado',
  4: 'Recebido',
  5: 'Cancelado',
  6: 'Exportado TOTVS',
  7: 'Recebido - parcial',
  8: 'Prejuízo',
  9: 'Glosado',
  10: 'Devolvido',
  11: 'Cobrado',
  12: 'NFe Emitida',
  13: 'Aguardando Laudo',
  14: 'Aguardando Data para Envio',
};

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

export function bdLabConfigurado(): boolean {
  return Boolean(process.env.DB_HOST?.trim() && process.env.DB_USER?.trim());
}

// ── Conexões ────────────────────────────────────────────────────────────────
// Pool em vez de uma conexão nova por consulta: pelo túnel ngrok, abrir a
// conexão MySQL custava ~850 ms (medido 24/09), mais que a consulta. O pool vive
// no módulo, então sobrevive entre requisições enquanto o processo estiver de pé
// (servidor de dev do Vite, instância "quente" da Vercel) e só a primeira busca
// paga o handshake.
//
// Cuidados com o túnel:
//   - keep-alive de TCP, para o ngrok não derrubar a conexão parada;
//   - `idleTimeout` fecha a conexão ociosa por conta própria antes disso;
//   - se mesmo assim uma conexão do pool chegar morta, `comConexao` a descarta e
//     tenta de novo UMA vez com outra (só leitura, repetir é seguro).
// Poucas conexões: são no máximo 2–3 consultas simultâneas por tela, e o servidor
// aceita 151 no total.
const POOL_LIMITE = 3;
const POOL_OCIOSO_MS = 60_000;

let pool: mysql.Pool | null = null;

function obterPool(): mysql.Pool {
  pool ??= mysql.createPool({
    host: (process.env.DB_HOST ?? '').trim(),
    port: Number((process.env.DB_PORT ?? '3306').trim()),
    user: (process.env.DB_USER ?? '').trim(),
    password: (process.env.DB_PASSWORD ?? '').trim(),
    database: (process.env.DB_NAME ?? 'lab').trim(),
    charset: 'utf8mb4',
    connectTimeout: CONNECT_TIMEOUT_MS,
    connectionLimit: POOL_LIMITE,
    maxIdle: POOL_LIMITE,
    idleTimeout: POOL_OCIOSO_MS,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
  });
  return pool;
}

/** Erro de conexão caída (túnel reiniciado, conexão ociosa derrubada), não de SQL. */
function conexaoCaiu(err: unknown): boolean {
  const codigo = (err as { code?: string } | null)?.code ?? '';
  return ['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED']
    .includes(codigo) || /closed state|connection lost/i.test(String((err as Error)?.message ?? ''));
}

/**
 * Roda `consulta` com uma conexão do pool e sempre a devolve. Nunca lança: erro de
 * túnel/consulta volta como `{ erro }`, mesmo contrato do cliente antigo. Conexão
 * que caiu é destruída (não volta ao pool) e a consulta roda de novo uma vez.
 */
export async function comConexao<T>(
  rotulo: string,
  consulta: (conn: mysql.Connection) => Promise<T>,
): Promise<T | { erro: { status: number; mensagem: string } }> {
  if (!bdLabConfigurado()) {
    return { erro: { status: 502, mensagem: 'Banco do laboratório não configurado (DB_HOST/DB_USER).' } };
  }
  for (let tentativa = 1; ; tentativa += 1) {
    let conn: mysql.PoolConnection | null = null;
    try {
      conn = await obterPool().getConnection();
      const resultado = await consulta(conn);
      conn.release();
      return resultado;
    } catch (err) {
      const caiu = conexaoCaiu(err);
      if (conn) {
        if (caiu) conn.destroy();
        else conn.release();
      }
      if (caiu && tentativa === 1) continue;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[faturamento/bdLab] ${rotulo}: ${msg}`);
      return { erro: { status: 502, mensagem: 'Não foi possível consultar o banco do laboratório.' } };
    }
  }
}

// "Data do dado mais recente" de cada tabela (o rodapé "backup atualizado até…"):
// o backup roda uma vez por dia, então não precisa de uma ida ao túnel a cada
// listagem. Cache por tabela, 30 min.
const TTL_DADO_ATE = 30 * 60_000;
const cacheDadoAte = new Map<string, { valor: string | null; ts: number }>();

/** 'YYYY-MM-DD', ou 'YYYY-MM-DD HH:MM' com `comHora`. */
async function dadoAte(
  conn: mysql.Connection,
  tabela: 'fatlote' | 'requisicao' | 'fatloterecurso' | 'tarefa',
  coluna: 'DtaCriacao' | 'DtaSolicitacao' | 'DtaInclusao',
  comHora = false,
): Promise<string | null> {
  const chave = `${tabela}.${coluna}${comHora ? '.hora' : ''}`;
  const cache = cacheDadoAte.get(chave);
  if (cache && Date.now() - cache.ts <= TTL_DADO_ATE) return cache.valor;
  const formato = comHora ? '%Y-%m-%d %H:%i' : '%Y-%m-%d';
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT DATE_FORMAT(MAX(${coluna}), '${formato}') AS mx FROM ${tabela}`,
    [],
  );
  const valor = dataIso(linhas[0]?.mx);
  cacheDadoAte.set(chave, { valor, ts: Date.now() });
  return valor;
}

/** DECIMAL/BIGINT vêm como string no mysql2. */
function numero(bruto: unknown): number {
  if (bruto === null || bruto === undefined || bruto === '') return 0;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : 0;
}

function inteiroOuNulo(bruto: unknown): number | null {
  if (bruto === null || bruto === undefined || bruto === '') return null;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : null;
}

/** Trata '' como ausente: várias colunas do apLIS guardam string vazia em vez de NULL. */
function texto(bruto: unknown): string | null {
  if (bruto === null || bruto === undefined) return null;
  const s = String(bruto).trim();
  return s === '' ? null : s;
}

// Datas já saem 'YYYY-MM-DD' do MySQL; só normaliza o vazio.
const dataIso = texto;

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

/** Tipos que o `execute` do mysql2 aceita como bind — só isto entra nas consultas. */
type ParametroSql = string | number;

// Cache em memória das consultas. Em Vercel Serverless a instância sobrevive entre
// requisições enquanto está quente; o TTL evita servir dado velho demais (o backup
// atrasa ~1 dia, então 3 min é seguro). As buscas com termo textual têm TTL mais curto
// porque o operador espera resposta imediata ao digitar.
interface EntradaCache<T> { resultado: T; ts: number; }
const cacheLotes = new Map<string, EntradaCache<ListarLotesResultado>>();
const cacheDetalhe = new Map<string, EntradaCache<DetalharLoteResultado>>();
const TTL_PADRAO = 3 * 60_000; // 3 min
const TTL_BUSCA = 60_000;      // 1 min quando há termo de busca
const MAX_ENTRADAS = 128;

function chaveListar(params: ListarLotesParams): string {
  return `lotes|${params.periodoIni ?? ''}|${params.periodoFim ?? ''}|${params.idLote ?? ''}|${(params.idsLote ?? []).join('.')}|${params.statusLote ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${params.busca ?? ''}|${params.somenteProtocoloDuplicado ? 1 : 0}|${params.comProtocoloDuplicado ? 1 : 0}|${(params.fontesConsideradas ?? []).join('.')}|${params.idFontePagadora ?? ''}|${params.codEventoFatur ?? ''}`;
}

function doCache<T>(cache: Map<string, EntradaCache<T>>, chave: string, resultado: T): void {
  if (cache.size >= MAX_ENTRADAS) {
    const primeira = cache.keys().next().value;
    if (primeira !== undefined) cache.delete(primeira);
  }
  cache.set(chave, { resultado, ts: Date.now() });
}

function daCache<T>(cache: Map<string, EntradaCache<T>>, chave: string, temBusca: boolean): T | null {
  const entrada = cache.get(chave);
  if (!entrada) return null;
  const ttl = temBusca ? TTL_BUSCA : TTL_PADRAO;
  if (Date.now() - entrada.ts > ttl) {
    cache.delete(chave);
    return null;
  }
  return entrada.resultado;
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

// O termo de busca é sempre bind (`?`), então não há injeção — mas `%` e `_` digitados
// pelo operador continuariam valendo como curinga do LIKE: buscar "%" traria todos os
// lotes e "_" casaria qualquer caractere. O escape usa `!` em vez de `\` para não
// depender do sql_mode do servidor (com NO_BACKSLASH_ESCAPES ligado, `\` é literal).
const ESCAPE_BUSCA = '!';

function escaparLike(termo: string): string {
  return termo.replace(/[!%_]/g, (c) => `${ESCAPE_BUSCA}${c}`);
}

/** Predicado LIKE de busca sobre `expressao`, ignorando acento e caixa. Consome um `?`. */
function like(expressao: string): string {
  return `${expressao} COLLATE utf8mb4_unicode_ci LIKE CONCAT('%', ?, '%') ESCAPE '${ESCAPE_BUSCA}'`;
}

/** Predicado "o lote `l` tem ao menos uma requisição neste Status Faturamento"
 *  (`requisicao.CodEventoFatur`). Consome um `?`. Entra pelo índice de
 *  requisicao.Lote, como os EXISTS da busca textual. Compartilhado pela aba
 *  Faturas (`filtroLotes`) e pela de Pendências (`listarLotesPendentes`). */
function filtroEventoFatur(): string {
  return 'EXISTS (SELECT 1 FROM requisicao rf WHERE rf.Lote = l.IdLote AND rf.CodEventoFatur = ?)';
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
// Resumo do "Status Faturamento" do lote `l`: 'codigo:qtd' por status, separados
// por vírgula, mais frequente primeiro — decodificado por `statusFaturamentoResumo`.
// Conta só requisição com procedimento cobrado, como QtdRequisicoes, então as
// quantidades somam o mesmo número da coluna Requisições. Compartilhado pela aba
// Faturas (SQL_LISTA) e pela de Pendências (listarLotesPendentes).
//
// COALESCE(...,0): requisicao.CodEventoFatur é nulável; sem isto o GROUP_CONCAT
// descarta silenciosamente o grupo NULL (comportamento padrão do MySQL) e a soma
// das quantidades divergiria de QtdRequisicoes. 0 nunca é um CodEvento real (a
// tabela começa em 1). ~33 status × 'cc:nnnn,' cabem folgados no
// group_concat_max_len padrão (1024).
const SQL_RESUMO_EVENTO_FATUR = `(SELECT GROUP_CONCAT(CONCAT(t.CodEventoFatur, ':', t.Qtd) ORDER BY t.Qtd DESC SEPARATOR ',')
     FROM (
       SELECT COALESCE(r.CodEventoFatur, 0) AS CodEventoFatur, COUNT(*) AS Qtd
         FROM requisicao r
        WHERE r.Lote = l.IdLote
          AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)
        GROUP BY COALESCE(r.CodEventoFatur, 0)
     ) t)`;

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
// O apLIS guarda a glosa em dois lugares (achado de 24/09, lote 6485 da CASSI):
//   1. na requisição — fatrequisicaoprocedimento.IdMotivoGlosa (catálogo
//      `fatmotivoglosa`, com Codigo/Descricao) e DesMotivoGlosa (texto livre);
//   2. no demonstrativo de pagamento importado do convênio —
//      fatdemonstrativoguiaprocedimento.CodGlosa/DesGlosa/VlrGlosa.
// Na prática o (1) vem incompleto: no 6485 as 3 glosas têm IdMotivoGlosa NULL e
// só "3292" digitado no texto, código que nem existe no catálogo; o 3292 certo
// está no demonstrativo. Por isso o código é resolvido nesta ordem.

export interface GlosaResolvida {
  /** Código da glosa (ex.: "3292"), ou null quando nenhuma fonte tem. */
  codigo: string | null;
  descricao: string | null;
  /** Valor glosado: `VlrGlosa` do demonstrativo; sem demonstrativo, o que ficou
   *  sem receber depois do retorno da operadora (cobrado − recebido). null quando
   *  a operadora ainda não retornou — aí não dá para separar glosa de atraso. */
  valor: number | null;
}

/** Glosa do demonstrativo de um procedimento: códigos distintos, a descrição e o
 *  valor glosado (do demonstrativo mais recente — ver `glosasDoDemonstrativo`). */
interface GlosaDemonstrativo {
  codigos: string;
  descricao: string | null;
  valor: number;
}

const SO_DIGITOS = /^\d+$/;

/** Resolve código e descrição da glosa: código do demonstrativo → código do
 *  catálogo → texto livre quando ele é só um número. A descrição prefere o
 *  catálogo, depois o texto livre (se não for só o código), depois o demonstrativo.
 *  Pura, exportada para teste. */
export function resolverCodigoGlosa(fontes: {
  demonstrativo: GlosaDemonstrativo | null;
  motivoCodigo: number | null;
  motivoDescricao: string | null;
  desMotivoGlosa: string | null;
  /** `valor − valorRecebido` quando a operadora já retornou; senão null. */
  valorNaoRecebido?: number | null;
}): GlosaResolvida {
  const des = fontes.desMotivoGlosa;
  const desEhCodigo = des !== null && SO_DIGITOS.test(des);
  const desDemonstrativo = fontes.demonstrativo?.descricao ?? null;
  return {
    codigo:
      fontes.demonstrativo?.codigos
      ?? (fontes.motivoCodigo !== null ? String(fontes.motivoCodigo) : null)
      ?? (desEhCodigo ? des : null),
    descricao:
      fontes.motivoDescricao
      ?? (des !== null && !desEhCodigo ? des : null)
      ?? (desDemonstrativo !== null && !SO_DIGITOS.test(desDemonstrativo) ? desDemonstrativo : null),
    valor: fontes.demonstrativo?.valor ?? fontes.valorNaoRecebido ?? null,
  };
}

/** Houve glosa de fato no procedimento? Demonstrativo com valor glosado sempre
 *  conta. Motivo/texto na requisição só conta se o procedimento NÃO foi recebido
 *  integralmente — o apLIS deixa texto de glosa em procedimento pago por inteiro
 *  (no 6485, "QUANTIDADE SOLICITADA… ACIMA DA AUTORIZADA" com 100% recebido), e
 *  mostrar isso como glosa é alarme falso. Pura, exportada para teste. */
export function procedimentoTemGlosa(p: {
  temDemonstrativo: boolean;
  idMotivoGlosa: number | null;
  desMotivoGlosa: string | null;
  valor: number;
  valorRecebido: number;
  dtaRecebido: string | null;
}): boolean {
  if (p.temDemonstrativo) return true;
  if (p.idMotivoGlosa === null && p.desMotivoGlosa === null) return false;
  const recebidoIntegral = p.dtaRecebido !== null && p.valorRecebido >= p.valor;
  return !recebidoIntegral;
}

function chaveGlosaDemonstrativo(idRequisicao: number, codigoProcedimento: string | null): string {
  return `${idRequisicao}|${codigoProcedimento ?? ''}`;
}

/**
 * Glosas do demonstrativo de pagamento das requisições informadas, por
 * requisição + código do procedimento (o demonstrativo não guarda o
 * IdRequisicaoProcedimento; o par casa 1:1 nos casos conferidos).
 *
 * Uma consulta só para a lista inteira, nunca subconsulta por linha:
 * fatdemonstrativoguia.IdRequisicao não tem índice (~240 mil guias), então cada
 * consulta é uma varredura da tabela — ~0,8 s medido, aceitável uma vez por
 * lote/página (e cacheado junto), inviável por procedimento.
 *
 * Só guia com glosa de valor (`VlrGlosa > 0`) de demonstrativo ativo. O mesmo
 * demonstrativo costuma ser reimportado (10 mil pares repetidos), quase sempre
 * com o mesmo código; os ~340 que divergem saem com os códigos juntos.
 */
async function glosasDoDemonstrativo(
  conn: mysql.Connection,
  idsRequisicao: number[],
): Promise<Map<string, GlosaDemonstrativo>> {
  const mapa = new Map<string, GlosaDemonstrativo>();
  const ids = [...new Set(idsRequisicao.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return mapa;
  // Linhas cruas, mais recente primeiro: o valor soma só as linhas do
  // demonstrativo mais recente de cada procedimento — somar as reimportações
  // contaria a mesma glosa duas vezes. Os códigos juntam todos os demonstrativos.
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT g.IdRequisicao, p.Codigo, p.CodGlosa, NULLIF(TRIM(p.DesGlosa), '') AS DesGlosa,
            p.VlrGlosa, g.IdDemonstrativo
       FROM fatdemonstrativoguia g
       JOIN fatdemonstrativo d ON d.IdDemonstrativo = g.IdDemonstrativo
       JOIN fatdemonstrativoguiaprocedimento p ON p.IdGuia = g.IdGuia
      WHERE g.IdRequisicao IN (${ids.map(() => '?').join(', ')})
        AND p.CodGlosa IS NOT NULL
        AND p.VlrGlosa > 0
        AND COALESCE(d.Inativo, 0) = 0
      ORDER BY d.DtaImportacao DESC, g.IdDemonstrativo DESC`,
    ids,
  );
  const acumulado = new Map<string, { codigos: Set<string>; descricao: string | null; valor: number; demonstrativo: number }>();
  for (const linha of linhas) {
    const chave = chaveGlosaDemonstrativo(numero(linha.IdRequisicao), texto(linha.Codigo));
    const idDemonstrativo = numero(linha.IdDemonstrativo);
    let item = acumulado.get(chave);
    if (!item) {
      item = { codigos: new Set(), descricao: null, valor: 0, demonstrativo: idDemonstrativo };
      acumulado.set(chave, item);
    }
    item.codigos.add(String(numero(linha.CodGlosa)));
    item.descricao ??= texto(linha.DesGlosa);
    if (idDemonstrativo === item.demonstrativo) {
      item.valor = Math.round((item.valor + numero(linha.VlrGlosa)) * 100) / 100;
    }
  }
  for (const [chave, item] of acumulado) {
    mapa.set(chave, {
      codigos: [...item.codigos].sort((a, b) => Number(a) - Number(b)).join(', '),
      descricao: item.descricao,
      valor: item.valor,
    });
  }
  return mapa;
}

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

/** Pendente = ValorRecebido < ValorLiquido (issue 09: inclui glosa integral, VR = 0).
 *  `valorPendente` é `valorLiquido - valorRecebido`, nunca negativo. Exportada pura
 *  para teste direto, sem precisar de uma linha de mysql2 ou conexão de banco. */
export function calcularPendenciaProcedimento(
  valorLiquido: number,
  valorRecebido: number,
): { pendente: boolean; valorPendente: number } {
  const pendente = valorRecebido < valorLiquido;
  const valorPendente = pendente ? Math.round((valorLiquido - valorRecebido) * 100) / 100 : 0;
  return { pendente, valorPendente };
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

// --- Códigos de glosa das requisições (aba Comparativos → ranking de códigos, issue 05) ---
// Os mesmos procedimentos e a mesma resolução de código da tela do lote
// (`resolverCodigoGlosa`), por requisição e sem o paciente.

export type GlosasDasRequisicoesResultado =
  | { porRequisicao: Map<number, ProcedimentoGlosado[]> }
  | { erro: { status: number; mensagem: string } };

/** Requisições por consulta: a lista vai em `IN (...)`, e o demonstrativo varre a tabela uma vez por bloco. */
const REQUISICOES_POR_CONSULTA = 2000;

const SQL_GLOSAS_DAS_REQUISICOES = `
  SELECT frp.IdRequisicao, tp.Codigo, tp.Descricao,
         frp.ValorLiquido, frp.ValorRecebido,
         DATE_FORMAT(frp.DtaRecebido, '%Y-%m-%d') AS DtaRecebido,
         frp.DesMotivoGlosa, frp.IdMotivoGlosa,
         fmg.Codigo AS MotivoGlosaCodigo, fmg.Descricao AS MotivoGlosaDescricao
    FROM fatrequisicaoprocedimento frp
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
   WHERE frp.IdRequisicao IN (__IDS__)
   ORDER BY frp.IdRequisicao, tp.Codigo`;

/** Procedimentos com sinal de glosa de cada requisição, com o código resolvido. Requisição sem nenhum fica de fora. */
export async function glosasDasRequisicoes(idsRequisicao: number[]): Promise<GlosasDasRequisicoesResultado> {
  const ids = [...new Set(idsRequisicao.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porRequisicao: new Map() };

  return comConexao('glosasDasRequisicoes', async (conn) => {
    const porRequisicao = new Map<number, ProcedimentoGlosado[]>();
    for (let i = 0; i < ids.length; i += REQUISICOES_POR_CONSULTA) {
      const bloco = ids.slice(i, i + REQUISICOES_POR_CONSULTA);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        SQL_GLOSAS_DAS_REQUISICOES.replace('__IDS__', bloco.map(() => '?').join(', ')),
        bloco,
      );
      const demonstrativo = await glosasDoDemonstrativo(conn, bloco);
      for (const linha of linhas) {
        const idRequisicao = numero(linha.IdRequisicao);
        const codigo = texto(linha.Codigo);
        const valor = numero(linha.ValorLiquido);
        const valorRecebido = numero(linha.ValorRecebido);
        const dtaRecebido = dataIso(linha.DtaRecebido);
        const desMotivoGlosa = texto(linha.DesMotivoGlosa);
        const idMotivoGlosa = inteiroOuNulo(linha.IdMotivoGlosa);
        const glosaDemonstrativo = demonstrativo.get(chaveGlosaDemonstrativo(idRequisicao, codigo)) ?? null;
        // A requisição já é glosada (está no funil). Aqui não vale `procedimentoTemGlosa`: no recurso
        // pago o apLIS sobrescreve o recebido, e o procedimento "recebido por inteiro" sumiria. Conta
        // qualquer sinal de glosa, como em SQL_PROCEDIMENTOS_GLOSADOS.
        const temSinal = glosaDemonstrativo !== null || idMotivoGlosa !== null || desMotivoGlosa !== null
          || valorRecebido < valor;
        if (!temSinal) continue;
        const glosa = resolverCodigoGlosa({
          demonstrativo: glosaDemonstrativo,
          motivoCodigo: inteiroOuNulo(linha.MotivoGlosaCodigo),
          motivoDescricao: texto(linha.MotivoGlosaDescricao),
          desMotivoGlosa,
          valorNaoRecebido: dtaRecebido !== null ? calcularPendenciaProcedimento(valor, valorRecebido).valorPendente : null,
        });
        const lista = porRequisicao.get(idRequisicao) ?? [];
        lista.push({
          procedimento: codigo,
          procedimentoDescricao: texto(linha.Descricao),
          codigo: glosa.codigo,
          descricao: glosa.descricao,
          valor: glosa.valor,
          data: dtaRecebido,
        });
        porRequisicao.set(idRequisicao, lista);
      }
    }
    return { porRequisicao };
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

// ============================================================================
// ENVIOS POR CONVÊNIO — tabela agregada da aba "Envios" (issue 01)
// ============================================================================
// Uma linha por fonte pagadora com o total de lotes enviados a ela num período,
// sem paginar lote a lote: a escala de lotes no backup (dezenas de milhares) não
// permite somar na tela sobre páginas da listagem — a agregação roda no MySQL.

export interface ConvenioEnvioResumo {
  fontePagadoraId: number | null;
  nome: string | null;
  razaoSocial: string | null;
  qtdLotes: number;
  qtdRequisicoes: number;
  valorTotal: number;
  /** Soma de fatrequisicaoprocedimento.ValorRecebido (NULL/não retornado conta como 0). */
  valorRecebido: number;
  /** Soma de GREATEST(ValorLiquido - ValorRecebido, 0) por procedimento (mesma regra de
   *  calcularPendenciaProcedimento, aplicada por procedimento e depois somada — não é
   *  valorTotal - valorRecebido, que erra quando um procedimento é pago a mais e mascara
   *  a pendência de outro no mesmo convênio). */
  valorPendente: number;
}

/** "Enviados" — status default da aba Envios (issue 01): Conciliação + Faturado.
 *  Espelhado em src/modules/faturamento/types/index.ts, mesmo motivo de STLOT_LABELS
 *  (SPA e functions não compartilham pacote de tipos). */
export const STATUS_ENVIADOS_PADRAO = [2, 3];

export interface ListarEnviosPorConvenioParams {
  /** YYYY-MM-DD, sobre `fatlote.DtaCriacao` — mesmo campo que a aba Faturas filtra. */
  periodoIni: string;
  periodoFim: string;
  /** Códigos STLOT a incluir. Convênio sem nenhum lote nesses status/período
   *  simplesmente não aparece no resultado (não há linha "zerada" a filtrar). */
  statusLotes: number[];
  ignorarCache?: boolean;
}

export type ListarEnviosPorConvenioResultado =
  | { convenios: ConvenioEnvioResumo[] }
  | { erro: { status: number; mensagem: string } };

const cacheEnviosPorConvenio = new Map<string, EntradaCache<ListarEnviosPorConvenioResultado>>();

function chaveEnviosPorConvenio(params: ListarEnviosPorConvenioParams): string {
  return `enviosPorConvenio|${params.periodoIni}|${params.periodoFim}|${[...params.statusLotes].sort((a, b) => a - b).join(',')}`;
}

/**
 * Lotes do período/status agrupados por fonte pagadora, ordenado por valor total
 * decrescente.
 *
 * Duas agregações em camada: a subconsulta `lp` traz qtd. de requisições e valor
 * POR LOTE; a consulta externa soma isso por `IdFontePagadora`. Sem LIMIT — a tela
 * mostra todos os convênios com movimentação, não uma página.
 *
 * Diferente de `SQL_LISTA` (que usa subconsultas correlacionadas por lote, medidas
 * em 635ms para uma página de 200), aqui `rq` pré-agrega requisicao/
 * fatrequisicaoprocedimento por `Lote` numa ÚNICA consulta agrupada, restrita aos
 * lotes do período via `WHERE r.Lote IN (SELECT IdLote FROM fatlote WHERE ...)` —
 * sem isso, o custo de 2 subconsultas × N lotes do período (aqui sem paginação,
 * podendo ser milhares) escala mal o bastante para estourar o timeout da function
 * (era a causa provável do "Não foi possível consultar os envios por convênio.").
 * `COUNT(DISTINCT ... CASE ...)` reproduz a mesma regra de `SQL_LISTA`: só conta
 * requisição com ao menos uma linha em fatrequisicaoprocedimento.
 */
export async function listarEnviosPorConvenio(
  params: ListarEnviosPorConvenioParams,
): Promise<ListarEnviosPorConvenioResultado> {
  const chave = chaveEnviosPorConvenio(params);
  const cacheHit = params.ignorarCache ? null : daCache(cacheEnviosPorConvenio, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarEnviosPorConvenio', async (conn) => {
    const condicoes = [
      'l.DtaCriacao >= ?',
      'l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)',
      `l.Status IN (${params.statusLotes.map(() => '?').join(', ')})`,
    ];
    const valores: ParametroSql[] = [
      `${params.periodoIni} 00:00:00`,
      `${params.periodoFim} 00:00:00`,
      ...params.statusLotes,
    ];
    const where = condicoes.join(' AND ');
    // `where` aparece duas vezes no texto (filtro de `rq` e filtro externo de `l`) —
    // os valores entram na mesma ordem posicional dos `?` no SQL final.
    const valoresRepetidos = [...valores, ...valores];

    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT lp.IdFontePagadora AS IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              COUNT(*) AS QtdLotes,
              COALESCE(SUM(lp.QtdRequisicoes), 0) AS QtdRequisicoes,
              COALESCE(SUM(lp.ValorLote), 0) AS ValorTotal,
              COALESCE(SUM(lp.ValorRecebidoLote), 0) AS ValorRecebido,
              COALESCE(SUM(lp.ValorPendenteLote), 0) AS ValorPendente
         FROM (
           SELECT l.IdLote, l.IdFontePagadora,
                  COALESCE(rq.QtdRequisicoes, 0) AS QtdRequisicoes,
                  COALESCE(rq.ValorLote, 0) AS ValorLote,
                  COALESCE(rq.ValorRecebidoLote, 0) AS ValorRecebidoLote,
                  COALESCE(rq.ValorPendenteLote, 0) AS ValorPendenteLote
             FROM fatlote l
             LEFT JOIN (
               SELECT r.Lote,
                      COUNT(DISTINCT CASE WHEN frp.IdRequisicao IS NOT NULL THEN r.IdRequisicao END) AS QtdRequisicoes,
                      COALESCE(SUM(frp.ValorLiquido), 0) AS ValorLote,
                      COALESCE(SUM(frp.ValorRecebido), 0) AS ValorRecebidoLote,
                      COALESCE(SUM(GREATEST(frp.ValorLiquido - COALESCE(frp.ValorRecebido, 0), 0)), 0) AS ValorPendenteLote
                 FROM requisicao r
                 JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                WHERE r.Lote IN (SELECT IdLote FROM fatlote l WHERE ${where})
                GROUP BY r.Lote
             ) rq ON rq.Lote = l.IdLote
            WHERE ${where}
         ) lp
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = lp.IdFontePagadora
        GROUP BY lp.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial
        ORDER BY ValorTotal DESC`,
      valoresRepetidos,
    );

    return {
      convenios: linhas.map((linha) => {
        return {
          fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
          nome: texto(linha.NomFantasia),
          razaoSocial: texto(linha.RazaoSocial),
          qtdLotes: numero(linha.QtdLotes),
          qtdRequisicoes: numero(linha.QtdRequisicoes),
          valorTotal: numero(linha.ValorTotal),
          valorRecebido: numero(linha.ValorRecebido),
          valorPendente: numero(linha.ValorPendente),
        };
      }),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheEnviosPorConvenio, chave, resultado);
    return resultado;
  });
}

// ============================================================================
// VOLUME DE ENVIO POR CONVÊNIO E MÊS — aba Comparativos (faturamento-comparativos, issue 03)
// ============================================================================

export interface ListarVolumeEnvioMensalParams {
  /** YYYY-MM-DD, sobre `fatlote.DtaCriacao` — mesmo campo e mesmos status da aba Envios. */
  periodoIni: string;
  periodoFim: string;
  statusLotes: number[];
}

export type ListarVolumeEnvioMensalResultado =
  | { linhas: EnvioMensalConvenio[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Lotes, guias e valor por convênio e por mês de criação do lote, numa única consulta para
 * os 3 meses. Guia = número de guia do convênio distinto dentro do lote (`NumGuiaConvenio`
 * não vazio); lote sem guia preenchida conta como lote, com zero guias. Valor = soma do
 * `ValorLiquido` das requisições do lote, a mesma regra do `VlrLote` do apLIS (coluna
 * `Valor` de SQL_LISTA). Guias e valor são calculados por lote (subconsultas) e só depois
 * somados, para o JOIN das guias não multiplicar o valor. Sem cache: a tela tem "Tentar
 * novamente" e o mês de referência padrão já está fechado (issue 09).
 */
export async function listarVolumeEnvioMensal(
  params: ListarVolumeEnvioMensalParams,
): Promise<ListarVolumeEnvioMensalResultado> {
  return comConexao('listarVolumeEnvioMensal', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT t.Mes, t.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              COUNT(*) AS QtdLotes,
              SUM(t.QtdGuias) AS QtdGuias,
              SUM(t.Valor) AS Valor
         FROM (
           SELECT DATE_FORMAT(l.DtaCriacao, '%Y-%m') AS Mes, l.IdFontePagadora,
                  (SELECT COUNT(DISTINCT r.NumGuiaConvenio)
                     FROM requisicao r
                    WHERE r.Lote = l.IdLote AND COALESCE(r.NumGuiaConvenio, '') <> '') AS QtdGuias,
                  (SELECT COALESCE(SUM(frp.ValorLiquido), 0)
                     FROM requisicao r
                     JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                    WHERE r.Lote = l.IdLote) AS Valor
             FROM fatlote l
            WHERE l.DtaCriacao >= ?
              AND l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)
              AND l.Status IN (${params.statusLotes.map(() => '?').join(', ')})
         ) t
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = t.IdFontePagadora
        GROUP BY t.Mes, t.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial`,
      [`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`, ...params.statusLotes],
    );

    return {
      linhas: linhas.map((linha) => ({
        mes: String(linha.Mes),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        qtdLotes: numero(linha.QtdLotes),
        qtdGuias: numero(linha.QtdGuias),
        valor: numero(linha.Valor),
      })),
    };
  });
}

// ============================================================================
// SLA POR CONVÊNIO — aba Comparativos (faturamento-comparativos, issue 06)
// ============================================================================

// Marcos do SLA no apLIS (conferidos no banco em 12/11/2026):
//   evento 1 "Admissão" de `requisicaohistorico` (96% das requisições de ago–out/2026);
//   tarefa 34 "Envio de autorização" = envio da guia ao Faturamento: quem recebe a 34 cria
//   a 37 em 99,3% dos pares, e a 37 vem depois em 99,9% (set–nov/2026, 7.963 pares);
//   tarefas 37/44 "Recebido no Faturamento" (TIPOS_TAREFA_RECEBIDO_FATURAMENTO).
const COD_EVENTO_ADMISSAO = 1;
const TIPO_TAREFA_ENVIO_FATURAMENTO = 34;
// Lote cancelado (5) e em prejuízo (8) não conta como faturado (STATUS_LOTE_NAO_FATURADO,
// a mesma regra da conversão).

export interface ListarMarcosSlaParams {
  /** YYYY-MM-DD, sobre a data de faturado (fechamento do lote; sem ele, criação). */
  periodoIni: string;
  periodoFim: string;
}

export type ListarMarcosSlaResultado =
  | { linhas: LinhaSlaRequisicao[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Uma linha por requisição em lote faturado no período (fora cancelado, prejuízo e fonte
 * Particular), com os marcos do SLA. A regra (médias, fallbacks, descartes) é de
 * `montarSlaFaturamento`. Ago–out/2026: ~12 mil requisições em ~4 s; as subconsultas usam
 * os índices de `requisicaohistorico.IdRequisicao` e `tarefa.IdRequisicao`. Sem cache: a
 * tela tem "Tentar novamente".
 */
export async function listarMarcosSla(params: ListarMarcosSlaParams): Promise<ListarMarcosSlaResultado> {
  return comConexao('listarMarcosSla', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, l.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial,
              (SELECT DATE_FORMAT(MIN(h.DtaEvento), '%Y-%m-%d %H:%i') FROM requisicaohistorico h
                WHERE h.IdRequisicao = r.IdRequisicao AND h.CodEvento = ?) AS Admissao,
              DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d %H:%i') AS DtaSolicitacao,
              (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
                WHERE t.IdRequisicao = r.IdRequisicao AND t.CodTarefaTipo = ?) AS EnvioFaturamento,
              (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
                WHERE t.IdRequisicao = r.IdRequisicao
                  AND t.CodTarefaTipo IN (${TIPOS_TAREFA_RECEBIDO_FATURAMENTO.join(', ')})) AS RecebidoFaturamento,
              DATE_FORMAT(l.DtaFechamento, '%Y-%m-%d %H:%i') AS DtaFechamento,
              DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d %H:%i') AS DtaCriacao,
              DATE_FORMAT(s.DtaRecebido, '%Y-%m-%d') AS DtaRecebido, s.VlrRecebido
         FROM fatlote l
         JOIN requisicao r ON r.Lote = l.IdLote
         JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora AND fp.Particular = 0
         LEFT JOIN fatrequisicaostatus s ON s.IdRequisicao = r.IdRequisicao
        WHERE l.Status NOT IN (${STATUS_LOTE_NAO_FATURADO.map(() => '?').join(', ')})
          AND COALESCE(l.DtaFechamento, l.DtaCriacao) >= ?
          AND COALESCE(l.DtaFechamento, l.DtaCriacao) < DATE_ADD(?, INTERVAL 1 DAY)`,
      [
        COD_EVENTO_ADMISSAO,
        TIPO_TAREFA_ENVIO_FATURAMENTO,
        ...STATUS_LOTE_NAO_FATURADO,
        `${params.periodoIni} 00:00:00`,
        `${params.periodoFim} 00:00:00`,
      ],
    );

    return {
      linhas: linhas.map((linha) => ({
        idRequisicao: numero(linha.IdRequisicao),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        admissao: texto(linha.Admissao),
        solicitacao: texto(linha.DtaSolicitacao),
        envioFaturamento: texto(linha.EnvioFaturamento),
        recebidoFaturamento: texto(linha.RecebidoFaturamento),
        fechamentoLote: texto(linha.DtaFechamento),
        criacaoLote: texto(linha.DtaCriacao),
        recebimento: dataIso(linha.DtaRecebido),
        // DECIMAL vem como string do driver.
        valorRecebido: linha.VlrRecebido === null ? null : numero(linha.VlrRecebido),
      })),
    };
  });
}

// ============================================================================
// CONVERSÃO DE REQUISIÇÕES — aba Comparativos (faturamento-comparativos, issue 07)
// ============================================================================

export interface ListarRequisicoesConversaoParams {
  /** YYYY-MM-DD, sobre a data de solicitação (o recorte das Pendências). */
  periodoIni: string;
  periodoFim: string;
  /** Mesma whitelist da sub-aba "Sem lote"; lista vazia não qualifica nenhuma fonte. */
  fontesConsideradas: number[];
}

export type ListarRequisicoesConversaoResultado =
  | { linhas: LinhaConversaoRequisicao[] }
  | { erro: { status: number; mensagem: string } };

/**
 * Uma linha por requisição solicitada no período, com o que decide se ela é apta e se foi
 * faturada. A regra é de `montarConversaoRequisicoes`, por isso o SQL só recorta data e
 * whitelist. Ago–out/2026: ~12,8 mil requisições. Sem cache: a tela tem "Tentar novamente".
 */
export async function listarRequisicoesConversao(
  params: ListarRequisicoesConversaoParams,
): Promise<ListarRequisicoesConversaoResultado> {
  if (params.fontesConsideradas.length === 0) return { linhas: [] };

  return comConexao('listarRequisicoesConversao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdRequisicao, DATE_FORMAT(r.DtaSolicitacao, '%Y-%m') AS Mes,
              r.IdFontePagadora, fp.NomFantasia, fp.RazaoSocial, r.CodEvento,
              EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao) AS TemProcedimento,
              r.Lote IS NOT NULL AS TemLote, l.Status AS StatusLote,
              EXISTS (SELECT 1 FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
                       WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL) AS TemRpsAtivo
         FROM requisicao r
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
         LEFT JOIN fatlote l ON l.IdLote = r.Lote
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`,
      [`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`, ...params.fontesConsideradas],
    );

    return {
      linhas: linhas.map((linha) => ({
        idRequisicao: numero(linha.IdRequisicao),
        mes: texto(linha.Mes) ?? '',
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        nome: texto(linha.NomFantasia) ?? texto(linha.RazaoSocial),
        codEvento: inteiroOuNulo(linha.CodEvento),
        temProcedimento: numero(linha.TemProcedimento) === 1,
        temLote: numero(linha.TemLote) === 1,
        statusLote: inteiroOuNulo(linha.StatusLote),
        temRpsAtivo: numero(linha.TemRpsAtivo) === 1,
      })),
    };
  });
}

// ============================================================================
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
// RECEBIDOS NO MÊS — widget "Recebido no mês" do Dashboard de Contas a Receber
// ============================================================================
// Fonte: `fatrequisicaostatus.DtaRecebido`/`VlrRecebido` — as colunas "Data Rec.
// / Valor Rec." da tela de recebimento do apLIS, por requisição. É o recebimento
// MAIS NOVO de cada requisição: `DtaRecebido` é a data da última baixa e
// `VlrRecebido` o total recebido até ela (conferido 30/09 no lote 6053: bate
// linha a linha com a tela, inclusive a guia glosada que recebeu 383,93 de
// 818,77). `fathistorico` NÃO serve para isso: é log de evento e repete o valor
// acumulado a cada mudança de status.
//
// Consequência de usar o mais novo: uma requisição paga em duas vezes (ex.:
// recurso de glosa pago depois) entra inteira no mês da última baixa — é a
// regra pedida pelo setor, igual ao que a tela do apLIS mostra.
//
// Fonte pagadora pela REQUISIÇÃO (`requisicao.IdFontePagadora`), não pelo lote:
// assim particular/sem lote também aparece, e o cliente decide pela whitelist.
// Nas requisições com lote, as duas batem (3 divergências em 2026 inteiro).
// Agregado por (fonte, lote, competência) — sem nome de paciente, nada de PII
// sai daqui.
//
// Competência (pedido do financeiro, 29/10/2026): o recebido continua no mês em
// que o dinheiro entrou, mas cada linha diz a que mês ela se refere — um lote de
// setembro pago em outubro conta em outubro, marcado como "referente a 09". É o
// mês de criação do lote; requisição sem lote usa o mês da solicitação.

export interface RecebidoLoteMes {
  /** `fatinstituicao.IdInstituicao` — casa com `operadoras.aplis_id`. */
  fontePagadoraId: number | null;
  fontePagadoraNome: string | null;
  /** `fatlote.IdLote`; null para requisições sem lote (particular etc.). */
  idLote: number | null;
  qtdRequisicoes: number;
  valorRecebido: number;
  /** YYYY-MM-DD da baixa mais recente entre as requisições do grupo. */
  ultimoRecebimento: string | null;
  /** YYYY-MM a que o recebimento se refere: criação do lote, ou solicitação da
   *  requisição quando ela não tem lote. */
  competencia: string | null;
}

export interface ListarRecebidosMesParams {
  /** YYYY-MM-DD, primeiro e último dia do recorte sobre `DtaRecebido`. */
  desde: string;
  ate: string;
  ignorarCache?: boolean;
}

export type ListarRecebidosMesResultado =
  | { lotes: RecebidoLoteMes[] }
  | { erro: { status: number; mensagem: string } };

const cacheRecebidosMes = new Map<string, EntradaCache<ListarRecebidosMesResultado>>();

export async function listarRecebidosMes(params: ListarRecebidosMesParams): Promise<ListarRecebidosMesResultado> {
  const chave = `recebidosMes|${params.desde}|${params.ate}`;
  const cacheHit = params.ignorarCache ? null : daCache(cacheRecebidosMes, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarRecebidosMes', async (conn) => {
    // Medido 30/09 (setembro/2026, ~2.300 requisições): ~1,7 s pelo túnel.
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.IdFontePagadora, fp.NomFantasia,
              NULLIF(r.Lote, 0) AS IdLote,
              DATE_FORMAT(COALESCE(l.DtaCriacao, r.DtaSolicitacao), '%Y-%m') AS Competencia,
              COUNT(*) AS QtdRequisicoes,
              SUM(s.VlrRecebido) AS ValorRecebido,
              DATE_FORMAT(MAX(s.DtaRecebido), '%Y-%m-%d') AS UltimoRecebimento
         FROM fatrequisicaostatus s
         JOIN requisicao r ON r.IdRequisicao = s.IdRequisicao
         LEFT JOIN fatlote l ON l.IdLote = NULLIF(r.Lote, 0)
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = r.IdFontePagadora
        WHERE s.DtaRecebido >= ?
          AND s.DtaRecebido < DATE_ADD(?, INTERVAL 1 DAY)
          AND s.VlrRecebido > 0
        GROUP BY r.IdFontePagadora, fp.NomFantasia, NULLIF(r.Lote, 0), Competencia
        ORDER BY ValorRecebido DESC`,
      [`${params.desde} 00:00:00`, `${params.ate} 00:00:00`],
    );

    return {
      lotes: linhas.map((linha) => ({
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        fontePagadoraNome: texto(linha.NomFantasia),
        idLote: inteiroOuNulo(linha.IdLote),
        qtdRequisicoes: numero(linha.QtdRequisicoes),
        valorRecebido: numero(linha.ValorRecebido),
        ultimoRecebimento: texto(linha.UltimoRecebimento),
        competencia: texto(linha.Competencia),
      })),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheRecebidosMes, chave, resultado);
    return resultado;
  });
}

// ============================================================================
// PENDÊNCIAS — lotes sem NF/RPS fora da janela normal (aba "Pendências")
// ============================================================================
// Regra decidida com o financeiro: lote em status ativo (1 Em Processamento, 2
// Conciliação, 3 Faturado, 6 Exportado TOTVS, 7 Recebido - parcial), sem NF/RPS
// vinculado (`fatlote.IdRPS` nulo), criado até o fim do mês passado (M-1) — o mês
// corrente ainda está no fluxo normal de fechamento e não é pendência. Cancelado
// (5) e Prejuízo (8) nunca entram: não vão gerar NF.
//
// NÃO inclui Recebido (4), mesmo sem IdRPS. Achado do levantamento (ago/2026, ver
// docs/plans/faturamento/pendencias-nao-faturadas-design.md): 3.188 lotes
// "Recebidos" sem IdRPS, distribuídos de forma constante desde dez/2020 até hoje —
// não é um lote de migração isolado. Lotes "Recebidos" COM IdRPS, ao contrário, só
// aparecem a partir de out/2025. A leitura é que a nota fiscal desses lotes mais
// antigos foi emitida FORA do apLIS e nunca foi religada ao lote: o pagamento já
// aconteceu, só falta o vínculo — não é uma pendência de cobrança.
//
// O cutoff (fim de M-1) é calculado no PRÓPRIO MySQL a partir de CURDATE(), pelo
// mesmo motivo do DATE_FORMAT no resto do arquivo: calcular em Date do Node
// puxaria o fuso do processo (UTC no Vercel, America/Sao_Paulo em dev), e um
// request na virada do mês poderia decidir um cutoff diferente dependendo de onde
// rodou.

/** Um dos valores de `requisicao.CodEventoFatur` ("Status Faturamento" do apLIS,
 *  campo `autStatusFat` na tela de lá) presentes nas requisições do lote, com
 *  quantas requisições têm esse valor — ver `statusFaturamento` em `LotePendencia`. */
export interface StatusFaturamentoResumo {
  codigo: number;
  label: string;
  qtd: number;
}

export interface LotePendencia {
  idLote: number;
  status: number;
  statusLabel: string;
  dtaCriacao: string | null;
  valor: number;
  qtdRequisicoes: number;
  fontePagadora: { id: number | null; nome: string | null; razaoSocial: string | null };
  /** Resumo do "Status Faturamento" (`eventofatur`, por REQUISIÇÃO — não confundir
   *  com `status`/`statusLabel` acima, que é o STLOT do LOTE) das requisições do
   *  lote, mais frequente primeiro. Um lote pendente comumente mistura valores
   *  (ex.: a maioria "RECEBIDO" e algumas "GLOSA DEFINITIVA"), por isso é uma
   *  lista de contagens em vez de um valor único. */
  statusFaturamento: StatusFaturamentoResumo[];
}

export interface PendenciasMeta {
  pagina: number;
  tamanho: number;
  qtdPaginas: number;
  registros: number;
  /** Soma do valor de TODOS os lotes que casam o filtro, não só a página atual —
   *  é o número que o widget-resumo do Dashboard mostra. Só requisições
   *  faturáveis entram (ver `EVENTOS_NAO_COBRAVEIS`). */
  valorTotal: number;
  /** Fim de M-1 — data de corte da regra, calculada no MySQL a partir de CURDATE(). */
  cutoff: string;
  /** Requisições não faturáveis dentro desses lotes, fora de `valorTotal`. */
  naoFaturaveis: NaoFaturaveisResumo;
}

export interface ListarLotesPendentesParams {
  /** YYYY-MM-DD — limite inferior opcional. */
  desde?: string;
  /** YYYY-MM-DD — limite superior opcional; nunca ESTENDE o cutoff de M-1, só pode
   *  encurtar a janela (ver `ateEfetivo` em `listarLotesPendentes`). */
  ate?: string;
  /** YYYY-MM — mês de SOLICITAÇÃO das requisições (card do Dashboard). Diferente
   *  de `desde`/`ate`, que recortam pela criação do lote: aqui só entram — na
   *  lista, no valor e no resumo de não faturáveis — as requisições solicitadas
   *  nesse mês, e só os lotes que têm alguma delas. Um lote criado em setembro
   *  costuma trazer requisições de agosto, e somá-lo inteiro inflava o mês. */
  mesSolicitacao?: string;
  operadoraId?: number;
  /** Código STLOT — precisa estar em STATUS_PENDENCIA; validado no handler. */
  status?: number;
  /** "Status Faturamento" (`eventofatur.CodEvento`) — mesmo filtro de
   *  `ListarLotesParams.codEventoFatur`. */
  codEventoFatur?: number;
  pagina?: number;
  tamanho?: number;
  ignorarCache?: boolean;
  /** Whitelist de negócio (issue "fontes pagadoras consideradas para meta",
   *  03/09): quando presente, só lotes de fonte pagadora com `IdFontePagadora`
   *  nesta lista aparecem. Lista vazia não qualifica nenhum lote. */
  fontesConsideradas?: number[];
}

export type ListarLotesPendentesResultado =
  | { lotes: LotePendencia[]; meta: PendenciasMeta }
  | { erro: { status: number; mensagem: string } };

// Códigos STLOT que ainda podem virar uma NF — ver a nota da regra acima.
export const STATUS_PENDENCIA = [1, 2, 3, 6, 7];

/** Fim de M-1, calculado no MySQL a partir de CURDATE(), e o `ate` efetivo pra
 *  janela de lotes pendentes: o `ate` do cliente só pode ENCURTAR a janela, nunca
 *  estendê-la além do cutoff. Só `listarLotesPendentes` usa — Particulares e Sem
 *  lote vão até hoje (`limiteEAteEfetivoHoje`). */
async function cutoffEAteEfetivoM1(
  conn: mysql.Connection,
  ate: string | undefined,
): Promise<{ cutoff: string; ateEfetivo: string }> {
  const [cutoffLinhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT DATE_FORMAT(LAST_DAY(CURDATE() - INTERVAL 1 MONTH), '%Y-%m-%d') AS cutoff`,
    [],
  );
  const cutoff = String(cutoffLinhas[0]?.cutoff);
  const ateEfetivo = ate && ate < cutoff ? ate : cutoff;
  return { cutoff, ateEfetivo };
}

/** Hoje, calculado no MySQL a partir de CURDATE() (mesmo motivo do cutoff de M-1
 *  acima: não depender do fuso do processo Node), e o `ate` efetivo pras
 *  pendências por requisição (Particulares e Sem lote): o operador acompanha o
 *  mês corrente, e o `ate` do cliente continua só podendo ENCURTAR a janela. */
async function limiteEAteEfetivoHoje(
  conn: mysql.Connection,
  ate: string | undefined,
): Promise<{ limite: string; ateEfetivo: string }> {
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS limite`,
    [],
  );
  const limite = String(linhas[0]?.limite);
  const ateEfetivo = ate && ate < limite ? ate : limite;
  return { limite, ateEfetivo };
}

// `requisicao.CodEvento` que não pode ser faturado — a requisição não gera NF,
// então sai das três listas de Pendências (lotes, Particulares e Sem lote: lista
// e total) e vai para o resumo `naoFaturaveis`. Códigos conferidos em `evento` no
// banco real (19/10/2026):
//   8    Exame Cancelado
//   58   Aguarda resolução de não conformidade
//   64   Amostra DEVOLVIDA
//   1015 Amostra Aguardando Retirada pelo Paciente
//   1020 Aguardando DEVOLUÇÃO / RETIRADA
//   1023 Material Encaminhado p/ Descarte Definitivo
//   1037 Amostra Encaminhada p/ Descarte/Sem Contato com Paciente
//   1040 Requisição para pagamento no particular ("Requsição", com o erro de
//        digitação, no `evento`) — guia aberta num convênio mas que o paciente
//        paga no particular: não vai para lote do convênio (03/11/2026, 307 de
//        310 sem lote no banco).
// 1015 e 1020 entraram a pedido do financeiro (29/10/2026): mesmo sendo estados de
// espera, a amostra devolvida/retirada não é cobrada. 58 e 1040 entraram também a
// pedido do financeiro (03/11/2026); o 58 é espera, então a requisição volta para
// as Pendências sozinha quando a não conformidade é resolvida e o evento muda. 1034 (Aguardando descarte)
// continua fora. Comparado só com `CodEvento` (não `StatusExame`, que é uma faixa
// larga e também cobre eventos faturáveis como "Exame adicional"/"FAT. EXTERNO").
// "DEVOLVIDO" do Status Faturamento (`eventofatur` 26) NÃO entra: é guia devolvida
// pelo convênio, que ainda pode ser corrigida e reenviada.
// A lista fica em regrasCobranca.ts, compartilhada com a conversão da aba Comparativos.

function sqlEventoCobravel(alias: string, eventos: number[] = EVENTOS_NAO_COBRAVEIS): string {
  return `(${alias}.CodEvento IS NULL OR ${alias}.CodEvento NOT IN (${eventos.join(', ')}))`;
}

const SQL_EVENTO_COBRAVEL = sqlEventoCobravel('r');

const SQL_EVENTO_NAO_COBRAVEL = `r.CodEvento IN (${EVENTOS_NAO_COBRAVEIS.join(', ')})`;

// Na lista de Particulares o 1040 ("Requisição para pagamento no particular") é
// COBRÁVEL: o corte dele foi pensado para o convênio (a guia não vai para o lote
// do convênio porque o paciente paga), mas com fonte pagadora 1102 é exatamente a
// requisição que precisa de NF. Conferido com a planilha do faturamento
// (10/12/2026): 7 das 10 particulares sem NF de novembro estavam no 1040 e caíam
// no resumo `naoFaturaveis` em vez da lista.
const SQL_EVENTO_COBRAVEL_PARTICULAR = sqlEventoCobravel('r', EVENTOS_NAO_COBRAVEIS_PARTICULAR);

const SQL_EVENTO_NAO_COBRAVEL_PARTICULAR = `r.CodEvento IN (${EVENTOS_NAO_COBRAVEIS_PARTICULAR.join(', ')})`;

// Lote cujas requisições são TODAS não faturáveis não é pendência — só aparece no
// resumo `naoFaturaveis`. Lote sem requisição nenhuma continua (é o comportamento
// de antes; não é o caso que o corte quer pegar).
const SQL_LOTE_COM_REQUISICAO_COBRAVEL = `(EXISTS (SELECT 1 FROM requisicao rc
     WHERE rc.Lote = l.IdLote AND ${sqlEventoCobravel('rc')}
       AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao))
   OR NOT EXISTS (SELECT 1 FROM requisicao rc
     WHERE rc.Lote = l.IdLote
       AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao)))`;

/** Requisições que ficaram FORA do total de uma lista de Pendências por estarem
 *  num status não faturável (`EVENTOS_NAO_COBRAVEIS`) — a "observação" do widget
 *  do Dashboard. Mesmo recorte (período, operadora, etc.) da lista. */
export interface NaoFaturaveisResumo {
  qtdRequisicoes: number;
  valor: number;
  /** Por `requisicao.CodEvento`, maior valor primeiro. */
  porEvento: { codigo: number; label: string; qtd: number; valor: number }[];
}

/** Monta o resumo a partir de linhas `CodEvento, DesEvento, Qtd, Valor`. */
function resumoNaoFaturaveis(linhas: mysql.RowDataPacket[]): NaoFaturaveisResumo {
  const porEvento = linhas.map((linha) => {
    const codigo = numero(linha.CodEvento);
    return {
      codigo,
      label: texto(linha.DesEvento) ?? `Evento ${codigo}`,
      qtd: numero(linha.Qtd),
      valor: numero(linha.Valor),
    };
  });
  return {
    qtdRequisicoes: porEvento.reduce((s, e) => s + e.qtd, 0),
    valor: porEvento.reduce((s, e) => s + e.valor, 0),
    porEvento,
  };
}

// Tipos de tarefa (`tarefatipo`) que registram a chegada da guia ao setor:
// 37 "Recebido no Faturamento" e 44 "Recebido no Faturamento sem protocolo",
// conferidos no banco em 30/10/2026. A tarefa é criada no ato do recebimento
// (`DtaInclusao`); a conclusão vem depois e não marca a chegada. Algumas
// requisições têm mais de uma — vale a primeira.
const TIPOS_TAREFA_RECEBIDO_FATURAMENTO = [37, 44];

// Contadores do ícone de tarefas das três listas de Pendências: tarefas do apLIS
// da requisição, de qualquer setor ou destinatário — todas e as ainda não
// concluídas. Mesma regra do modal (`listarTarefasRequisicao`): só
// `Concluido = 1` é concluída. Usa o índice de `tarefa.IdRequisicao`.
const SQL_QTD_TAREFAS = `(SELECT COUNT(*) FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao) AS QtdTarefas,
   (SELECT COUNT(*) FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao AND (t.Concluido IS NULL OR t.Concluido <> 1)) AS QtdTarefasAbertas,
   (SELECT DATE_FORMAT(MIN(t.DtaInclusao), '%Y-%m-%d %H:%i') FROM tarefa t
     WHERE t.IdRequisicao = r.IdRequisicao
       AND t.CodTarefaTipo IN (${TIPOS_TAREFA_RECEBIDO_FATURAMENTO.join(', ')})) AS DtaRecebidoFaturamento`;

const cachePendencias = new Map<string, EntradaCache<ListarLotesPendentesResultado>>();

function chavePendencias(params: ListarLotesPendentesParams): string {
  return `pendencias|${params.desde ?? ''}|${params.ate ?? ''}|${params.mesSolicitacao ?? ''}|${params.operadoraId ?? ''}|${params.status ?? ''}|${params.codEventoFatur ?? ''}|${params.pagina ?? ''}|${params.tamanho ?? ''}|${(params.fontesConsideradas ?? []).join('.')}`;
}

// Rótulos de `eventofatur` — "Status Faturamento" do apLIS (`autStatusFat`),
// POR REQUISIÇÃO. Não confundir com STLOT_LABELS acima, que é `fatlote.Status`
// (por lote). Tabela pequena (~44 linhas, ativas + inativas — só as ativas
// aparecem no <select> da tela de lá, mas um evento antigo pode ter sido
// gravado antes de virar inativo, então não filtra Inativo aqui); cacheada com
// o mesmo TTL do resto do módulo em vez de hardcoded feito STLOT_LABELS, porque
// é config editável pelo cliente no apLIS, não um enum fixo do sistema.
/** Um valor de `eventofatur` — opção do filtro "Status Faturamento". */
export interface EventoFaturamento {
  codigo: number;
  label: string;
  /** `eventofatur.Inativo`: o apLIS esconde do <select>, mas requisições antigas
   *  podem continuar com ele gravado. */
  inativo: boolean;
}

let cacheEventosFatur: { lista: EventoFaturamento[]; ts: number } | null = null;

async function listaEventosFaturamento(
  conn: mysql.Connection,
  ignorarCache: boolean,
): Promise<EventoFaturamento[]> {
  if (!ignorarCache && cacheEventosFatur && Date.now() - cacheEventosFatur.ts <= TTL_PADRAO) {
    return cacheEventosFatur.lista;
  }
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    'SELECT CodEvento, DesEvento, Inativo FROM eventofatur ORDER BY DesEvento',
    [],
  );
  const lista: EventoFaturamento[] = [];
  for (const linha of linhas) {
    const codigo = inteiroOuNulo(linha.CodEvento);
    const label = texto(linha.DesEvento);
    if (codigo !== null && label) lista.push({ codigo, label, inativo: numero(linha.Inativo) === 1 });
  }
  cacheEventosFatur = { lista, ts: Date.now() };
  return lista;
}

async function eventosFaturamento(
  conn: mysql.Connection,
  ignorarCache: boolean,
): Promise<Map<number, string>> {
  const lista = await listaEventosFaturamento(conn, ignorarCache);
  return new Map(lista.map((e) => [e.codigo, e.label]));
}

/** Todos os valores de `eventofatur` (ativos e inativos), em ordem alfabética —
 *  opções do filtro "Status Faturamento" das abas Faturas e Pendências. */
export async function listarEventosFaturamento(
  ignorarCache = false,
): Promise<{ eventos: EventoFaturamento[] } | { erro: { status: number; mensagem: string } }> {
  return comConexao('listarEventosFaturamento', async (conn) => ({
    eventos: await listaEventosFaturamento(conn, ignorarCache),
  }));
}

/** Decodifica o `GROUP_CONCAT('codigo:qtd')` de `StatusFaturamentoResumoBruto` em
 *  `StatusFaturamentoResumo[]`, mais frequente primeiro (o SQL já ordena por
 *  Qtd DESC, então só precisa preservar a ordem de chegada). */
function statusFaturamentoResumo(
  bruto: unknown,
  rotulos: Map<number, string>,
): StatusFaturamentoResumo[] {
  const bruta = String(bruto ?? '').trim();
  if (!bruta) return [];
  return bruta.split(',').map((par) => {
    const [codigoBruto, qtdBruto] = par.split(':');
    const codigo = Number(codigoBruto);
    return {
      codigo,
      label: codigo === 0 ? 'Sem status faturamento' : (rotulos.get(codigo) ?? `Status ${codigo}`),
      qtd: Number(qtdBruto) || 0,
    };
  });
}

function normalizarLotePendencia(
  linha: mysql.RowDataPacket,
  rotulosEventoFatur: Map<number, string>,
): LotePendencia {
  const status = inteiroOuNulo(linha.Status) ?? 0;
  return {
    idLote: numero(linha.IdLote),
    status,
    statusLabel: STLOT_LABELS[status] ?? `Status ${status}`,
    dtaCriacao: dataIso(linha.DtaCriacao),
    valor: numero(linha.Valor),
    qtdRequisicoes: numero(linha.QtdRequisicoes),
    fontePagadora: {
      id: inteiroOuNulo(linha.IdFontePagadora),
      nome: texto(linha.NomFantasia),
      razaoSocial: texto(linha.RazaoSocial),
    },
    statusFaturamento: statusFaturamentoResumo(linha.StatusFaturamentoResumoBruto, rotulosEventoFatur),
  };
}

/** Lotes pendentes (sem NF/RPS, fora da janela normal), paginados. Mais antigo
 *  primeiro — é o que o financeiro precisa resolver com mais urgência. */
export async function listarLotesPendentes(
  params: ListarLotesPendentesParams,
): Promise<ListarLotesPendentesResultado> {
  const pagina = params.pagina ?? 1;
  const tamanho = params.tamanho ?? TAMANHO_PADRAO;

  const chave = chavePendencias(params);
  const cacheHit = params.ignorarCache ? null : daCache(cachePendencias, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarLotesPendentes', async (conn) => {
    const { cutoff, ateEfetivo } = await cutoffEAteEfetivoM1(conn, params.ate);
    const rotulosEventoFatur = await eventosFaturamento(conn, Boolean(params.ignorarCache));

    const condicoes = [
      'l.IdRPS IS NULL',
      `l.Status IN (${STATUS_PENDENCIA.join(', ')})`,
      'l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)',
    ];
    const valores: ParametroSql[] = [ateEfetivo];
    if (params.desde) {
      condicoes.push('l.DtaCriacao >= ?');
      valores.push(`${params.desde} 00:00:00`);
    }
    if (params.operadoraId !== undefined) {
      condicoes.push('l.IdFontePagadora = ?');
      valores.push(params.operadoraId);
    }
    if (params.status !== undefined) {
      condicoes.push('l.Status = ?');
      valores.push(params.status);
    }
    if (params.codEventoFatur !== undefined) {
      condicoes.push(filtroEventoFatur());
      valores.push(params.codEventoFatur);
    }
    if (params.fontesConsideradas !== undefined) {
      if (params.fontesConsideradas.length === 0) {
        condicoes.push('1 = 0');
      } else {
        condicoes.push(`l.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`);
        valores.push(...params.fontesConsideradas);
      }
    }
    // Com `mesSolicitacao`, toda junção com `requisicao` ganha o recorte do mês
    // (`mesReq`), e o lote só entra se tiver requisição cobrável daquele mês. Os
    // `?` do recorte aparecem antes dos do WHERE nas consultas que o usam no JOIN
    // ou no SELECT — daí os arrays de valores montados por consulta, abaixo.
    const mesReq = (alias: string) => (params.mesSolicitacao
      ? ` AND ${alias}.DtaSolicitacao >= ? AND ${alias}.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 MONTH)`
      : '');
    const valoresMes: ParametroSql[] = params.mesSolicitacao
      ? [`${params.mesSolicitacao}-01 00:00:00`, `${params.mesSolicitacao}-01 00:00:00`]
      : [];

    // Recorte sem o corte de lote 100% não faturável: é o universo do resumo
    // `naoFaturaveis`, que precisa contar justamente esses lotes também.
    const whereRecorte = condicoes.join(' AND ');
    const where = params.mesSolicitacao
      ? `${whereRecorte} AND EXISTS (SELECT 1 FROM requisicao rc
           WHERE rc.Lote = l.IdLote AND ${sqlEventoCobravel('rc')}${mesReq('rc')}
             AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = rc.IdRequisicao))`
      : `${whereRecorte} AND ${SQL_LOTE_COM_REQUISICAO_COBRAVEL}`;
    const valoresWhere = [...valores, ...valoresMes];

    // O total (sem LIMIT — o widget-resumo do Dashboard precisa da pendência
    // inteira, não só da página exibida na tabela) soma por LEFT JOIN + GROUP BY
    // num único passe, em vez de uma subconsulta correlacionada reexecutada por
    // lote: com milhares de lotes pendentes essa é a diferença entre uma consulta
    // e milhares delas a cada carregamento do Dashboard. A requisição não
    // faturável fica fora do JOIN, então não soma no valor do lote.
    const [contagem] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.ValorLote), 0) AS ValorTotal
         FROM (
           SELECT l.IdLote, COALESCE(SUM(frp.ValorLiquido), 0) AS ValorLote
             FROM fatlote l
             LEFT JOIN requisicao r ON r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}
             LEFT JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
            WHERE ${where}
            GROUP BY l.IdLote
         ) t`,
      [...valoresMes, ...valoresWhere],
    );
    const registros = numero(contagem[0]?.n);
    const valorTotal = numero(contagem[0]?.ValorTotal);

    const [linhasNaoFaturaveis] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT r.CodEvento, ev.DesEvento,
              COUNT(DISTINCT r.IdRequisicao) AS Qtd, COALESCE(SUM(frp.ValorLiquido), 0) AS Valor
         FROM fatlote l
         JOIN requisicao r ON r.Lote = l.IdLote AND ${SQL_EVENTO_NAO_COBRAVEL}${mesReq('r')}
         JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
         LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
        WHERE ${whereRecorte}
        GROUP BY r.CodEvento, ev.DesEvento
        ORDER BY Valor DESC`,
      [...valoresMes, ...valores],
    );

    const limite = Math.trunc(tamanho);
    const deslocamento = Math.trunc((pagina - 1) * tamanho);
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT l.IdLote, l.Status, l.IdFontePagadora,
              DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d') AS DtaCriacao,
              fp.NomFantasia, fp.RazaoSocial,
              (SELECT COUNT(*) FROM requisicao r
                WHERE r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}
                  AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)) AS QtdRequisicoes,
              (SELECT COALESCE(SUM(frp.ValorLiquido), 0)
                 FROM requisicao r
                 JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
                WHERE r.Lote = l.IdLote AND ${SQL_EVENTO_COBRAVEL}${mesReq('r')}) AS Valor,
              ${SQL_RESUMO_EVENTO_FATUR} AS StatusFaturamentoResumoBruto
         FROM fatlote l
         LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora
        WHERE ${where}
        ORDER BY l.DtaCriacao ASC, l.IdLote ASC
        LIMIT ${limite} OFFSET ${deslocamento}`,
      [...valoresMes, ...valoresMes, ...valoresWhere],
    );

    return {
      lotes: linhas.map((linha) => normalizarLotePendencia(linha, rotulosEventoFatur)),
      meta: {
        pagina,
        tamanho,
        qtdPaginas: tamanho > 0 ? Math.ceil(registros / tamanho) : 0,
        registros,
        valorTotal,
        cutoff,
        naoFaturaveis: resumoNaoFaturaveis(linhasNaoFaturaveis),
      },
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cachePendencias, chave, resultado);
    return resultado;
  });
}

export interface RequisicaoPendencia {
  idRequisicao: number;
  codRequisicao: string | null;
  dtaSolicitacao: string | null;
  dtaFinalizacao: string | null;
  numGuiaConvenio: string | null;
  paciente: string | null;
  valor: number;
  /** Só preenchido no raro caso (~1,6% dos lotes pendentes, ver design doc) em que
   *  a requisição já tem RPS/NF individual lançado em fatrpsrequisicao/fatrps,
   *  mesmo o LOTE não tendo (fatlote.IdRPS nulo) — sinal pro operador conferir
   *  antes de cobrar de novo. */
  numeroRPS: number | null;
  nfeNumero: string | null;
  /** `requisicao.CodEventoFatur` — "Status Faturamento" do apLIS (`autStatusFat`),
   *  por REQUISIÇÃO. Ver `LotePendencia.statusFaturamento` para o resumo agregado
   *  por lote. */
  codEventoFatur: number | null;
  eventoFaturLabel: string | null;
  /** `requisicao.CodEvento` — status da requisição no fluxo do laboratório. */
  codEvento: number | null;
  eventoLabel: string | null;
  qtdTarefas: number;
  qtdTarefasAbertas: number;
  /** 'YYYY-MM-DD HH:MM' da primeira tarefa "Recebido no Faturamento"; nulo sem ela. */
  recebidoFaturamento: string | null;
}

export type DetalharLotePendenciaResultado =
  | { requisicoes: RequisicaoPendencia[] }
  | { erro: { status: number; mensagem: string } };

const cacheDetalhePendencia = new Map<string, EntradaCache<DetalharLotePendenciaResultado>>();

// `r.Lote = ? AND EXISTS (...)` repete o filtro de QtdRequisicoes em
// listarLotesPendentes de propósito: sem ele, uma requisição sem nenhuma linha em
// fatrequisicaoprocedimento apareceria aqui mas não entraria na contagem da
// listagem, e o número da coluna "Requisições" divergiria do que a expansão
// mostra — o mesmo cuidado que o comentário de SQL_LISTA (acima) já documenta
// para a aba Faturas.
//
// `rps.DataCancelamento IS NULL` nas duas subconsultas de NF/RPS: um RPS
// cancelado não pode virar sinal de "já foi cobrado" — mostraria a badge verde
// numa requisição que ainda precisa ser faturada.
const SQL_DETALHE_PENDENCIA = `
  SELECT r.IdRequisicao, r.CodRequisicao,
         DATE_FORMAT(r.DtaSolicitacao, '%Y-%m-%d') AS DtaSolicitacao,
         DATE_FORMAT(r.DtaFinalizacao, '%Y-%m-%d') AS DtaFinalizacao,
         r.NumGuiaConvenio, p.NomPaciente,
         COALESCE((SELECT SUM(frp.ValorLiquido) FROM fatrequisicaoprocedimento frp
                    WHERE frp.IdRequisicao = r.IdRequisicao), 0) AS Valor,
         (SELECT rps.NumeroRPS FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
           WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
           ORDER BY rps.DataEmissao DESC LIMIT 1) AS NumeroRPS,
         (SELECT rps.NFeNumero FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
           WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
           ORDER BY rps.DataEmissao DESC LIMIT 1) AS NFeNumero,
         r.CodEventoFatur, ef.DesEvento AS DesEventoFatur,
         r.CodEvento, ev.DesEvento, ${SQL_QTD_TAREFAS}
    FROM requisicao r
    LEFT JOIN paciente p ON p.CodPaciente = r.CodPaciente
    LEFT JOIN eventofatur ef ON ef.CodEvento = r.CodEventoFatur
    LEFT JOIN evento ev ON ev.CodEvento = r.CodEvento
   WHERE r.Lote = ?
     AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)
   ORDER BY r.CodRequisicao`;

/** Requisições de um lote pendente, com a situação de NF individual quando existe
 *  (ver `RequisicaoPendencia.numeroRPS`/`nfeNumero`). Rota própria, separada de
 *  `detalharLote`: essa consulta não precisa dos procedimentos por requisição
 *  (só o total), e evita colocar 2 subconsultas novas na rota de Faturas, que já é
 *  usada por outras telas e tem seu tempo medido. */
export async function detalharLotePendencia(
  idLote: number,
  ignorarCache = false,
): Promise<DetalharLotePendenciaResultado> {
  const chave = `detalhePendencia|${idLote}`;
  const cacheHit = ignorarCache ? null : daCache(cacheDetalhePendencia, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('detalharLotePendencia', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_DETALHE_PENDENCIA, [idLote]);
    const requisicoes: RequisicaoPendencia[] = linhas.map((linha) => ({
      idRequisicao: numero(linha.IdRequisicao),
      codRequisicao: texto(linha.CodRequisicao),
      dtaSolicitacao: dataIso(linha.DtaSolicitacao),
      dtaFinalizacao: dataIso(linha.DtaFinalizacao),
      numGuiaConvenio: texto(linha.NumGuiaConvenio),
      paciente: texto(linha.NomPaciente),
      valor: numero(linha.Valor),
      numeroRPS: inteiroOuNulo(linha.NumeroRPS),
      nfeNumero: texto(linha.NFeNumero),
      codEventoFatur: inteiroOuNulo(linha.CodEventoFatur),
      eventoFaturLabel: texto(linha.DesEventoFatur),
      codEvento: inteiroOuNulo(linha.CodEvento),
      eventoLabel: texto(linha.DesEvento),
      qtdTarefas: numero(linha.QtdTarefas),
      qtdTarefasAbertas: numero(linha.QtdTarefasAbertas),
      recebidoFaturamento: texto(linha.DtaRecebidoFaturamento),
    }));
    return { requisicoes };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheDetalhePendencia, chave, resultado);
    return resultado;
  });
}

// ============================================================================
// PENDÊNCIAS — PARTICULARES (aba Contas a Receber → Pendências → Particulares)
// ============================================================================
// Espelha a subtab "recebido" da planilha do setor (issue 08 do feedback, regra
// revista pela issue 19): requisições da fonte pagadora PARTICULAR sem NF
// emitida. Diferente de `listarLotesPendentes` acima, a unidade aqui é a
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
/** STLOT 5 — Cancelado. */
const STATUS_LOTE_CANCELADO = 5;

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
    // listarLotesPendentes acima, e pelo mesmo motivo: o total ignora LIMIT.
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

// `NOT EXISTS` de RPS/NFe individual: mesmo cuidado de
// SQL_PARTICULARES_PENDENTES_WHERE acima — uma requisição sem lote pode já ter
// sido cobrada fora do fluxo de lote (RPS/NFe lançado direto na requisição).
// `rps.DataCancelamento IS NULL` porque um RPS cancelado não é "já cobrado".
// `SQL_EVENTO_COBRAVEL` (issue 26, ampliado depois): requisição em estado final
// não cobrável nunca vai gerar lote — sem esse corte a lista mistura pendência
// real com requisição que nunca vai sair do estado "sem lote".
//
// Dividida em duas partes para a Pontuação do setor (guias sem lote) contar por
// convênio com a mesma regra: `SQL_CONVENIO_COBRAVEL` é o universo (requisição de
// convênio que deveria ir para um lote) e `SQL_SEM_LOTE_WHERE`, a pendência.
const SQL_CONVENIO_COBRAVEL = `
  r.IdFontePagadora NOT IN (${ID_FONTE_PAGADORA_PARTICULAR}, ${ID_FONTE_PAGADORA_CORTESIA})
  AND ${SQL_EVENTO_COBRAVEL}
  AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)`;

const SQL_SEM_LOTE_WHERE = `
  r.Lote IS NULL
  AND ${SQL_CONVENIO_COBRAVEL}
  AND NOT EXISTS (
    SELECT 1 FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
    WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
  )`;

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
    // listarParticularesPendentes acima, e pelo mesmo motivo: o total ignora LIMIT.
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

// Último lote de recurso da requisição, em `lr`; pede `r` e o lote de faturamento
// `l` no FROM. `fatloterecursoprocedimento` não tem índice em IdRequisicao (~4 mil
// linhas): entra por tabela derivada agrupada, não por EXISTS correlacionado.
// Lote de recurso criado antes do lote de faturamento atual é de um faturamento
// anterior da requisição (refaturada, por exemplo, para outro convênio) e não conta.
const SQL_JOIN_LOTE_RECURSO = `
    LEFT JOIN (SELECT lrp.IdRequisicao, MAX(lrc.DtaCriacao) AS UltimoRecurso
                 FROM fatloterecursoprocedimento lrp
                 JOIN fatloterecurso lrc ON lrc.IdLoteRecurso = lrp.IdLoteRecurso
                GROUP BY lrp.IdRequisicao) lr
           ON lr.IdRequisicao = r.IdRequisicao
          AND lr.UltimoRecurso >= DATE(l.DtaCriacao)`;

// Requisição glosada para o módulo Glosas e Recursos: num status de glosa/recurso
// ou num lote de recurso do faturamento atual. Única definição; a Pontuação do
// setor (zero glosa) usa a mesma. Pede `SQL_JOIN_LOTE_RECURSO`.
const SQL_REQUISICAO_GLOSADA = `(r.CodEventoFatur IN (${STATUS_FOTO.join(', ')}) OR lr.IdRequisicao IS NOT NULL)`;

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

/** Setor "GLOSA - FATURAMENTO" (`setor.CodSetor`): as tarefas dele são as observações do card. */
const SETOR_GLOSA_FATURAMENTO = 22;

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

// ============================================================================
// INDICADORES — página Faturamento → Indicadores (.scratch/faturamento-indicadores/)
// ============================================================================
// Só lê e achata: lote × requisição × procedimento dos lotes criados no período,
// sem os cancelados. A regra (janelas, cards, rankings) é de
// faturamento/indicadoresFaturamento.ts.
//
// Conferido em 26/10/2026: lotes criados em set/2026 → 9.832 linhas, R$ 1.380.054,78.

export type LinhasFaturadasResultado =
  | { linhas: LinhaFaturada[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

const cacheLinhasFaturadas = new Map<string, EntradaCache<LinhasFaturadasResultado>>();

const SQL_LINHAS_FATURADAS = `
  SELECT l.IdLote, DATE_FORMAT(l.DtaCriacao, '%Y-%m-%d') AS DtaLote,
         r.IdRequisicao, tp.Codigo, tp.Descricao,
         frp.Quantidade, frp.ValorLiquido,
         l.IdFontePagadora, fp.NomFantasia AS NomFontePagadora,
         r.IdLocalOrigem, lo.NomFantasia AS NomLocalOrigem,
         l.IdLogin, u.NomUsuario
    FROM fatlote l
    JOIN requisicao r ON r.Lote = l.IdLote
    JOIN fatrequisicaoprocedimento frp ON frp.IdRequisicao = r.IdRequisicao
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatinstituicao fp ON fp.IdInstituicao = l.IdFontePagadora
    LEFT JOIN fatinstituicao lo ON lo.IdInstituicao = r.IdLocalOrigem
    -- autusuario tem Senha, CPF, TokenGPT: daqui só sai o nome.
    LEFT JOIN autusuario u ON u.IdUsuario = l.IdLogin
   WHERE l.DtaCriacao >= ?
     AND l.DtaCriacao < DATE_ADD(?, INTERVAL 1 DAY)
     AND l.Status <> ${STATUS_LOTE_CANCELADO}`;

/** Linhas dos lotes criados entre `desde` e `ate` (YYYY-MM-DD, inclusivos), e
 *  a data/hora do lote mais recente do backup ('YYYY-MM-DD HH:MM'). */
export async function listarLinhasFaturadas(params: {
  desde: string;
  ate: string;
  ignorarCache?: boolean;
}): Promise<LinhasFaturadasResultado> {
  const chave = `linhasFaturadas|${params.desde}|${params.ate}`;
  const cacheHit = params.ignorarCache ? null : daCache(cacheLinhasFaturadas, chave, false);
  if (cacheHit) return cacheHit;

  return comConexao('listarLinhasFaturadas', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_LINHAS_FATURADAS, [
      `${params.desde} 00:00:00`,
      `${params.ate} 00:00:00`,
    ]);
    return {
      linhas: linhas.map((linha) => ({
        idLote: numero(linha.IdLote),
        dataLote: String(linha.DtaLote),
        idRequisicao: numero(linha.IdRequisicao),
        codigo: texto(linha.Codigo),
        descricao: texto(linha.Descricao),
        quantidade: numero(linha.Quantidade),
        valorLiquido: numero(linha.ValorLiquido),
        fontePagadoraId: inteiroOuNulo(linha.IdFontePagadora),
        fontePagadoraNome: texto(linha.NomFontePagadora),
        localOrigemId: inteiroOuNulo(linha.IdLocalOrigem),
        localOrigemNome: texto(linha.NomLocalOrigem),
        faturistaId: inteiroOuNulo(linha.IdLogin),
        faturistaNome: texto(linha.NomUsuario),
      })),
      dadoAte: await dadoAte(conn, 'fatlote', 'DtaCriacao', true),
    };
  }).then((resultado) => {
    if (!('erro' in resultado)) doCache(cacheLinhasFaturadas, chave, resultado);
    return resultado;
  });
}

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

// ============================================================================
// GLOSA POR MÊS DE SOLICITAÇÃO — aba Comparativos, regra da DRE do financeiro
// ============================================================================

/**
 * Glosa em aberto por mês de solicitação, entre `desde` e `ate` ('YYYY-MM-DD'), pela regra
 * que o financeiro usa na DRE sobre a Análise de Faturamento do apLIS: por cobrança
 * (`fatrequisicaoprocedimento`), glosa = líquido − recebido, só com motivo de glosa
 * preenchido e saldo positivo, de requisições cobráveis (fora `EVENTOS_NAO_COBRAVEIS`).
 * Conferido ao centavo contra a planilha da DRE de jan–set/2026 em 09/11/2026 (o relatório
 * do apLIS tira os eventos com `StatusExame = 2`; nesse período dá o mesmo valor).
 * É um saldo: cai conforme os recursos são pagos.
 */
export async function listarGlosaPorMesSolicitacao(
  desde: string,
  ate: string,
): Promise<{ linhas: GlosaMensal[] } | { erro: { status: number; mensagem: string } }> {
  return comConexao('listarGlosaPorMesSolicitacao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT DATE_FORMAT(r.DtaSolicitacao, '%Y-%m') AS Mes,
              SUM(p.ValorLiquido - COALESCE(p.ValorRecebido, 0)) AS Valor,
              COUNT(*) AS QtdCobrancas
         FROM fatrequisicaoprocedimento p
         JOIN requisicao r ON r.IdRequisicao = p.IdRequisicao
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND p.IdMotivoGlosa IS NOT NULL
          AND p.ValorLiquido - COALESCE(p.ValorRecebido, 0) > 0
          AND ${SQL_EVENTO_COBRAVEL}
        GROUP BY Mes`,
      [`${desde} 00:00:00`, `${ate} 00:00:00`],
    );
    return {
      linhas: linhas.map((linha) => ({
        mes: String(linha.Mes),
        valor: numero(linha.Valor),
        qtdCobrancas: numero(linha.QtdCobrancas),
      })),
    };
  });
}

// ============================================================================
// ELEGÍVEIS POR MÊS — Meta sugerida (faturamento-meta-sugerida, issue 02)
// ============================================================================

/** Elegíveis de um mês de solicitação ('YYYY-MM'), em R$. */
export interface ElegiveisMensais {
  mes: string;
  valor: number;
}

export interface ListarElegiveisParams {
  /** Primeiro dia do mês mais antigo, 'YYYY-MM-DD'. */
  periodoIni: string;
  /** Último dia do mês mais recente, 'YYYY-MM-DD'. */
  periodoFim: string;
  /** `aplis_id` das fontes com `operadoras.is_considerada_meta` (listarFontesConsideradasMeta). */
  fontesConsideradas: number[];
}

export type ListarElegiveisResultado =
  | { elegiveis: ElegiveisMensais[]; dadoAte: string | null }
  | { erro: { status: number; mensagem: string } };

/**
 * Elegíveis por mês de solicitação: soma de `ValorLiquido` dos procedimentos das
 * requisições com `DtaSolicitacao` no período, com e sem lote, só das fontes consideradas
 * na meta e fora dos `EVENTOS_NAO_COBRAVEIS` (`CodEvento` nulo entra), a mesma regra das
 * Pendências. Mês sem nenhuma linha não vem no resultado (a candidata que o usa fica
 * indisponível). Lista de fontes vazia vira `1 = 0`, nunca `IN ()`. `dadoAte` é a
 * `DtaSolicitacao` mais recente do backup, para o modal avisar "dados até DD/MM".
 */
export async function listarElegiveisPorMes(params: ListarElegiveisParams): Promise<ListarElegiveisResultado> {
  const filtroFontes = params.fontesConsideradas.length === 0
    ? '1 = 0'
    : `r.IdFontePagadora IN (${params.fontesConsideradas.map(() => '?').join(', ')})`;

  return comConexao('listarElegiveisPorMes', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT DATE_FORMAT(r.DtaSolicitacao, '%Y-%m') AS Mes,
              COALESCE(SUM(p.ValorLiquido), 0) AS Valor
         FROM fatrequisicaoprocedimento p
         JOIN requisicao r ON r.IdRequisicao = p.IdRequisicao
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND ${filtroFontes}
          AND ${SQL_EVENTO_COBRAVEL}
        GROUP BY Mes`,
      [`${params.periodoIni} 00:00:00`, `${params.periodoFim} 00:00:00`, ...params.fontesConsideradas],
    );
    return {
      elegiveis: linhas.map((linha) => ({ mes: String(linha.Mes), valor: numero(linha.Valor) })),
      dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao'),
    };
  });
}

// ============================================================================
// Card "Total das requisições" do Dashboard do Contas a Receber
// ============================================================================

export interface TotalRequisicoesPeriodo {
  /** SUM(ValorLiquido) de todas as requisições do período, com ou sem lote e NF. */
  valor: number;
  /** Parte do `valor` que já está em lote de faturamento (`requisicao.Lote` preenchido). */
  valorEmLote: number;
  qtdRequisicoes: number;
  dadoAte: string | null;
}

export type TotalRequisicoesResultado = TotalRequisicoesPeriodo | { erro: { status: number; mensagem: string } };

/**
 * Valor de todas as requisições solicitadas no período (`DtaSolicitacao`), pela soma de
 * `ValorLiquido` dos procedimentos — a base de valor do sistema do financeiro, e não o
 * `valor_total` do título. Entram requisições com e sem lote, com e sem NF, de qualquer
 * fonte pagadora, fora dos `EVENTOS_NAO_COBRAVEIS` (mesma regra dos Elegíveis, sem o
 * recorte das fontes da meta). `fontes` nulo = todas; lista vazia = nenhuma (`1 = 0`).
 */
export async function totalRequisicoesDoPeriodo(params: {
  desde: string;
  ate: string;
  fontes: number[] | null;
}): Promise<TotalRequisicoesResultado> {
  const filtroFontes = params.fontes === null
    ? '1 = 1'
    : params.fontes.length === 0
      ? '1 = 0'
      : `r.IdFontePagadora IN (${params.fontes.map(() => '?').join(', ')})`;

  return comConexao('totalRequisicoesDoPeriodo', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
      `SELECT COALESCE(SUM(p.ValorLiquido), 0) AS Valor,
              COALESCE(SUM(CASE WHEN r.Lote IS NOT NULL THEN p.ValorLiquido ELSE 0 END), 0) AS ValorEmLote,
              COUNT(DISTINCT r.IdRequisicao) AS Qtd
         FROM fatrequisicaoprocedimento p
         JOIN requisicao r ON r.IdRequisicao = p.IdRequisicao
        WHERE r.DtaSolicitacao >= ?
          AND r.DtaSolicitacao < DATE_ADD(?, INTERVAL 1 DAY)
          AND ${filtroFontes}
          AND ${SQL_EVENTO_COBRAVEL}`,
      [`${params.desde} 00:00:00`, `${params.ate} 00:00:00`, ...(params.fontes ?? [])],
    );
    const linha = linhas[0] ?? {};
    return {
      valor: numero(linha.Valor),
      valorEmLote: numero(linha.ValorEmLote),
      qtdRequisicoes: numero(linha.Qtd),
      dadoAte: await dadoAte(conn, 'requisicao', 'DtaSolicitacao'),
    };
  });
}
