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
//   3c. Com o bloco `labpoints`: confere no LabPoints se o setor escolhido existe (só leitura).
//   4. auth.admin.createUser (não afeta a sessão do admin).
//   5. Grava o profile (UPDATE, ou INSERT se a linha não existir). Se falhar,
//      desfaz a conta no Auth — sem perfil = usuário barrado no login. O trigger
//      do perfil cria o colaborador do RH, já no departamento com esse nome.
//   5b. Com o bloco `labpoints`: cria a conta no LabPoints com o MESMO e-mail e a MESMA senha
//      temporária. Se falhar, a conta do Flow FICA (201 com `labpoints.status` ≠ 'criado').
//   6. Envia e-mail de boas-vindas com senha temporária + link do Slack, e o bloco do
//      LabPoints (`labpoints_bloco`) só se a conta de lá foi criada. Um e-mail para os dois.
//   7. Com o bloco `aplis`: cria o usuário no apLIS, copiando o acesso de um usuário-modelo.
//      É o passo irreversível, por isso vem por último. Se falhar, a conta do Flow FICA
//      (a resposta é 201 com `aplis.status` ≠ 'criado') e a tela oferece repetir só o apLIS.
//
// Outros modos:
//   - `previa` (com `aplis`): só lê o modelo no backup e devolve o resumo; não cria nada, em lugar nenhum.
//   - `somente_aplis` (com `aplis`): a conta do Flow já existe (confere e-mail + CPF); cria só o usuário do apLIS.
//   - `somente_labpoints` (com `labpoints`): a conta do Flow já existe (confere e-mail + CPF); cria só a conta
//      do LabPoints com uma NOVA senha temporária (a do Flow só existe no e-mail original) e manda o
//      template `labpoints_access`.
//   - `setores_labpoints`: devolve os setores do LabPoints para o formulário (o segredo da integração
//      não pode ir para o navegador, então a tela passa por aqui; evita também uma função serverless nova).

import { getSupabaseAdminClient } from './supabase.js';
import { sendTemplatedEmail, isValidEmail } from './email.js';
import { normalizeCPF, validateCPF } from './cpf.js';
import { generateTempPassword } from './tempPassword.js';
import {
  dependenciasPadrao,
  executarAplis,
  prepararAplis,
  type DependenciasAplis,
  type PedidoAplis,
  type ResultadoAplis,
  type StatusAplis,
} from './aplisSite/criarUsuarioAplis.js';
import {
  dependenciasLabpoints,
  validarSetorLabpoints,
  type DependenciasLabpoints,
  type ResultadoLabpoints,
  type StatusLabpoints,
} from './labpoints/cliente.js';
import { montarBlocoLabpoints, urlAppLabpoints } from './labpoints/blocoEmail.js';

export type ModoCriacao = 'criar' | 'previa' | 'somente_aplis' | 'somente_labpoints' | 'setores_labpoints';

const MODOS: readonly ModoCriacao[] = ['criar', 'previa', 'somente_aplis', 'somente_labpoints', 'setores_labpoints'];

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
  /**
   * Cria também a conta no LabPoints. `department` é o slug do setor NO LABPOINTS (a lista
   * vem do modo `setores_labpoints`), não o setor do Flow. Sem este bloco, nada é tocado lá.
   */
  labpoints?: { department?: string } | null;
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

const STATUS_HTTP_LABPOINTS: Record<StatusLabpoints, number> = {
  criado: 201,
  ja_existe: 409,
  setor_invalido: 422,
  recusado: 422,
  indisponivel: 502,
  incerto: 502,
  nao_configurado: 503,
};

type Supabase = ReturnType<typeof getSupabaseAdminClient>;

interface DadosConta {
  name: string;
  email: string;
  department: string;
  customRoleId: string;
  normalizedCpf: string;
}

/**
 * Passos 4 e 5: conta no Auth e perfil (com rollback do Auth se falhar). Devolve a senha temporária
 * para o chamador usar nos passos seguintes (LabPoints e e-mail de boas-vindas): ela só existe aqui.
 */
async function criarContaFlow(
  supabase: Supabase,
  { name, email, department, customRoleId, normalizedCpf }: DadosConta,
): Promise<{ falha: CreateUserFlowResult } | { userId: string; tempPassword: string }> {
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

  return { userId, tempPassword };
}

