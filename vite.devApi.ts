import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';

// ── Espelho de dev de toda a pasta api/ ─────────────────────────────────────────
// `npm run dev` é Vite puro, sem o runtime da Vercel: sem este plugin qualquer
// /api/* cai no fallback do SPA e devolve index.html (o .json() da tela estoura
// com "Unexpected token '<'").
//
// Em vez de uma lista de rotas por área (eram 12 plugins, cada um com sua cópia
// das actions, que esquecia as novas), carrega o MESMO arquivo que a Vercel
// executa, resolvido como a Vercel resolve:
//   1. api/<área>/<nome>.ts       rota estática (ex.: users/create, upload-documento)
//   2. api/<área>/[action].ts     dispatcher, com query.action = <nome>
// Rota nova num dispatcher passa a funcionar em dev sem mexer aqui.

type Handler = (req: unknown, res: unknown) => Promise<void> | void;

interface HandlerModule {
  default: Handler;
  config?: { api?: { bodyParser?: boolean } };
}

const NOME_VALIDO = /^[a-z0-9-]+$/i;

/** Arquivo que a Vercel executaria para /api/<área>/<nome>, ou null. */
function resolverRota(apiDir: string, area: string, nome: string): { arquivo: string; action?: string } | null {
  if (area.startsWith('_') || !NOME_VALIDO.test(area) || !NOME_VALIDO.test(nome)) return null;
  const estatico = path.join(apiDir, area, `${nome}.ts`);
  if (fs.existsSync(estatico)) return { arquivo: `/api/${area}/${nome}.ts` };
  const dispatcher = path.join(apiDir, area, '[action].ts');
  if (fs.existsSync(dispatcher)) return { arquivo: `/api/${area}/[action].ts`, action: nome };
  return null;
}

function lerCorpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => { raw += chunk; });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

/** Corpo como a Vercel entrega: JSON vira objeto, urlencoded vira objeto, o resto vai como texto. */
function interpretarCorpo(raw: string, contentType: string): unknown {
  if (!raw) return {};
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  try {
    return JSON.parse(raw);
  } catch {
    if (contentType.includes('application/json')) throw new Error('JSON inválido');
    return raw;
  }
}

function montarQuery(url: URL, action?: string): Record<string, string | string[]> {
  const q: Record<string, string | string[]> = {};
  for (const [k, v] of url.searchParams) {
    const atual = q[k];
    q[k] = atual === undefined ? v : Array.isArray(atual) ? [...atual, v] : [atual, v];
  }
  if (action) q.action = action;
  return q;
}

function enviarJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

/** Os helpers do VercelResponse que os handlers usam, por cima do res cru do Node. */
function adaptarResposta(res: ServerResponse) {
  const vRes = Object.assign(res, {
    status(code: number) { res.statusCode = code; return vRes; },
    json(payload: unknown) {
      if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(payload));
      return vRes;
    },
    send(payload: unknown) {
      if (payload !== null && typeof payload === 'object' && !Buffer.isBuffer(payload)) return vRes.json(payload);
      res.end(payload as string | Buffer);
      return vRes;
    },
    redirect(statusOuUrl: number | string, url?: string) {
      res.statusCode = typeof statusOuUrl === 'number' ? statusOuUrl : 307;
      res.setHeader('Location', typeof statusOuUrl === 'string' ? statusOuUrl : url ?? '/');
      res.end();
      return vRes;
    },
  });
  return vRes;
}

/**
 * Leva as variáveis do .env (sem prefixo VITE_) para o process.env do servidor de
 * dev, onde os handlers as leem. Nada disso vai para o navegador: o bundle só vê
 * import.meta.env.VITE_*.
 */
function prepararEnv(env: Record<string, string>): void {
  // O Vite reinicia no mesmo processo quando o .env muda; vite.config.ts apaga
  // as chaves anotadas aqui antes de reler o arquivo. As do shell continuam valendo.
  const doArquivo = ((globalThis as { __flowlabEnvDoArquivo?: Set<string> }).__flowlabEnvDoArquivo ??= new Set());
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith('VITE_') && v && process.env[k] === undefined) {
      process.env[k] = v;
      doArquivo.add(k);
    }
  }
  // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL.
  if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
  if (!process.env.SUPABASE_ANON_KEY && env.VITE_SUPABASE_ANON_KEY) process.env.SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY;
}

/**
 * Nome do pacote que faltou no node_modules, a partir do erro do carregador
 * ("Cannot find module/package '<especificador>'"), ou null se o erro é outro.
 * Caminho relativo ou absoluto não conta: aí falta um arquivo, não um pacote.
 */
function pacoteFaltando(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : '';
  const especificador = msg.match(/Cannot find (?:module|package) '([^']+)'/)?.[1];
  if (!especificador || /^[./]/.test(especificador)) return null;
  const partes = especificador.split('/');
  return especificador.startsWith('@') ? partes.slice(0, 2).join('/') : partes[0];
}

function mensagemDeErro(err: unknown): string {
  const pacote = pacoteFaltando(err);
  if (pacote) return `Falta o pacote '${pacote}' no node_modules. Rode npm install (e, se continuar, reinicie o npm run dev).`;
  return err instanceof Error ? err.message : 'Erro interno';
}

async function atender(server: ViteDevServer, req: IncomingMessage, res: ServerResponse, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const match = url.pathname.match(/^\/api\/([^/]+)\/([^/]+?)\/?$/);
  const rota = match ? resolverRota(path.join(server.config.root, 'api'), match[1], match[2]) : null;
  if (!rota) return next();

  const rotulo = `[dev/api] ${req.method} ${url.pathname}`;
  try {
    const mod = (await server.ssrLoadModule(rota.arquivo)) as HandlerModule;

    // bodyParser: false (upload-documento) lê o corpo cru do próprio req.
    let body: unknown;
    if (mod.config?.api?.bodyParser !== false) {
      try {
        body = interpretarCorpo(await lerCorpo(req), String(req.headers['content-type'] ?? ''));
      } catch {
        return enviarJson(res, 400, { success: false, error: 'Body inválido' });
      }
    }

    const vReq = Object.assign(req, { query: montarQuery(url, rota.action), body, cookies: {} });
    await mod.default(vReq, adaptarResposta(res));
  } catch (err) {
    console.error(rotulo, err);
    enviarJson(res, 500, { success: false, error: mensagemDeErro(err) });
  }
}

export function devApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'flowlab-dev-api',
    apply: 'serve',
    configureServer(server) {
      prepararEnv(env);
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        void atender(server, req, res, next);
      });
    },
  };
}
