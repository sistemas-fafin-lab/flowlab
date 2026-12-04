// api/_lib/consultaAcessos.ts
// "Esta pessoa já existe?" nos três sistemas (Flow, apLIS e LabPoints), SÓ LEITURA. Alimenta o modo `consultar` do
// /api/users/create (o painel do modal "Novo Usuário") e as recusas do servidor antes de criar qualquer conta.
//
// Chaves de busca de cada sistema:
//   - Flow:      e-mail e CPF (user_profiles).
//   - apLIS:     login, CPF, e-mail e nome (autusuario, no backup, que atrasa cerca de 1 dia: quem foi criado hoje
//                ainda não aparece). Só volta login, nome, situação e o motivo do casamento, nunca e-mail nem CPF.
//   - LabPoints: só e-mail (lá não existe CPF). Só volta se existe e o setor.
//
// A consulta nunca lança: cada sistema responde com seu próprio `status`, e um deles estar fora do ar não derruba
// a resposta dos outros. Não loga e-mail, CPF nem nome.

import type { getSupabaseAdminClient } from './supabase.js';
import type { DependenciasAplis } from './aplisSite/criarUsuarioAplis.js';
import type { BuscaContato, ErroBanco, UsuarioAplisEncontrado } from './aplisSite/usuarioModelo.js';
import type { DependenciasLabpoints } from './labpoints/cliente.js';

type Supabase = ReturnType<typeof getSupabaseAdminClient>;

// ── Flow ────────────────────────────────────────────────────────────────────

export interface PerfilFlow {
  id: string;
  name: string;
  email: string;
  cpf: string | null;
  deleted_at: string | null;
  disabled_at: string | null;
}

const COLUNAS_FLOW = 'id, name, email, cpf, deleted_at, disabled_at';

/** Perfis do Flow com este e-mail e/ou este CPF (`''` = não buscar por esse critério). */
export async function buscarPerfisFlow(
  supabase: Supabase,
  email: string,
  cpf: string,
): Promise<{ erro: string } | { porEmail: PerfilFlow | null; porCpf: PerfilFlow | null }> {
  const buscar = async (coluna: 'email' | 'cpf', valor: string): Promise<PerfilFlow | null> => {
    const { data, error } = await supabase.from('user_profiles').select(COLUNAS_FLOW).eq(coluna, valor).limit(2);
    if (error) throw new Error(error.message);
    return ((data ?? [])[0] as PerfilFlow | undefined) ?? null;
  };
  try {
    const [porEmail, porCpf] = await Promise.all([
      email ? buscar('email', email) : Promise.resolve(null),
      cpf ? buscar('cpf', cpf) : Promise.resolve(null),
    ]);
    return { porEmail, porCpf };
  } catch (e) {
    console.error('[consultaAcessos] Erro ao consultar o Flow:', e instanceof Error ? e.message : 'erro desconhecido');
    return { erro: 'Não foi possível consultar o Flow.' };
  }
}

export interface ConsultaFlow {
  status: 'ok' | 'erro';
  mensagem?: string;
  existe: boolean;
  /** A conta achada pelo e-mail; se não houver, a achada pelo CPF. */
  conta?: { nome: string; email: string; desativada: boolean; removida: boolean };
  /** Preenchido quando o e-mail e o CPF não são da mesma conta, ou o CPF é de uma conta com outro e-mail. */
  conflito?: string;
}

function resumirFlow(r: Awaited<ReturnType<typeof buscarPerfisFlow>>): ConsultaFlow {
  // `in` e não `r.erro`: com `strict: false` o TS não estreita união por discriminante opcional.
  if ('erro' in r) return { status: 'erro', mensagem: r.erro, existe: false };
  const { porEmail, porCpf } = r;
  const achada = porEmail ?? porCpf;
  if (!achada) return { status: 'ok', existe: false };

  let conflito: string | undefined;
  if (porEmail && porCpf && porEmail.id !== porCpf.id) {
    conflito = `O CPF informado é de ${porCpf.name} (${porCpf.email}) e o e-mail é de ${porEmail.name}. Confira os dados.`;
  } else if (!porEmail && porCpf) {
    conflito = `Este CPF já está na conta de ${porCpf.name} (${porCpf.email}), com outro e-mail.`;
  }
  return {
    status: 'ok',
    existe: true,
    conta: { nome: achada.name, email: achada.email, desativada: Boolean(achada.disabled_at), removida: Boolean(achada.deleted_at) },
    ...(conflito ? { conflito } : {}),
  };
}