/**
 * Passo 6: e-mail de boas-vindas (best-effort). `comLabpoints` só é true quando a conta do LabPoints
 * foi criada: aí o bloco {{labpoints_bloco}} do template avisa que o mesmo e-mail e a mesma senha
 * temporária valem lá. Sem o placeholder no template (migration não aplicada) a variável é ignorada.
 */
async function enviarBoasVindas(
  { name, email, tempPassword, comLabpoints }: { name: string; email: string; tempPassword: string; comLabpoints: boolean },
): Promise<{ emailSent: boolean; warnings: string[] }> {
  const emailResult = await sendTemplatedEmail({
    to: email,
    templateSlug: 'welcome_new_user',
    variables: {
      name,
      login_email: email,
      temp_password: tempPassword,
      slack_invite_url: process.env.SLACK_INVITE_URL ?? '',
      labpoints_bloco: comLabpoints ? montarBlocoLabpoints() : '',
    },
  });

  // Avisos não-fatais (usuário foi criado com sucesso)
  const warnings: string[] = [];
  if (!emailResult.success) warnings.push(`E-mail de boas-vindas não enviado: ${emailResult.error ?? 'erro desconhecido'}`);
  if (!process.env.SLACK_INVITE_URL) warnings.push('SLACK_INVITE_URL não configurado — link do Slack ausente no e-mail.');

  return { emailSent: emailResult.success, warnings };
}

/** Setor do LabPoints pedido no corpo (slug), ou '' se o bloco `labpoints` não veio. */
const setorLabpointsDoPedido = (input: Partial<CreateUserInput>): string => (input.labpoints?.department ?? '').trim();

/** Modo `setores_labpoints`: lista os setores do LabPoints para o select do formulário. */
async function fluxoSetoresLabpoints(deps: DependenciasLabpoints): Promise<CreateUserFlowResult> {
  const r = await deps.listarSetores();
  // `in` e não `!r.ok`: com `strict: false` o TS não estreita união por discriminante booleano.
  if (!('setores' in r)) {
    return { status: r.status === 'nao_configurado' ? 503 : 502, payload: { success: false, error: r.mensagem } };
  }
  return { status: 200, payload: { success: true, setores: r.setores } };
}

/**
 * Modo `somente_labpoints`: repete só o LabPoints para quem já tem conta no Flow (e-mail + CPF
 * conferem). A senha do Flow não existe mais (só foi no e-mail original), então gera uma NOVA
 * senha temporária, cria a conta lá e manda um e-mail curto só com o acesso do LabPoints.
 */
