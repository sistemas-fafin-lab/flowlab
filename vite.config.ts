import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
// ── Dev-only middleware para POST /api/notifications/{action} ────────────────
// Espelha api/notifications/[action].ts (email, request-created, payment-request) via
// ssrLoadModule, como o rhApiPlugin — sem reimplementar os handlers aqui.
function notificationsApiPlugin(env: Record<string, string>): Plugin {
  const NOTIFICATIONS_ACTIONS = new Set(['email', 'request-created', 'payment-request']);
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM',
    'APP_URL', 'REQUESTS_STOCK_ALERT_TO',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'notifications-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/notifications\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !NOTIFICATIONS_ACTIONS.has(action) || req.method !== 'POST') return next();

        let body: Record<string, unknown> = {};
        try {
          await new Promise<void>((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
              try { body = raw ? JSON.parse(raw) : {}; resolve(); }
              catch { reject(new Error('JSON inválido')); }
            });
            req.on('error', reject);
          });
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
          return;
        }

        const vReq = Object.assign(req, { body, query: { action } });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/notifications-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/notifications/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}
// ── Dev-only middleware que espelha /api/umami/[action] (dashboard + cron de
// inatividade) via ssrLoadModule, como no apoioApiPlugin/faturamentoApiPlugin —
// evita reimplementar a lógica dos handlers aqui (era uma 3ª cópia da mesma
// lógica, além de api/umami.ts e api/cron/umami-inatividade.ts).
function umamiApiPlugin(env: Record<string, string>): Plugin {
  const UMAMI_ACTIONS = new Set(['dashboard', 'inatividade-cron']);
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'UMAMI_BASE_URL', 'UMAMI_USER', 'UMAMI_PASS', 'UMAMI_TIMEZONE',
    'CRON_SECRET', 'INACTIVITY_ALERT_TO',
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'umami-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/umami\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !UMAMI_ACTIONS.has(action) || req.method !== 'GET') return next();

        const query: Record<string, string> = { action };
        for (const [chave, valor] of url.searchParams) query[chave] = valor;

        const vReq = Object.assign(req, { query });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/umami-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/umami/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// ── Dev-only middleware para POST /api/users/create ──────────────────────────
// Carrega o fluxo (api/_lib/createUser.ts) sob demanda via ssrLoadModule, para
// não puxar googleapis/nodemailer para o bundle da config. O fluxo lê segredos
// de process.env, então mapeamos as vars do .env antes de invocá-lo.
function createUserApiPlugin(env: Record<string, string>): Plugin {
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM',
    'SLACK_INVITE_URL',
    // Criação do usuário do apLIS junto: site (login + salvar) e backup MySQL (lê o usuário-modelo)
    'APLIS_BASE_URL', 'APLIS_USUARIO', 'APLIS_SENHA',
    'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME',
    // Criação da conta do LabPoints junto (Edge Function create-account do LabPoints)
    'LABPOINTS_API_URL', 'LABPOINTS_API_KEY', 'LABPOINTS_APP_URL',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'create-user-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (req.url !== '/api/users/create' || req.method !== 'POST') return next();

        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };

        let body: Record<string, unknown> = {};
        try {
          await new Promise<void>((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
              try { body = raw ? JSON.parse(raw) : {}; resolve(); }
              catch { reject(new Error('JSON inválido')); }
            });
            req.on('error', reject);
          });
        } catch {
          return send(400, { success: false, error: 'Body inválido' });
        }

        const authHeader = (req.headers['authorization'] as string) ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule('/api/_lib/createUser.ts');
          const { status, payload } = await mod.createUserFlow(token, body);
          send(status, payload);
        } catch (err) {
          console.error('[dev/users/create]', err);
          send(500, { success: false, error: err instanceof Error ? err.message : 'Erro interno' });
        }
      });
    },
  };
}

