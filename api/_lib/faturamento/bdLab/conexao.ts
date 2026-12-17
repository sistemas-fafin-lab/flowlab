// api/_lib/faturamento/bdLab/conexao.ts
// Núcleo das consultas do Faturamento ao MySQL de backup do laboratório: o pool de
// conexões (`comConexao`), a "data do dado mais recente" (`dadoAte`), a conversão
// dos valores que o mysql2 devolve e o cache em memória das consultas.
//
// O MySQL de backup é o mesmo banco de api/_lib/apoio/bdLab.ts (envs DB_HOST/DB_PORT/
// DB_USER/DB_PASSWORD/DB_NAME). Cada assunto mora num módulo desta pasta
// (lotes, lotesTitulos, pendencias, glosasRecursos, comparativos...), e os pedaços de
// SQL e as constantes compartilhadas ficam em ./sql.ts.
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
// Peculiaridades do banco, que valem para todos os módulos desta pasta:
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

/** Timeout de conexão. O túnel pode estar fora do ar; falha rápido. */
const CONNECT_TIMEOUT_MS = 8_000;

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
export async function dadoAte(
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
export function numero(bruto: unknown): number {
  if (bruto === null || bruto === undefined || bruto === '') return 0;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : 0;
}

export function inteiroOuNulo(bruto: unknown): number | null {
  if (bruto === null || bruto === undefined || bruto === '') return null;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : null;
}

/** Trata '' como ausente: várias colunas do apLIS guardam string vazia em vez de NULL. */
export function texto(bruto: unknown): string | null {
  if (bruto === null || bruto === undefined) return null;
  const s = String(bruto).trim();
  return s === '' ? null : s;
}

// Datas já saem 'YYYY-MM-DD' do MySQL; só normaliza o vazio.
export const dataIso = texto;

/** Tipos que o `execute` do mysql2 aceita como bind — só isto entra nas consultas. */
export type ParametroSql = string | number;

// Cache em memória das consultas. Em Vercel Serverless a instância sobrevive entre
// requisições enquanto está quente; o TTL evita servir dado velho demais (o backup
// atrasa ~1 dia, então 3 min é seguro). As buscas com termo textual têm TTL mais curto
// porque o operador espera resposta imediata ao digitar.
export interface EntradaCache<T> { resultado: T; ts: number; }
export const TTL_PADRAO = 3 * 60_000; // 3 min
const TTL_BUSCA = 60_000;      // 1 min quando há termo de busca
const MAX_ENTRADAS = 128;

export function doCache<T>(cache: Map<string, EntradaCache<T>>, chave: string, resultado: T): void {
  if (cache.size >= MAX_ENTRADAS) {
    const primeira = cache.keys().next().value;
    if (primeira !== undefined) cache.delete(primeira);
  }
  cache.set(chave, { resultado, ts: Date.now() });
}

export function daCache<T>(cache: Map<string, EntradaCache<T>>, chave: string, temBusca: boolean): T | null {
  const entrada = cache.get(chave);
  if (!entrada) return null;
  const ttl = temBusca ? TTL_BUSCA : TTL_PADRAO;
  if (Date.now() - entrada.ts > ttl) {
    cache.delete(chave);
    return null;
  }
  return entrada.resultado;
}
