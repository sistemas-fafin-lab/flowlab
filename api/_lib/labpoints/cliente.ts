// api/_lib/labpoints/cliente.ts
// Cliente server-to-server da Edge Function `create-account` do LabPoints (repositório irmão
// `labpoints`, supabase/functions/create-account). Cria a conta do colaborador no LabPoints
// com a MESMA senha temporária do e-mail de boas-vindas do FlowLab.
//
// Variáveis de ambiente (nunca no cliente):
//   LABPOINTS_API_URL  URL completa da função, ex.: https://<ref>.supabase.co/functions/v1/create-account
//   LABPOINTS_API_KEY  segredo compartilhado (= FLOWLAB_INTEGRATION_KEY lá). Vai em Authorization: Bearer.
//
// Nunca lança: todo desfecho vira um `StatusLabpoints`, para o createUser tratar falha do
// LabPoints como parcial (a conta do Flow fica) em vez de derrubar o cadastro.
// A senha NUNCA entra em log, mensagem ou resposta. Só as mensagens do próprio endpoint
// (campo `error`, truncado) são repassadas.

export interface SetorLabpoints {
  slug: string;
  label: string;
}

export interface PedidoContaLabpoints {
  email: string;
  nome: string;
  department: string;
  password: string;
}

export type StatusLabpoints =
  | 'criado'
  | 'ja_existe'
  | 'setor_invalido'
  | 'recusado'
  | 'indisponivel' // nada foi criado: LabPoints fora do ar, chave recusada, erro conhecido
  | 'incerto' // sem resposta confiável: a conta PODE ter sido criada
  | 'nao_configurado';

export interface ResultadoLabpoints {
  status: StatusLabpoints;
  mensagem: string;
  /** Avisos não fatais do endpoint (ex.: setor não gravado). */
  avisos: string[];
  userId?: string;
}

export type ResultadoSetores =
  | { ok: true; setores: SetorLabpoints[] }
  | { ok: false; status: 'indisponivel' | 'nao_configurado'; mensagem: string };

export interface DependenciasLabpoints {
  listarSetores: () => Promise<ResultadoSetores>;
  criarConta: (pedido: PedidoContaLabpoints) => Promise<ResultadoLabpoints>;
}

const TIMEOUT_MS = 10_000;
const MENSAGEM_MAX = 200;

type Config = { url: string; key: string };

function lerConfig(): Config | { erro: string } {
  const url = process.env.LABPOINTS_API_URL?.trim();
  const key = process.env.LABPOINTS_API_KEY?.trim();
  if (!url || !key) return { erro: 'Integração com o LabPoints não configurada (LABPOINTS_API_URL / LABPOINTS_API_KEY).' };

  // O segredo vai no header: só sai em https (localhost liberado para desenvolvimento).
  let host: string;
  let protocolo: string;
  try {
    const u = new URL(url);
    host = u.hostname;
    protocolo = u.protocol;
  } catch {
    return { erro: 'LABPOINTS_API_URL não é uma URL válida.' };
  }
  const local = host === 'localhost' || host === '127.0.0.1';
  if (protocolo !== 'https:' && !(local && protocolo === 'http:')) {
    return { erro: 'LABPOINTS_API_URL precisa ser https.' };
  }
  return { url, key };
}

type Resposta =
  | { transporte: 'ok'; status: number; corpo: Record<string, unknown> }
  | { transporte: 'falhou' };