// ── Dev-only middleware para GET /api/analises-clinicas/get-documentos ───────
// `npm run dev` é vite puro (sem runtime Vercel): sem este plugin a rota cai no
// fallback do SPA e devolve index.html, e o .json() do hook estoura com
// "Unexpected token '<'".
function documentosApiPlugin(env: Record<string, string>): Plugin {
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'LABHUB_API_URL', 'FLOWLAB_API_KEY',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'documentos-checkin-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        // Compara o pathname, não req.url: aqui vem query string junto.
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== '/api/analises-clinicas/get-documentos' || req.method !== 'GET') {
          return next();
        }

        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(body));
        };

        const authHeader = (req.headers['authorization'] as string) ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule('/api/_lib/documentosCheckin.ts');
          const { status, payload } = await mod.listarDocumentosCheckin(
            token,
            url.searchParams.get('agendamentoId') ?? undefined,
          );
          send(status, payload);
        } catch (err) {
          console.error('[dev/analises-clinicas/get-documentos]', err);
          send(500, { success: false, error: err instanceof Error ? err.message : 'Erro interno' });
        }
      });
    },
  };
}

// ── Dev-only middleware para as rotas da recepção contra o LAB-HUB ───────────
// Proxies autenticados por JWT do operador:
//   GET  /api/analises-clinicas/disponibilidade-operador
//   GET  /api/analises-clinicas/buscar-pacientes?q=   (typeahead)
//   POST /api/analises-clinicas/criar-agendamento-labhub
//   POST /api/analises-clinicas/corrigir-identidade   (CPF/nascimento do paciente)
//   POST /api/analises-clinicas/sincronizar-nome-paciente (nome corrigido → LAB-HUB)
// Sem este plugin, `npm run dev` (vite puro) cai no fallback do SPA e devolve
// index.html, quebrando o .json() do hook.
function recepcaoAgendamentoApiPlugin(env: Record<string, string>): Plugin {
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'LABHUB_API_URL', 'FLOWLAB_API_KEY',
    'DISPONIBILIDADE_DIAS', 'AGENDA_RETROATIVO_DIAS', 'AGENDA_TZ_OFFSET',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'recepcao-agendamento-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const isDisp =
          url.pathname === '/api/analises-clinicas/disponibilidade-operador' && req.method === 'GET';
        const isBuscar =
          url.pathname === '/api/analises-clinicas/buscar-pacientes' && req.method === 'GET';
        const isCriar =
          url.pathname === '/api/analises-clinicas/criar-agendamento-labhub' && req.method === 'POST';
        const isCorrigir =
          url.pathname === '/api/analises-clinicas/corrigir-identidade' && req.method === 'POST';
        const isNome =
          url.pathname === '/api/analises-clinicas/sincronizar-nome-paciente' && req.method === 'POST';
        if (!isDisp && !isBuscar && !isCriar && !isCorrigir && !isNome) return next();

        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          // Ambas carregam dado pessoal de paciente (a correção devolve o CPF
          // anterior mascarado).
          if (isDisp || isBuscar || isCorrigir || isNome) res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(body));
        };

        const authHeader = (req.headers['authorization'] as string) ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule('/api/_lib/recepcaoAgendamento.ts');

          if (isDisp) {
            const { status, payload } = await mod.disponibilidadeOperador(token);
            return send(status, payload);
          }

          if (isBuscar) {
            const { status, payload } = await mod.buscarPacientesRecepcao(
              token,
              url.searchParams.get('q') ?? undefined,
            );
            return send(status, payload);
          }

          // POSTs (criar / corrigir) — leem o corpo JSON.
          let body: Record<string, unknown> = {};
          try {
            await new Promise<void>((resolve, reject) => {
              let raw = '';
              req.on('data', (chunk) => { raw += chunk; });
              req.on('end', () => {
                try { body = raw ? JSON.parse(raw) : {}; resolve(); }
                catch { reject(new Error('JSON inválido')); }
              });
              req.on('error', reject);
            });
          } catch {
            return send(400, { success: false, error: 'Body inválido' });
          }

          const { status, payload } = isCorrigir
            ? await mod.corrigirIdentidadePaciente(token, body)
            : isNome
              ? await mod.sincronizarNomePacienteLabhub(token, body)
              : await mod.criarAgendamentoRecepcao(token, body);
          send(status, payload);
        } catch (err) {
          console.error('[dev/analises-clinicas/recepcao-agendamento]', err);
          send(500, { success: false, error: err instanceof Error ? err.message : 'Erro interno' });
        }
      });
    },
  };
}

