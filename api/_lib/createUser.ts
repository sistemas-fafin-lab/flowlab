// api/_lib/createUser.ts
// Orquestração do cadastro de um novo usuário, operado por um admin com a
// permissão `canManageUsers`. Agnóstico de framework: retorna { status, payload }
// para ser relayed tanto pela rota Vercel quanto pelo middleware de dev do Vite.
//
// Fluxo (`modo: 'criar'`, o padrão):
//   1. Autoriza o chamador (token JWT) → exige canManageUsers no cargo.
//   2. Valida entradas e CPF.
//   3. Recusa se o CPF já pertence a outro perfil (antes de criar qualquer coisa).
//   3b. Com o bloco `aplis`: confere TUDO do apLIS que dá para conferir sem gravar
//      (modelo e login no backup, formato, confirmação) — antes de criar qualquer conta.
//   4. auth.admin.createUser (não afeta a sessão do admin).
//   5. Grava o profile (UPDATE, ou INSERT se a linha não existir). Se falhar,
//      desfaz a conta no Auth — sem perfil = usuário barrado no login. O trigger
//      do perfil cria o colaborador do RH, já no departamento com esse nome.
//   6. Envia e-mail de boas-vindas com senha temporária + link do Slack.
//   7. Com o bloco `aplis`: cria o usuário no apLIS, copiando o acesso de um usuário-modelo.
//      É o passo irreversível, por isso vem por último. Se falhar, a conta do Flow FICA
//      (a resposta é 201 com `aplis.status` ≠ 'criado') e a tela oferece repetir só o apLIS.
//
// Outros modos, sempre com o bloco `aplis`:
//   - `previa`: só lê o modelo no backup e devolve o resumo; não cria nada, em lugar nenhum.
//   - `somente_aplis`: a conta do Flow já existe (confere e-mail + CPF); cria só o usuário do apLIS.

import { randomBytes } from 'node:crypto';
import { getSupabaseAdminClient } from './supabase.js';
import { sendTemplatedEmail, isValidEmail } from './email.js';
import { normalizeCPF, validateCPF } from './cpf.js';
import {
  dependenciasPadrao,
  executarAplis,
  prepararAplis,
  type DependenciasAplis,
  type PedidoAplis,
  type ResultadoAplis,
  type StatusAplis,
} from './aplisSite/criarUsuarioAplis.js';

export type ModoCriacao = 'criar' | 'previa' | 'somente_aplis';

export interface CreateUserInput {
  name: string;
  email: string;
  cpf: string;
  department: string;
  customRoleId?: string | null;
  modo?: ModoCriacao;
  /** Dados do usuário do apLIS. Sem este bloco, nada do apLIS é tocado. */
  aplis?: {
    login?: string;
    modelo?: string;
    senhaInicial?: string;
    confirmoAtencao?: boolean;
  } | null;
}

export interface CreateUserFlowResult {
  status: number;
  payload: Record<string, unknown>;
}

// Cargo de sistema "Solicitante" (seed em 20260409120000_dynamic_roles_system).
// Espelha SOLICITANTE_ROLE_ID de src/utils/permissions.ts — a API tem tsconfig
// próprio e não importa de src/.
const SOLICITANTE_ROLE_ID = 'a0000000-0000-0000-0000-000000000003';

const STATUS_HTTP_APLIS: Record<StatusAplis, number> = {
  criado: 201,
  recusado: 422,
  incerto: 502,
  nao_enviado: 502,
  bloqueado: 409,
  sem_auditoria: 503,
};

function generateTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (set: string) => set[randomBytes(1)[0] % set.length];
  const base = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 8; i++) base.push(pick(all));
  // embaralha
  for (let i = base.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0] % (i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base.join('');
}

type Supabase = ReturnType<typeof getSupabaseAdminClient>;

interface DadosConta {
  name: string;
  email: string;
  department: string;
  customRoleId: string;
  normalizedCpf: string;
}