async function fluxoSomenteLabpoints(
  supabase: Supabase,
  input: Partial<CreateUserInput>,
  deps: DependenciasLabpoints,
): Promise<CreateUserFlowResult> {
  const department = setorLabpointsDoPedido(input);
  if (!department) {
    return { status: 400, payload: { success: false, error: 'Selecione o setor do LabPoints.' } };
  }

  const email = (input.email ?? '').trim().toLowerCase();
  const cpf = normalizeCPF(input.cpf ?? '');

  // Só se cria conta no LabPoints para quem tem conta no Flow (e-mail e CPF conferem): evita digitação trocada.
  const { data: conta, error } = await supabase.from('user_profiles').select('id, name').eq('email', email).eq('cpf', cpf).maybeSingle();
  if (error) {
    console.error('[createUser] Erro ao conferir a conta do Flow:', error.message);
    return { status: 500, payload: { success: false, error: 'Erro ao conferir a conta do Flow.' } };
  }
  if (!conta) {
    return { status: 404, payload: { success: false, error: 'Não há conta do Flow com este e-mail e CPF. Nada foi criado no LabPoints.' } };
  }

  const problemaSetor = await validarSetorLabpoints(deps, department);
  if (problemaSetor) {
    return { status: problemaSetor.status, payload: { success: false, error: `LabPoints: ${problemaSetor.mensagem} Nada foi criado.` } };
  }

  const tempPassword = generateTempPassword();
  const labpoints = await deps.criarConta({ email, nome: conta.name, department, password: tempPassword });
  const resumo = { status: labpoints.status, mensagem: labpoints.mensagem };
  if (labpoints.status !== 'criado') {
    return {
      status: STATUS_HTTP_LABPOINTS[labpoints.status],
      payload: { success: false, error: labpoints.mensagem, labpoints: resumo },
    };
  }

  const emailResult = await sendTemplatedEmail({
    to: email,
    templateSlug: 'labpoints_access',
    variables: {
      name: conta.name,
      login_email: email,
      temp_password: tempPassword,
      labpoints_url: `${urlAppLabpoints()}/login`,
    },
  });

  const warnings = [...labpoints.avisos];
  if (!emailResult.success) {
    // A senha temporária só existe nesse e-mail: sem ele a pessoa precisa de "Esqueci minha senha" no LabPoints.
    warnings.push(
      `Conta criada no LabPoints, mas o e-mail com a senha não foi enviado: ${emailResult.error ?? 'erro desconhecido'}. A pessoa deve usar "Esqueci minha senha" no LabPoints.`,
    );
  }

  return {
    status: 201,
    payload: { success: true, emailSent: emailResult.success, warnings, labpoints: resumo },
  };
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
  labpointsDeps: DependenciasLabpoints = dependenciasLabpoints,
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
  if (!MODOS.includes(modo)) {
    return { status: 400, payload: { success: false, error: 'Modo inválido.' } };
  }
  if (modo === 'setores_labpoints') return fluxoSetoresLabpoints(labpointsDeps);
  if (modo === 'somente_labpoints') return fluxoSomenteLabpoints(supabase, input, labpointsDeps);
  if (modo === 'previa' || modo === 'somente_aplis') {
    return fluxoSomenteAplis(modo, supabase, caller.user.id, input, aplisDeps);
  }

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
  // Bloco `labpoints` presente sem setor: recusa antes de qualquer conta (o select é obrigatório na tela).
  const labpointsDepartment = setorLabpointsDoPedido(input);
  if (input.labpoints && !labpointsDepartment) {
    return { status: 400, payload: { success: false, error: 'Selecione o setor do LabPoints.' } };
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

  // ── 3c. LabPoints: o setor escolhido existe lá? (só leitura, antes de criar qualquer conta) ──
  // LabPoints fora do ar ou setor inválido recusam o cadastro inteiro ("Nada foi criado"), como no apLIS.
  if (labpointsDepartment) {
    const problemaSetor = await validarSetorLabpoints(labpointsDeps, labpointsDepartment);
    if (problemaSetor) {
      return { status: problemaSetor.status, payload: { success: false, error: `LabPoints: ${problemaSetor.mensagem} Nada foi criado.` } };
    }
  }

  // ── 4 e 5. Conta do Flow ────────────────────────────────────────────────────
  const conta = await criarContaFlow(supabase, { name, email, department, customRoleId, normalizedCpf });
  if ('falha' in conta) return conta.falha;

  const warnings: string[] = [];

  // ── 5b. Conta do LabPoints, com o mesmo e-mail e a mesma senha temporária ───
  // Antes do e-mail para o bloco do LabPoints só aparecer se a conta de lá existe. Se falhar, a conta
  // do Flow FICA (201 com aviso) e a tela oferece repetir só o LabPoints (modo `somente_labpoints`).
  let labpoints: ResultadoLabpoints | null = null;
  if (labpointsDepartment) {
    labpoints = await labpointsDeps.criarConta({
      email,
      nome: name,
      department: labpointsDepartment,
      password: conta.tempPassword,
    });
    if (labpoints.status === 'criado') warnings.push(...labpoints.avisos);
    else warnings.push(`A conta do Flow foi criada, mas a do LabPoints não: ${labpoints.mensagem}`);
  }

  // ── 6. E-mail de boas-vindas ────────────────────────────────────────────────
  const boasVindas = await enviarBoasVindas({
    name,
    email,
    tempPassword: conta.tempPassword,
    comLabpoints: labpoints?.status === 'criado',
  });
  warnings.push(...boasVindas.warnings);

  // ── 7. Usuário do apLIS (irreversível, por isso por último) ─────────────────
  let aplis: ResultadoAplis | null = null;
  if (preparado && !('problemas' in preparado)) {
    aplis = await executarAplis(preparado, caller.user.id, aplisDeps);
    if (aplis.status !== 'criado') {
      warnings.push(`A conta do Flow foi criada, mas o usuário do apLIS não: ${aplis.mensagem}`);
    }
  }

  return {
    status: 201,
    payload: {
      success: true,
      userId: conta.userId,
      emailSent: boasVindas.emailSent,
      warnings,
      ...(labpoints ? { labpoints: { status: labpoints.status, mensagem: labpoints.mensagem } } : {}),
      ...(aplis ? { aplis } : {}),
    },
  };
}