// ── Dev-only middleware para o upload de documento da recepção ───────────────
// POST /api/analises-clinicas/upload-documento — corpo BINÁRIO cru (o arquivo),
// `agendamentoId` + `tipo` na query e o nome no header x-nome-arquivo. Sem este
// plugin, `npm run dev` (vite puro) cai no fallback do SPA e devolve index.html.
function uploadDocumentoApiPlugin(env: Record<string, string>): Plugin {
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'LABHUB_API_URL', 'FLOWLAB_API_KEY',
  ];
  const TAMANHO_MAX_BYTES = 10 * 1024 * 1024;

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'upload-documento-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== '/api/analises-clinicas/upload-documento' || req.method !== 'POST') {
          return next();
        }

        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(body));
        };

        const authHeader = (req.headers['authorization'] as string) ?? '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

        // Lê o corpo cru em Buffer, abortando ao passar do teto.
        let buffer: Buffer;
        try {
          buffer = await new Promise<Buffer>((resolve, reject) => {
            const chunks: Buffer[] = [];
            let total = 0;
            req.on('data', (chunk) => {
              const b = Buffer.from(chunk);
              total += b.length;
              if (total > TAMANHO_MAX_BYTES) {
                reject(new Error('too-large'));
                req.destroy();
              } else {
                chunks.push(b);
              }
            });
            req.on('end', () => resolve(Buffer.concat(chunks)));
            req.on('error', reject);
          });
        } catch (err) {
          if (err instanceof Error && err.message === 'too-large') {
            return send(413, { success: false, error: 'Arquivo maior que 10 MB.' });
          }
          return send(400, { success: false, error: 'Falha ao ler o arquivo.' });
        }

        const nomeHeader = req.headers['x-nome-arquivo'];
        let nomeArquivo: string | undefined;
        try {
          nomeArquivo = typeof nomeHeader === 'string' ? decodeURIComponent(nomeHeader) : undefined;
        } catch {
          nomeArquivo = undefined;
        }

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule('/api/_lib/uploadDocumentoRecepcao.ts');
          const { status, payload } = await mod.uploadDocumentoRecepcao(
            token,
            url.searchParams.get('agendamentoId') ?? undefined,
            url.searchParams.get('tipo') ?? undefined,
            nomeArquivo,
            buffer,
          );
          send(status, payload);
        } catch (err) {
          console.error('[dev/analises-clinicas/upload-documento]', err);
          send(500, { success: false, error: err instanceof Error ? err.message : 'Erro interno' });
        }
      });
    },
  };
}

// ── Dev-only middleware para as actions de Envio ao Apoio (Álvaro) ───────────
// No Vercel, /api/analises-clinicas/apoio-* cai na rota dinâmica [action].ts. Sob
// `npm run dev` (vite puro, sem runtime Vercel) esse dispatcher não roda, então o
// POST não casa com nada e retorna 404. Este plugin emula as quatro actions
// (process-image, rebuild-xml, transferir, auto-stage) carregando cada handler
// Vercel via ssrLoadModule e adaptando o req/res cru para o contrato VercelRequest
// /VercelResponse que os handlers esperam (req.body, res.status().json()).
function apoioApiPlugin(env: Record<string, string>): Plugin {
  const APOIO_ACTIONS = new Set([
    'apoio-process-image', 'apoio-rebuild-xml', 'apoio-transferir', 'apoio-auto-stage',
  ]);
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'GEMINI_API_KEY', 'GEMINI_MODEL',
    'APLIS_BASE_URL', 'APLIS_USUARIO', 'APLIS_SENHA', 'APLIS_TOKEN',
    'AOL_BASE_URL', 'AOL_IDAGENTE', 'AOL_SENHA', 'AOL_CHAVE', 'AOL_ENTIDADE',
    'LABHUB_API_URL', 'FLOWLAB_API_KEY',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'apoio-alvaro-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/analises-clinicas\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !APOIO_ACTIONS.has(action) || req.method !== 'POST') return next();

        // Corpo JSON (todas as actions apoio recebem JSON).
        let body: Record<string, unknown> = {};
        try {
          await new Promise<void>((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
              try { body = raw ? JSON.parse(raw) : {}; resolve(); }
              catch { reject(new Error('JSON inválido')); }
            });
            req.on('error', reject);
          });
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
          return;
        }

        // Adapta o req/res cru do Node ao contrato Vercel que os handlers usam.
        const vReq = Object.assign(req, { body, query: { action } });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/analises-clinicas/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// Espelho de dev das rotas de /api/atendimento/* (Gerador de Orçamento), como no
