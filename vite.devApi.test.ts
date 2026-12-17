import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { devApiPlugin } from './vite.devApi';

// Uma pasta api/ de exemplo, no formato do projeto: dispatchers [action].ts e
// rotas estáticas ao lado deles.
const ARQUIVOS: Record<string, string> = {
  'api/area/[action].ts': `
    export default async function handler(req, res) {
      res.status(200).json({ via: 'dispatcher', method: req.method, query: req.query, body: req.body, env: process.env.SEGREDO_DO_SERVIDOR ?? null });
    }`,
  'api/area/estatica.ts': `
    export default async function handler(req, res) {
      res.status(201).json({ via: 'estatica', query: req.query });
    }`,
  'api/area/cru.ts': `
    export const config = { api: { bodyParser: false } };
    export default async function handler(req, res) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      res.status(200).json({ tamanho: Buffer.concat(chunks).length, body: req.body ?? null });
    }`,
  'api/area/binario.ts': `
    export default async function handler(req, res) {
      res.setHeader('Content-Type', 'image/png');
      res.status(200).send(Buffer.from([1, 2, 3]));
    }`,
  'api/area/quebra.ts': `
    export default async function handler() { throw new Error('falhou no handler'); }`,
  'api/sem-pacote/[action].ts': `
    import { algo } from 'pacote-que-nao-existe-flowlab';
    export default async function handler(req, res) { res.status(200).json({ algo }); }`,
  'api/_lib/segredo.ts': `
    export default async function handler(req, res) { res.status(200).json({ vazou: true }); }`,
  'index.html': '<!doctype html><title>spa</title>',
};

let raiz: string;
let server: ViteDevServer;
let base: string;

beforeAll(async () => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'devapi-'));
  for (const [rel, conteudo] of Object.entries(ARQUIVOS)) {
    fs.mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true });
    fs.writeFileSync(path.join(raiz, rel), conteudo);
  }
  server = await createServer({
    root: raiz,
    configFile: false,
    logLevel: 'silent',
    server: { port: 0, host: '127.0.0.1' },
    plugins: [devApiPlugin({ SEGREDO_DO_SERVIDOR: 'abc', VITE_PUBLICA: 'x' })],
  });
  await server.listen();
  const { port } = server.httpServer!.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
}, 30_000);

afterAll(async () => {
  await server?.close();
  if (raiz) fs.rmSync(raiz, { recursive: true, force: true });
});

describe('devApiPlugin: /api no npm run dev, como na Vercel', () => {
  it('manda a action para o dispatcher [action].ts, com a query da URL', async () => {
    const r = await fetch(`${base}/api/area/listar?mes=2026-12&tag=a&tag=b`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      via: 'dispatcher',
      method: 'GET',
      query: { action: 'listar', mes: '2026-12', tag: ['a', 'b'] },
    });
  });

  it('prefere a rota estática ao dispatcher, como a Vercel', async () => {
    const r = await fetch(`${base}/api/area/estatica`);
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ via: 'estatica', query: {} });
  });

  it('entrega o corpo JSON já interpretado em req.body', async () => {
    const r = await fetch(`${base}/api/area/salvar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 7, nome: 'x' }),
    });
    expect(await r.json()).toMatchObject({ method: 'POST', body: { id: 7, nome: 'x' } });
  });

  it('recusa JSON malformado com 400', async () => {
    const r = await fetch(`${base}/api/area/salvar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{quebrado',
    });
    expect(r.status).toBe(400);
  });

  it('deixa o corpo cru para quem declara bodyParser: false', async () => {
    const r = await fetch(`${base}/api/area/cru`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(1234),
    });
    expect(await r.json()).toEqual({ tamanho: 1234, body: null });
  });

  it('envia bytes crus com res.send(Buffer)', async () => {
    const r = await fetch(`${base}/api/area/binario`);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('passa ao handler as variáveis do servidor que estão no .env', async () => {
    const r = await fetch(`${base}/api/area/qualquer`);
    expect(await r.json()).toMatchObject({ env: 'abc' });
  });

  it('responde 500 em JSON quando o handler lança erro', async () => {
    const r = await fetch(`${base}/api/area/quebra`);
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ success: false, error: 'falhou no handler' });
  });

  it('num pacote faltando, diz qual é e sugere npm install', async () => {
    const r = await fetch(`${base}/api/sem-pacote/listar`);
    expect(r.status).toBe(500);
    const { success, error } = await r.json();
    expect(success).toBe(false);
    expect(error).toContain("pacote 'pacote-que-nao-existe-flowlab'");
    expect(error).toContain('npm install');
  });

  it('não expõe api/_lib nem áreas que não existem', async () => {
    for (const caminho of ['/api/_lib/segredo', '/api/nao-existe/x']) {
      const r = await fetch(`${base}${caminho}`);
      expect(r.headers.get('content-type') ?? '').not.toContain('application/json');
    }
  });
});