async function chamar(config: Config, metodo: 'GET' | 'POST', corpo?: unknown): Promise<Resposta> {
  try {
    const res = await fetch(config.url, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${config.key}`,
        ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      // Nunca seguir redirecionamento: o corpo do POST leva a senha e o header leva o segredo.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const texto = await res.text();
    let json: unknown = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    const objeto = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
    return { transporte: 'ok', status: res.status, corpo: objeto };
  } catch (err) {
    // Nunca logar o pedido: ele carrega a senha. Só o tipo do erro.
    console.error('[labpoints] Falha de transporte:', err instanceof Error ? err.name : 'erro desconhecido');
    return { transporte: 'falhou' };
  }
}

function texto(valor: unknown, padrao: string): string {
  return typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, MENSAGEM_MAX) : padrao;
}

const MSG_CHAVE_RECUSADA = 'O LabPoints recusou a chave de integração (LABPOINTS_API_KEY).';

async function listarSetores(): Promise<ResultadoSetores> {
  const config = lerConfig();
  if ('erro' in config) return { ok: false, status: 'nao_configurado', mensagem: config.erro };

  const r = await chamar(config, 'GET');
  if (r.transporte === 'falhou') {
    return { ok: false, status: 'indisponivel', mensagem: 'O LabPoints não respondeu. Tente novamente em instantes.' };
  }
  if (r.status === 401 || r.status === 403) return { ok: false, status: 'indisponivel', mensagem: MSG_CHAVE_RECUSADA };

  const lista = r.corpo.departments;
  if (r.status !== 200 || r.corpo.success !== true || !Array.isArray(lista)) {
    return { ok: false, status: 'indisponivel', mensagem: texto(r.corpo.error, 'O LabPoints não conseguiu listar os setores.') };
  }

  const setores: SetorLabpoints[] = [];
  for (const item of lista) {
    const s = item as { slug?: unknown; label?: unknown };
    if (typeof s?.slug === 'string' && typeof s?.label === 'string') setores.push({ slug: s.slug, label: s.label });
  }
  return { ok: true, setores };
}

async function criarConta(pedido: PedidoContaLabpoints): Promise<ResultadoLabpoints> {
  const config = lerConfig();
  if ('erro' in config) return { status: 'nao_configurado', mensagem: config.erro, avisos: [] };

  const r = await chamar(config, 'POST', pedido);
  if (r.transporte === 'falhou') {
    return {
      status: 'incerto',
      mensagem: 'O LabPoints não respondeu: a conta pode ter sido criada, com a mesma senha temporária do FlowLab. Confira antes de repetir.',
      avisos: [],
    };
  }

  const { status, corpo } = r;
  const codigo = typeof corpo.code === 'string' ? corpo.code : '';

  if (status === 201 && corpo.success === true) {
    const avisos = Array.isArray(corpo.warnings)
      ? corpo.warnings.map((w) => texto((w as { message?: unknown })?.message, '')).filter(Boolean)
      : [];
    return { status: 'criado', mensagem: 'Conta criada no LabPoints.', avisos, userId: typeof corpo.userId === 'string' ? corpo.userId : undefined };
  }
  if (status === 409) {
    return { status: 'ja_existe', mensagem: 'Já existe uma conta no LabPoints com este e-mail. Nada foi alterado lá.', avisos: [] };
  }
  if (status === 422 && codigo === 'department_invalid') {
    return { status: 'setor_invalido', mensagem: 'O setor escolhido não existe (ou está inativo) no LabPoints.', avisos: [] };
  }
  if (status === 400 || status === 422) {
    return { status: 'recusado', mensagem: texto(corpo.error, 'O LabPoints recusou os dados da conta.'), avisos: [] };
  }
  if (status === 401 || status === 403) {
    return { status: 'indisponivel', mensagem: MSG_CHAVE_RECUSADA, avisos: [] };
  }
  // Erros que o endpoint reconhece como "nada foi criado" (ele desfaz a conta se o perfil falha).
  if (status >= 500 && ['not_configured', 'create_failed', 'profile_missing'].includes(codigo)) {
    return { status: 'indisponivel', mensagem: texto(corpo.error, 'O LabPoints não conseguiu criar a conta.'), avisos: [] };
  }
  // 502/503/504 do gateway etc.: não dá para saber se a conta nasceu.
  return {
    status: 'incerto',
    mensagem: 'Resposta inesperada do LabPoints: a conta pode ter sido criada. Confira antes de repetir.',
    avisos: [],
  };
}

export const dependenciasLabpoints: DependenciasLabpoints = { listarSetores, criarConta };

/**
 * Confere, sem criar nada, se o setor escolhido existe no LabPoints.
 * Devolve `null` se está tudo certo, ou o problema (status HTTP + mensagem) para recusar o pedido.
 * (Não é uma união discriminada por `ok`: com `strict: false` o TS não a estreita — api/tsconfig.json.)
 */
export async function validarSetorLabpoints(
  deps: DependenciasLabpoints,
  department: string,
): Promise<{ status: number; mensagem: string } | null> {
  const r = await deps.listarSetores();
  if (!('setores' in r)) return { status: r.status === 'nao_configurado' ? 503 : 502, mensagem: r.mensagem };
  if (!r.setores.some((s) => s.slug === department)) {
    return { status: 422, mensagem: 'O setor escolhido não existe (ou está inativo) no LabPoints.' };
  }
  return null;
}