// apoioApiPlugin: sem ele, `npm run dev` devolve o index.html do SPA e a tela mostra
// só "Não foi possível carregar a lista de exames". A lista de preços é GET (sem
// corpo); a leitura do pedido médico é POST com JSON (os paths no bucket).
function atendimentoApiPlugin(env: Record<string, string>): Plugin {
  const ATENDIMENTO_ROUTES: Record<string, string> = {
    'gerador-orcamento-precos': 'GET',
    'gerador-orcamento-pedido-medico': 'POST',
    'tabela-colaborador-precos': 'GET',
    'senha-clinica-buscar': 'GET',
    'senha-clinica-usuarios': 'GET',
    'senha-clinica-resetar': 'POST',
  };
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'GEMINI_API_KEY', 'GEMINI_MODEL',
    'APLIS_BASE_URL', 'APLIS_USUARIO', 'APLIS_SENHA',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'atendimento-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/atendimento\/([^/]+)$/);
        const action = match?.[1];
        if (!action || ATENDIMENTO_ROUTES[action] !== req.method) return next();

        let body: Record<string, unknown> = {};
        if (req.method === 'POST') {
          try {
            await new Promise<void>((resolve, reject) => {
              let raw = '';
              req.on('data', (chunk) => { raw += chunk; });
              req.on('end', () => {
                try { body = raw ? JSON.parse(raw) : {}; resolve(); }
                catch { reject(new Error('JSON inválido')); }
              });
              req.on('error', reject);
            });
          } catch {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
            return;
          }
        }

        // A query da URL vai junto (senha-clinica-buscar lê `termo`, senha-clinica-usuarios lê `id`).
        const vReq = Object.assign(req, { body, query: { ...Object.fromEntries(url.searchParams), action } });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/atendimento-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/atendimento/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// Espelho de dev das rotas de /api/faturamento/*. As de leitura recebem a entrada pela
// query string; as de escrita (titulo-criar, operadoras-sync) recebem JSON no corpo,
// como no apoioApiPlugin. O handler só precisa das credenciais do apLIS + Supabase.
function faturamentoApiPlugin(env: Record<string, string>): Plugin {
  const FATURAMENTO_ACTIONS = new Set([
    'lotes', 'lote-detalhe', 'titulo-criar', 'titulo-atualizar-numero-nota', 'titulo-desvincular-lote', 'operadoras-sync',
    'titulos-aplis-previa', 'titulos-conferencia-aplis', 'titulos-baixas-aplis-previa', 'titulos-glosas-aplis', 'titulo-glosas-aplis',
    'glosas-legado', 'recursos-legado',
    'pendencias-nao-faturadas', 'pendencia-lote-detalhe', 'pendencias-particulares',
    'pendencias-sem-lote', 'tarefas-requisicao', 'locais-origem', 'envios-por-convenio', 'status-faturamento', 'recebidos-mes',
    'imagens-legado', 'imagem-legado-arquivo',
    'glosas-recursos-sincronizar', 'glosas-recursos-lotes', 'glosas-recursos-resumo', 'glosas-recursos-detalhe',
    'glosas-recursos-editar', 'glosas-recursos-fora-de-lote', 'glosas-recursos-recentes', 'glosas-recursos-dashboard',
    'glosas-recursos-calendario',
    'indicadores', 'pontuacao', 'calendario-envios',
    'comparativos-funil-glosa', 'comparativos-volume-envio', 'comparativos-glosa-por-mes', 'comparativos-ranking-glosa', 'comparativos-sla',
    'comparativos-conversao',
    'saldo-operadoras-aplis', 'dashboard-glosa-saldo', 'meta-sugerida',
    'guias-sincronizar', 'guias-importar', 'guias-importar-cron', 'guias-marcar', 'guias-marcar-recebidas',
    'guias-bipar', 'guias-tarefa-retentar', 'guias-usuarios-aplis',
  ]);
  // O nome do arquivo do handler segue a action, exceto estas duas: os handlers
  // de pendências (issues 07/08) nasceram com nome mais curto que a action
  // pública (`faturamento-pendencias.ts`, não `faturamento-pendencias-nao-faturadas.ts`)
  // — ver o mapeamento real em api/faturamento/[action].ts. Sem este override, o
  // ssrLoadModule abaixo tenta um arquivo que não existe e a rota cai no fallback
  // do SPA, devolvendo index.html em vez de JSON.
  const FATURAMENTO_HANDLER_OVERRIDES: Record<string, string> = {
    'pendencias-nao-faturadas': 'pendencias',
    'pendencia-lote-detalhe': 'pendencia-detalhe',
  };
  // DB_* é o MySQL de backup do laboratório: a fonte da aba Faturas (antes era o apLIS).
  // AWS_* / S3_BUCKET_NAME: arquivos de requisicaoimagem que a réplica não tem (S3 do apLIS).
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME',
    'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION', 'S3_BUCKET_NAME',
    // Situação de Guias: banco do sistema de Admissão (só leitura), site do apLIS e cron.
    'ADMISSAO_DB_URL', 'APLIS_BASE_URL', 'APLIS_USUARIO', 'APLIS_SENHA',
    'APLIS_AUTOMACAO_FAT_USUARIO', 'APLIS_AUTOMACAO_FAT_SENHA', 'CRON_SECRET',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'faturamento-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/faturamento\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !FATURAMENTO_ACTIONS.has(action)) return next();

        // Corpo JSON nas rotas de escrita. Sem isto o handler receberia `{}` e
        // recusaria toda criação de título por "parâmetro inválido" — só em dev,
        // porque na Vercel o parsing do body é automático.
        let body: Record<string, unknown> = {};
        if (req.method === 'POST') {
          try {
            await new Promise<void>((resolve, reject) => {
              let raw = '';
              req.on('data', (chunk) => { raw += chunk; });
              req.on('end', () => {
                try { body = raw ? JSON.parse(raw) : {}; resolve(); }
                catch { reject(new Error('JSON inválido')); }
              });
              req.on('error', reject);
            });
          } catch {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
            return;
          }
        }

        // Adapta o req/res cru do Node ao contrato Vercel que os handlers usam.
        // `action` entra no query junto dos filtros, como faz a rota dinâmica.
        const query: Record<string, string> = { action };
        for (const [chave, valor] of url.searchParams) query[chave] = valor;

        const vReq = Object.assign(req, { body, query });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
          // Bytes crus (imagem-legado-arquivo).
          send(payload: Buffer | string) {
            res.end(payload);
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const handlerName = FATURAMENTO_HANDLER_OVERRIDES[action] ?? action;
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/faturamento-${handlerName}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/faturamento/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// Espelho de dev de /api/qualidade/* (api/qualidade/[action].ts) — mesmo
// raciocínio do faturamentoApiPlugin logo acima (dispatcher dinâmico +
// MySQL de backup do laboratório). Sem este plugin, `npm run dev` (vite
// puro, sem runtime Vercel) não tem NADA servindo `/api/qualidade/*` — a
// requisição cai no fallback do SPA (GET) ou simplesmente 404 (POST, que é
// o método usado por todas as actions de Qualidade), mesmo com
// `vercel dev` rodando à parte: o browser está apontando pro servidor do
// vite, não pro do vercel dev, e não há proxy entre os dois neste arquivo.
function qualidadeApiPlugin(env: Record<string, string>): Plugin {
  const QUALIDADE_ACTIONS = new Set([
    'sync-ocorrencias', 'sync-cortesias', 'buscar-pii-cortesias',
    'sync-ihq', 'buscar-pii-ihq', 'buscar-detalhe-ihq', 'confirmar-vinculo-ihq',
    'sync-cancer', 'buscar-funil-cancer', 'buscar-detalhe-cancer',
    'gerar-exportacao-cancer', 'baixar-exportacao-cancer',
    'sync-requisicoes', 'buscar-pii-requisicoes',
  ]);
  // DB_* é o MySQL de backup do laboratório (mesma fonte de faturamento/apoio).
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME',
    'APLIS_CORTESIA_TIPO_AUTORIZACAO',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'qualidade-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/qualidade\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !QUALIDADE_ACTIONS.has(action) || req.method !== 'POST') return next();

        let body: Record<string, unknown> = {};
        try {
          await new Promise<void>((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
              try { body = raw ? JSON.parse(raw) : {}; resolve(); }
              catch { reject(new Error('JSON inválido')); }
            });
            req.on('error', reject);
          });
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
          return;
        }

        const vReq = Object.assign(req, { body, query: { action } });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/qualidade-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/qualidade/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// ── Dev-only middleware para POST /api/rh/{action} ────────────────────────────
// Espelha qualidadeApiPlugin — `npm run dev` é vite puro (sem runtime Vercel),
// sem este plugin as rotas de RH caem no fallback do SPA e o rhApi.ts estoura
// com "Unexpected token '<'" (issue 05 — holerites).
function rhApiPlugin(env: Record<string, string>): Plugin {
  const RH_ACTIONS = new Set(['holerites-preview', 'holerites-confirmar']);
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM',
    'APP_URL',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    // getSupabaseAdminClient lê SUPABASE_URL; no dev temos VITE_SUPABASE_URL
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
      process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
    }
  };

  return {
    name: 'rh-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/rh\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !RH_ACTIONS.has(action) || req.method !== 'POST') return next();

        let body: Record<string, unknown> = {};
        try {
          await new Promise<void>((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
              try { body = raw ? JSON.parse(raw) : {}; resolve(); }
              catch { reject(new Error('JSON inválido')); }
            });
            req.on('error', reject);
          });
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
          return;
        }

        const vReq = Object.assign(req, { body, query: { action } });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/rh-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/rh/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// ── Dev-only middleware para /api/ti/{action} (EVA, o agente de TI) ─────────────
