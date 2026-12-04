// Cliente do Google Workspace da EVA (D51, issue 37): conta de serviço com delegação em todo o
// domínio, agindo como a conta fixa da TI (GOOGLE_EVA_CONTA) ou, só para ler o "fora do
// escritório", como cada membro.
//
// Sem o pacote googleapis (pesado para a function): o token sai de um JWT assinado com a chave da
// conta de serviço (RS256, node:crypto) e trocado em oauth2.googleapis.com/token (fluxo
// "JWT bearer" da documentação do Google). Um token por pessoa e escopo, guardado até perto de
// vencer (1 h).
//
// Variáveis (Vercel): GOOGLE_SA_CLIENT_EMAIL, GOOGLE_SA_PRIVATE_KEY (com \n escapado ou não),
// GOOGLE_EVA_CONTA (ex.: ti@laboratoriolab.com.br).
import { createSign } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Os escopos que o Admin do Google precisa delegar à conta de serviço (D51). */
export const ESCOPOS = {
  agenda: 'https://www.googleapis.com/auth/calendar.events',
  drive: 'https://www.googleapis.com/auth/drive.readonly',
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
} as const;
export type Escopo = keyof typeof ESCOPOS;

const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const TEMPO_LIMITE_MS = 20_000;
/** O token vale 1 h; troca 5 min antes. */
const MARGEM_MS = 5 * 60_000;

export interface ConfigGoogle { email: string; chave: string; conta: string }

export function configGoogle(env: NodeJS.ProcessEnv = process.env): ConfigGoogle | null {
  const email = env.GOOGLE_SA_CLIENT_EMAIL?.trim();
  const chave = env.GOOGLE_SA_PRIVATE_KEY;
  const conta = env.GOOGLE_EVA_CONTA?.trim().toLowerCase();
  if (!email || !chave?.trim() || !conta) return null;
  return { email, chave: chave.replace(/\\n/g, '\n'), conta };
}

export class ErroGoogle extends Error {
  constructor(mensagem: string, readonly status: number) {
    super(mensagem);
    this.name = 'ErroGoogle';
  }
}

export interface OpcoesChamada {
  metodo?: 'GET' | 'POST' | 'PATCH';
  corpo?: unknown;
  /** Em nome de quem (padrão: a conta fixa). */
  como?: string;
  /** A resposta é texto (exportação do Drive), não JSON. */
  texto?: boolean;
}

export interface ClienteGoogle {
  conta: string;
  chamar<T>(escopo: Escopo, url: string, opcoes?: OpcoesChamada): Promise<T>;
}

type Fetch = typeof fetch;

const base64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** O JWT da conta de serviço para `como`, assinado com a chave dela. */
export function montarAssercao(cfg: ConfigGoogle, como: string, escopo: string, agora: number): string {
  const iat = Math.floor(agora / 1000);
  const cabeca = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = base64url(JSON.stringify({ iss: cfg.email, sub: como, scope: escopo, aud: URL_TOKEN, iat, exp: iat + 3600 }));
  const assinatura = createSign('RSA-SHA256').update(`${cabeca}.${corpo}`).sign(cfg.chave);
  return `${cabeca}.${corpo}.${base64url(assinatura)}`;
}

/** "unauthorized_client: Client is unauthorized…" ou "403 PERMISSION_DENIED: …". */
async function lerErro(r: Response): Promise<string> {
  const corpo = await r.text().catch(() => '');
  try {
    const j = JSON.parse(corpo) as { error?: string | { message?: string; status?: string }; error_description?: string };
    if (typeof j.error === 'string') return `${j.error}${j.error_description ? `: ${j.error_description}` : ''}`;
    if (j.error?.message) return `${r.status} ${j.error.status ?? ''}: ${j.error.message}`.replace(/\s+:/, ':');
  } catch { /* não era JSON */ }
  return `${r.status} ${corpo.slice(0, 300)}`.trim();
}

const tokens = new Map<string, { token: string; vence: number }>();

/** Para os testes: começa sem token guardado. */
export function esquecerTokens() {
  tokens.clear();
}

export function criarClienteGoogle(cfg: ConfigGoogle, deps: { fetch?: Fetch; agora?: () => number } = {}): ClienteGoogle {
  const f = deps.fetch ?? fetch;
  const agora = deps.agora ?? Date.now;

  async function token(como: string, escopo: Escopo): Promise<string> {
    const chave = `${cfg.email}|${como}|${escopo}`;
    const guardado = tokens.get(chave);
    if (guardado && guardado.vence - MARGEM_MS > agora()) return guardado.token;
    let assercao: string;
    try {
      assercao = montarAssercao(cfg, como, ESCOPOS[escopo], agora());
    } catch (e) {
      throw new ErroGoogle(`invalid_client: chave da conta de serviço ilegível (${e instanceof Error ? e.message : String(e)})`, 0);
    }
    const r = await f(URL_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: assercao }).toString(),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    if (!r.ok) throw new ErroGoogle(`${await lerErro(r)} (${como})`, r.status);
    const j = (await r.json()) as { access_token: string; expires_in?: number };
    tokens.set(chave, { token: j.access_token, vence: agora() + (j.expires_in ?? 3600) * 1000 });
    return j.access_token;
  }

  return {
    conta: cfg.conta,
    async chamar<T>(escopo: Escopo, url: string, opcoes: OpcoesChamada = {}): Promise<T> {
      const como = (opcoes.como ?? cfg.conta).toLowerCase();
      const r = await f(url, {
        method: opcoes.metodo ?? 'GET',
        headers: {
          Authorization: `Bearer ${await token(como, escopo)}`,
          ...(opcoes.corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(opcoes.corpo !== undefined ? { body: JSON.stringify(opcoes.corpo) } : {}),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (!r.ok) throw new ErroGoogle(await lerErro(r), r.status);
      return (opcoes.texto ? await r.text() : await r.json()) as T;
    },
  };
}

/** O cliente com as variáveis da Vercel; null = o Google não está configurado. */
export function clienteGoogle(): ClienteGoogle | null {
  const cfg = configGoogle();
  return cfg ? criarClienteGoogle(cfg) : null;
}

/** A situação para Configurações e para a saúde das integrações (D39): o último erro ou nenhum. */
export async function registrarGoogle(db: SupabaseClient, erro: string | null, agora = new Date()): Promise<void> {
  const { error } = await db
    .from('ti_agente_config')
    .update(erro ? { google_ultimo_erro: erro.slice(0, 500) } : { google_ultimo_erro: null, google_verificado_em: agora.toISOString() })
    .eq('id', true);
  if (error) console.error('[EVA/google] registrar situação', error.message);
}