/** Passos 4 a 6: conta no Auth, perfil (com rollback do Auth se falhar) e e-mail de boas-vindas. */
async function criarContaFlow(
  supabase: Supabase,
  { name, email, department, customRoleId, normalizedCpf }: DadosConta,
): Promise<{ falha: CreateUserFlowResult } | { userId: string; emailSent: boolean; warnings: string[] }> {
  // ── 4. Cria o usuário no Auth (não afeta a sessão do admin) ──────────────────
  const tempPassword = generateTempPassword();
  const { data: created, error: createErr } = await supabase.auth.admin.createUser({
    email,
    password: tempPassword,
    email_confirm: true,
    // must_change_password marca que a senha é temporária: o app tranca a pessoa
    // numa tela de troca até que ela defina a própria (ver ForcePasswordChange).
    // Quem se auto-cadastra escolhe a senha na hora e não recebe a flag.
    user_metadata: { name, department, must_change_password: true },
  });

  if (createErr || !created?.user) {
    const msg = createErr?.message ?? 'Erro desconhecido';
    const alreadyExists = /already|exists|registered/i.test(msg);
    console.error('[createUser] Erro ao criar usuário no Auth:', msg);
    return {
      falha: {
        status: alreadyExists ? 409 : 500,
        payload: { success: false, error: alreadyExists ? 'Já existe um usuário com este email.' : 'Erro ao criar a conta de acesso.' },
      },
    };
  }

  const userId = created.user.id;

  // ── 5. Grava o perfil ───────────────────────────────────────────────────────
  // As permissões vêm só do cargo, que vem do formulário e nunca fica nulo (cai em
  // Solicitante). A coluna legada role não é gravada: o default do banco basta e
  // nada a lê (20261015180000_perm_sem_role_legado). Em bancos onde o trigger de
  // criação de perfil ainda existe a linha já está lá e o UPDATE resolve; onde ele
  // foi removido (20260721130000) o UPDATE não acha nada e o INSERT abaixo cria.
  const profilePatch: Record<string, unknown> = {
    name,
    department,
    cpf: normalizedCpf,
    custom_role_id: customRoleId,
    updated_at: new Date().toISOString(),
  };

  const { data: updated, error: profileErr } = await supabase
    .from('user_profiles')
    .update(profilePatch)
    .eq('id', userId)
    .select('id');

  // UPDATE que não encontra a linha devolve 0 linhas, não erro — então erro aqui é
  // falha real (o INSERT abaixo falharia igual) e não deve cair no fallback.
  let profileFailure: string | null = profileErr?.message ?? null;

  if (!profileFailure && (!updated || updated.length === 0)) {
    const { error: insertErr } = await supabase.from('user_profiles').insert({
      id: userId,
      email,
      name,
      custom_role_id: customRoleId,
      department,
      cpf: normalizedCpf,
    });
    profileFailure = insertErr?.message ?? null;
  }

  // Sem perfil o usuário autentica mas é barrado no login. Em vez de devolver 201
  // e deixar uma conta órfã, desfaz a criação no Auth (o ON DELETE CASCADE de
  // user_profiles.id leva junto qualquer linha parcial).
  if (profileFailure) {
    console.error('[createUser] Erro ao gravar o perfil:', profileFailure);
    const { error: rollbackErr } = await supabase.auth.admin.deleteUser(userId);
    if (rollbackErr) {
      console.error('[createUser] Falha ao desfazer a conta no Auth:', rollbackErr.message);
    }
    return {
      falha: {
        status: 500,
        payload: {
          success: false,
          error: rollbackErr
            ? 'Erro ao gravar o perfil e a conta de acesso não pôde ser desfeita. Contate o suporte.'
            : 'Erro ao gravar o perfil do usuário. Nenhuma conta foi criada — tente novamente.',
        },
      },
    };
  }

  // ── 6. E-mail de boas-vindas (best-effort) ──────────────────────────────────
  const emailResult = await sendTemplatedEmail({
    to: email,
    templateSlug: 'welcome_new_user',
    variables: {
      name,
      login_email: email,
      temp_password: tempPassword,
      slack_invite_url: process.env.SLACK_INVITE_URL ?? '',
    },
  });

  // Avisos não-fatais (usuário foi criado com sucesso)
  const warnings: string[] = [];
  if (!emailResult.success) warnings.push(`E-mail de boas-vindas não enviado: ${emailResult.error ?? 'erro desconhecido'}`);
  if (!process.env.SLACK_INVITE_URL) warnings.push('SLACK_INVITE_URL não configurado — link do Slack ausente no e-mail.');

  return { userId, emailSent: emailResult.success, warnings };
}

function pedidoAplis(input: Partial<CreateUserInput>, name: string, email: string, cpf: string): PedidoAplis {
  return {
    login: input.aplis?.login,
    modelo: input.aplis?.modelo,
    senhaInicial: input.aplis?.senhaInicial,
    confirmoAtencao: input.aplis?.confirmoAtencao === true,
    nome: name,
    email,
    cpf,
  };
}