// Espelha api/ti/[action].ts. GET para o cron (com CRON_SECRET) e POST para as ações
// da tela. Sem este plugin, `npm run dev` cai no fallback do SPA.
function tiApiPlugin(env: Record<string, string>): Plugin {
  const ACOES: Record<string, 'GET' | 'POST'> = {
    'agente-sync-cron': 'GET',
    'agente-sincronizar': 'POST',
    'agente-analisar': 'POST',
    'agente-perguntar': 'POST',
    'agente-cobranca-cron': 'GET',
    'agente-fechamento-cron': 'GET',
    'agente-cobrar': 'POST',
    'agente-avisar': 'POST',
    'agente-teste': 'POST',
    'waha-webhook': 'POST',
  };
  const SERVER_ENV_KEYS = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY',
    'CLAUDE_API_KEY', 'CLAUDE_WORKSPACE_ID', 'GEMINI_API_KEY', 'AGENTE_TI_GEMINI_MODEL',
    'GRANOLA_API_KEY', 'CRON_SECRET', 'APP_URL', 'WAHA_WEBHOOK_SECRET', 'WAHA_SESSION',
  ];

  const ensureProcessEnv = () => {
    for (const k of SERVER_ENV_KEYS) {
      if (env[k] && !process.env[k]) process.env[k] = env[k];
    }
    if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
  };

  return {
    name: 'ti-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/ti\/([^/]+)$/);
        const action = match?.[1];
        if (!action || !ACOES[action] || req.method !== ACOES[action]) return next();

        let body: Record<string, unknown> = {};
        if (req.method === 'POST') {
          try {
            await new Promise<void>((resolve, reject) => {
              let raw = '';
              req.on('data', (chunk) => { raw += chunk; });
              req.on('end', () => {
                try { body = raw ? JSON.parse(raw) : {}; resolve(); }
                catch { reject(new Error('JSON inválido')); }
              });
              req.on('error', reject);
            });
          } catch {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Body inválido' }));
            return;
          }
        }

        const query = { ...Object.fromEntries(url.searchParams), action };
        const vReq = Object.assign(req, { body, query });
        const vRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vRes; },
          json(payload: unknown) {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
            return vRes;
          },
        });

        try {
          ensureProcessEnv();
          const mod = await server.ssrLoadModule(`/api/_lib/handlers/ti-${action}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error(`[dev/ti/${action}]`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Erro interno' }));
          }
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // loadEnv com prefix '' carrega TODAS as vars (inclusive UMAMI_* sem prefixo VITE_)
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), notificationsApiPlugin(env), umamiApiPlugin(env), createUserApiPlugin(env), documentosApiPlugin(env), recepcaoAgendamentoApiPlugin(env), uploadDocumentoApiPlugin(env), apoioApiPlugin(env), faturamentoApiPlugin(env), qualidadeApiPlugin(env), rhApiPlugin(env), tiApiPlugin(env), atendimentoApiPlugin(env)],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});