// ── apLIS ───────────────────────────────────────────────────────────────────

/** `forte`: quase certo que é a mesma pessoa (mesmo login, ou mesmo CPF de um usuário ativo). O resto é só indício. */
export type EncontradoAplis = UsuarioAplisEncontrado & { forte: boolean };

export interface ConsultaAplis {
  status: 'ok' | 'indisponivel';
  mensagem?: string;
  encontrados: EncontradoAplis[];
}

const ehForte = (u: UsuarioAplisEncontrado): boolean => u.por.includes('login') || (u.por.includes('cpf') && !u.inativo);

/**
 * Quem do apLIS casa com o que foi informado. Sem a função de busca nas dependências (testes antigos) devolve
 * `ok` e vazio: a ausência de consulta nunca vira recusa.
 */
export async function buscarNoAplis(deps: DependenciasAplis, busca: BuscaContato): Promise<ConsultaAplis> {
  if (!deps.buscarContatos) return { status: 'ok', encontrados: [] };
  try {
    const r: UsuarioAplisEncontrado[] | ErroBanco = await deps.buscarContatos(busca);
    // A mensagem do banco (host, usuário, erro de conexão) já foi para o log do servidor em `comConexao`: a tela só
    // recebe um texto fixo.
    if (!Array.isArray(r)) return { status: 'indisponivel', mensagem: 'Não foi possível consultar o apLIS.', encontrados: [] };
    return { status: 'ok', encontrados: r.map((u) => ({ ...u, forte: ehForte(u) })) };
  } catch (e) {
    console.error('[consultaAcessos] Erro ao consultar o apLIS:', e instanceof Error ? e.message : 'erro desconhecido');
    return { status: 'indisponivel', mensagem: 'Não foi possível consultar o apLIS.', encontrados: [] };
  }
}

// ── LabPoints ───────────────────────────────────────────────────────────────

export interface ConsultaLabpoints {
  status: 'ok' | 'indisponivel' | 'nao_configurado';
  mensagem?: string;
  existe: boolean;
  /** Slug do setor gravado lá, quando a conta existe. */
  setor?: string | null;
}

async function consultarLabpoints(deps: DependenciasLabpoints, email: string): Promise<ConsultaLabpoints> {
  try {
    const r = await deps.consultarEmail(email);
    if ('existe' in r) return { status: 'ok', existe: r.existe, ...(r.existe ? { setor: r.setor } : {}) };
    return { status: r.status, mensagem: r.mensagem, existe: false };
  } catch (e) {
    console.error('[consultaAcessos] Erro ao consultar o LabPoints:', e instanceof Error ? e.message : 'erro desconhecido');
    return { status: 'indisponivel', mensagem: 'Não foi possível consultar o LabPoints.', existe: false };
  }
}

// ── Os três ─────────────────────────────────────────────────────────────────

export interface ConsultaAcessos {
  flow: ConsultaFlow;
  aplis: ConsultaAplis;
  labpoints: ConsultaLabpoints;
}

export interface PedidoConsulta {
  /** Já em minúsculas e válido. */
  email: string;
  /** Só dígitos e válido, ou ''. */
  cpf: string;
  nome: string;
}

/** Consulta os três sistemas ao mesmo tempo. Só lê. */
export async function consultarAcessos(
  supabase: Supabase,
  { email, cpf, nome }: PedidoConsulta,
  aplisDeps: DependenciasAplis,
  labpointsDeps: DependenciasLabpoints,
): Promise<ConsultaAcessos> {
  const [flow, aplis, labpoints] = await Promise.all([
    buscarPerfisFlow(supabase, email, cpf).then(resumirFlow),
    buscarNoAplis(aplisDeps, { email, cpf, nome: nome.length >= 3 ? nome : '' }),
    consultarLabpoints(labpointsDeps, email),
  ]);
  return { flow, aplis, labpoints };
}