const recusaAplis = (status: number, problemas: string[]): CreateUserFlowResult => ({
  status,
  payload: { success: false, error: `apLIS: ${problemas.join(' ')} Nada foi criado.`, problemas },
});

/** Modos `previa` e `somente_aplis`: não passam pela criação da conta do Flow. */
async function fluxoSomenteAplis(
  modo: 'previa' | 'somente_aplis',
  supabase: Supabase,
  callerId: string,
  input: Partial<CreateUserInput>,
  deps: DependenciasAplis,
): Promise<CreateUserFlowResult> {
  if (!input.aplis) {
    return { status: 400, payload: { success: false, error: 'Informe os dados do usuário do apLIS.' } };
  }
  const name = (input.name ?? '').trim();
  const email = (input.email ?? '').trim().toLowerCase();
  const cpf = normalizeCPF(input.cpf ?? '');

  if (modo === 'somente_aplis') {
    // Só se cria usuário no apLIS para quem tem conta no Flow (e-mail e CPF conferem): evita digitação trocada.
    const { data: conta, error } = await supabase.from('user_profiles').select('id').eq('email', email).eq('cpf', cpf).maybeSingle();
    if (error) {
      console.error('[createUser] Erro ao conferir a conta do Flow:', error.message);
      return { status: 500, payload: { success: false, error: 'Erro ao conferir a conta do Flow.' } };
    }
    if (!conta) {
      return { status: 404, payload: { success: false, error: 'Não há conta do Flow com este e-mail e CPF. Nada foi criado no apLIS.' } };
    }
  }

  const prep = await prepararAplis(pedidoAplis(input, name, email, cpf), modo === 'somente_aplis', deps);
  // `in` e não `!prep.ok`: com `strict: false` (api/tsconfig.json) o TS não estreita união por discriminante booleano.
  if ('problemas' in prep) return recusaAplis(prep.status, prep.problemas);

  if (modo === 'previa') {
    return {
      status: 200,
      payload: {
        success: true,
        previa: true,
        aplis: {
          novo: { login: prep.novo.login, nome: prep.novo.nome, email: prep.novo.email, cpfInformado: Boolean(prep.novo.cpf) },
          modelo: prep.resumo,
          avisos: prep.avisos,
        },
      },
    };
  }

  const aplis = await executarAplis(prep, callerId, deps);
  return {
    status: STATUS_HTTP_APLIS[aplis.status],
    payload: { success: aplis.status === 'criado', ...(aplis.status === 'criado' ? {} : { error: aplis.mensagem }), aplis },
  };
}

export async function createUserFlow(
  token: string | null,
  input: Partial<CreateUserInput>,
  aplisDeps: DependenciasAplis = dependenciasPadrao,
): Promise<CreateUserFlowResult> {
  const supabase = getSupabaseAdminClient();

  // ── 1. Autorização ──────────────────────────────────────────────────────────
  if (!token) {
    return { status: 401, payload: { success: false, error: 'Token de autenticação ausente.' } };
  }

  const { data: caller, error: callerErr } = await supabase.auth.getUser(token);
  if (callerErr || !caller?.user) {
    return { status: 401, payload: { success: false, error: 'Sessão inválida ou expirada.' } };
  }

  const { data: callerProfile } = await supabase
    .from('user_profiles')
    .select('custom_roles(permissions)')
    .eq('id', caller.user.id)
    .single();

  const callerPermissions: string[] = (callerProfile?.custom_roles as { permissions?: string[] } | null)?.permissions ?? [];
  const authorized = callerPermissions.includes('canManageUsers');

  if (!authorized) {
    return { status: 403, payload: { success: false, error: 'Sem permissão para cadastrar usuários.' } };
  }

  const modo = input.modo ?? 'criar';
  if (modo !== 'criar' && modo !== 'previa' && modo !== 'somente_aplis') {
    return { status: 400, payload: { success: false, error: 'Modo inválido.' } };
  }
  if (modo !== 'criar') return fluxoSomenteAplis(modo, supabase, caller.user.id, input, aplisDeps);

  // ── 2. Validação de entrada ─────────────────────────────────────────────────
  const name = (input.name ?? '').trim();
  const email = (input.email ?? '').trim().toLowerCase();
  const department = (input.department ?? '').trim();
  const customRoleId = input.customRoleId || SOLICITANTE_ROLE_ID;
  const normalizedCpf = normalizeCPF(input.cpf ?? '');

  if (!name || !email || !department) {
    return { status: 400, payload: { success: false, error: 'Campos obrigatórios ausentes: nome, email, departamento.' } };
  }
  if (!isValidEmail(email)) {
    return { status: 400, payload: { success: false, error: 'Endereço de email inválido.' } };
  }
  if (!validateCPF(normalizedCpf)) {
    return { status: 400, payload: { success: false, error: 'CPF inválido.' } };
  }

  // ── 2b. O cargo cabe em quem cadastra? ──────────────────────────────────────
  // A conta é gravada com a chave de serviço, então a trava do banco
  // (perm_protege_perfil: trocar cargo exige canManageRoles) não vale aqui. Sem
  // canManageRoles, o cargo do usuário novo só pode ter permissões que quem
  // cadastra já tem; senão canManageUsers bastava para criar um Administrador.
  if (customRoleId !== SOLICITANTE_ROLE_ID) {
    const { data: cargo, error: cargoErr } = await supabase
      .from('custom_roles')
      .select('permissions')
      .eq('id', customRoleId)
      .maybeSingle();
    if (cargoErr) {
      console.error('[createUser] Erro ao ler o cargo:', cargoErr.message);
      return { status: 500, payload: { success: false, error: 'Erro ao conferir o cargo escolhido.' } };
    }
    if (!cargo) {
      return { status: 400, payload: { success: false, error: 'Cargo inexistente.' } };
    }
    const permissoesDoCargo: string[] = Array.isArray(cargo.permissions) ? cargo.permissions : [];
    const acimaDoChamador = permissoesDoCargo.filter((p) => !callerPermissions.includes(p));
    if (acimaDoChamador.length > 0 && !callerPermissions.includes('canManageRoles')) {
      return {
        status: 403,
        payload: {
          success: false,
          error: 'Este cargo tem permissões que você não tem. Escolha outro cargo ou peça a quem gerencia cargos.',
        },
      };
    }
  }

  // ── 3. CPF já vinculado a outro perfil? ─────────────────────────────────────
  // user_profiles.cpf é UNIQUE (20250525130000_user_whitelist.sql). Sem esta
  // checagem a conta no Auth é criada primeiro e só depois o perfil leva 23505 —
  // sobrando uma conta no Auth sem perfil. Foi assim que nasceram as contas
  // duplicadas.
  const { data: cpfOwner, error: cpfLookupErr } = await supabase
    .from('user_profiles')
    .select('name, email')
    .eq('cpf', normalizedCpf)
    .maybeSingle();

  if (cpfLookupErr) {
    console.error('[createUser] Erro ao verificar o CPF:', cpfLookupErr.message);
    return { status: 500, payload: { success: false, error: 'Erro ao verificar o CPF.' } };
  }

  if (cpfOwner) {
    return {
      status: 409,
      payload: {
        success: false,
        error: `Este CPF já está vinculado ao usuário ${cpfOwner.name} (${cpfOwner.email}).`,
      },
    };
  }

  // ── 3b. apLIS: tudo que dá para conferir sem gravar, ANTES de criar qualquer conta ──
  let preparado: Awaited<ReturnType<typeof prepararAplis>> | null = null;
  if (input.aplis) {
    preparado = await prepararAplis(pedidoAplis(input, name, email, normalizedCpf), true, aplisDeps);
    if ('problemas' in preparado) return recusaAplis(preparado.status, preparado.problemas);
  }

  // ── 4 a 6. Conta do Flow ────────────────────────────────────────────────────
  const conta = await criarContaFlow(supabase, { name, email, department, customRoleId, normalizedCpf });
  if ('falha' in conta) return conta.falha;

  // ── 7. Usuário do apLIS (irreversível, por isso por último) ─────────────────
  let aplis: ResultadoAplis | null = null;
  if (preparado && !('problemas' in preparado)) {
    aplis = await executarAplis(preparado, caller.user.id, aplisDeps);
    if (aplis.status !== 'criado') {
      conta.warnings.push(`A conta do Flow foi criada, mas o usuário do apLIS não: ${aplis.mensagem}`);
    }
  }

  return {
    status: 201,
    payload: {
      success: true,
      userId: conta.userId,
      emailSent: conta.emailSent,
      warnings: conta.warnings,
      ...(aplis ? { aplis } : {}),
    },
  };
}
