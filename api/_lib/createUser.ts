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
//   3c. Com o bloco `labpoints`: confere no LabPoints se o setor escolhido existe e se o e-mail ainda não tem conta
//      lá (só leitura). Com o bloco `aplis`, recusa também se o CPF já é de um usuário ativo do apLIS.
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
//   - `consultar`: SÓ LEITURA. Diz se a pessoa já existe no Flow, no apLIS e no LabPoints (ver consultaAcessos.ts).
//   - `acessos` (com `aplis` e/ou `labpoints`): cria SÓ esses acessos, sem criar conta no Flow. Serve para quem já
//      tem conta no Flow (confere e-mail + CPF) e para quem não tem nenhuma (CPF opcional). O LabPoints sai com uma
//      senha temporária nova e o e-mail `labpoints_access`; o apLIS usa a senha inicial digitada, como sempre.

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
  buscarNoAplis,
  buscarPerfisFlow,
  consultarAcessos,
  type ConsultaAplis,
} from './consultaAcessos.js';
import {
  contaExistenteLabpoints,
  dependenciasLabpoints,
  validarSetorLabpoints,
  type DependenciasLabpoints,
  type ResultadoLabpoints,
  type StatusLabpoints,
} from './labpoints/cliente.js';
import { montarBlocoLabpoints, urlAppLabpoints } from './labpoints/blocoEmail.js';

export type ModoCriacao =
  | 'criar'
  | 'previa'
  | 'somente_aplis'
  | 'somente_labpoints'
  | 'setores_labpoints'
  | 'consultar'
  | 'acessos';

const MODOS: readonly ModoCriacao[] = [
  'criar',
  'previa',
  'somente_aplis',
  'somente_labpoints',
  'setores_labpoints',
  'consultar',
  'acessos',
];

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
 * Cria a conta no LabPoints com uma senha temporária NOVA (a do Flow só existe no e-mail de boas-vindas original,
 * ou nem existe, se a pessoa não tem conta no Flow) e manda o e-mail curto `labpoints_access`. Só manda o e-mail
 * se a conta foi criada. A senha nunca sai daqui nem entra em aviso.
 */
async function criarLabpointsComSenhaNova(
  deps: DependenciasLabpoints,
  { email, nome, department }: { email: string; nome: string; department: string },
): Promise<{ labpoints: ResultadoLabpoints; emailSent: boolean; warnings: string[] }> {
  const tempPassword = generateTempPassword();
  const labpoints = await deps.criarConta({ email, nome, department, password: tempPassword });
  if (labpoints.status !== 'criado') return { labpoints, emailSent: false, warnings: [] };

  const emailResult = await sendTemplatedEmail({
    to: email,
    templateSlug: 'labpoints_access',
    variables: {
      name: nome,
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
  return { labpoints, emailSent: emailResult.success, warnings };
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

  const criada = await criarLabpointsComSenhaNova(deps, { email, nome: conta.name, department });
  const resumo = { status: criada.labpoints.status, mensagem: criada.labpoints.mensagem };
  if (criada.labpoints.status !== 'criado') {
    return {
      status: STATUS_HTTP_LABPOINTS[criada.labpoints.status],
      payload: { success: false, error: criada.labpoints.mensagem, labpoints: resumo },
    };
  }

  return {
    status: 201,
    payload: { success: true, emailSent: criada.emailSent, warnings: criada.warnings, labpoints: resumo },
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

/**
 * apLIS: quase certeza de que a pessoa já tem usuário (mesmo CPF de um usuário ativo). Devolve o motivo da recusa,
 * ou null. Casamento só por e-mail ou nome é indício, não recusa: e-mail compartilhado e homônimo existem.
 * Se a busca não puder ser feita (sem a função nas dependências, banco fora) NÃO recusa: o login já foi conferido.
 */
async function duplicadoForteAplis(deps: DependenciasAplis, cpf: string): Promise<string | null> {
  if (!cpf) return null;
  const r: ConsultaAplis = await buscarNoAplis(deps, { cpf });
  const fortes = r.encontrados.filter((u) => u.forte);
  if (!fortes.length) return null;
  return `Já existe usuário no apLIS com este CPF: ${fortes.map((u) => `${u.login} (${u.nome})`).join(', ')}.`;
}

/**
 * Situação de Guias (design D6): o filtro "Só as que eu admiti" precisa do login do apLIS da pessoa. Aqui é o
 * único ponto onde a conta do Flow e o login novo do apLIS existem juntos. Falha não desfaz nada: o vínculo
 * também é editável na gestão de usuários.
 */
async function vincularLoginAplis(supabase: Supabase, userId: string, login: string): Promise<void> {
  try {
    const { error } = await supabase.from('user_profiles').update({ login_aplis: login.toLowerCase() }).eq('id', userId);
    if (error) console.error('[createUser] não foi possível gravar login_aplis:', error.message);
  } catch (err) {
    console.error('[createUser] não foi possível gravar login_aplis:', err instanceof Error ? err.message : err);
  }
}

/** Modo `consultar`: só leitura. A pessoa já existe no Flow, no apLIS, no LabPoints? */
async function fluxoConsultar(
  supabase: Supabase,
  input: Partial<CreateUserInput>,
  aplisDeps: DependenciasAplis,
  labpointsDeps: DependenciasLabpoints,
): Promise<CreateUserFlowResult> {
  const email = (input.email ?? '').trim().toLowerCase();
  const cpf = normalizeCPF(input.cpf ?? '');
  if (!isValidEmail(email)) {
    return { status: 400, payload: { success: false, error: 'Endereço de email inválido.' } };
  }
  if (cpf && !validateCPF(cpf)) {
    return { status: 400, payload: { success: false, error: 'CPF inválido.' } };
  }
  const nome = (input.name ?? '').replace(/\s+/g, ' ').trim();
  const consulta = await consultarAcessos(supabase, { email, cpf, nome }, aplisDeps, labpointsDeps);
  return { status: 200, payload: { success: true, consulta } };
}

/**
 * Modo `acessos`: cria SÓ o apLIS e/ou o LabPoints, sem criar conta no Flow.
 *
 * Quem é a pessoa: se já há conta no Flow com este e-mail, o CPF dela tem que ser informado e conferir (evita
 * e-mail digitado errado cair noutra pessoa) e o nome vem da conta do Flow. Se não há, o CPF é opcional e vale o
 * nome digitado. Tudo que dá para conferir sem gravar vem antes (apLIS, setor e e-mail no LabPoints): qualquer
 * recusa deixa tudo como estava. Depois cria o LabPoints (senha temporária nova + e-mail próprio) e, por último,
 * o apLIS (irreversível). Cada um é independente: se um falha o outro segue, e a resposta traz o desfecho de cada.
 */
async function fluxoAcessos(
  supabase: Supabase,
  callerId: string,
  input: Partial<CreateUserInput>,
  aplisDeps: DependenciasAplis,
  labpointsDeps: DependenciasLabpoints,
): Promise<CreateUserFlowResult> {
  const nomeInformado = (input.name ?? '').replace(/\s+/g, ' ').trim();
  const email = (input.email ?? '').trim().toLowerCase();
  const cpf = normalizeCPF(input.cpf ?? '');
  const setorLabpoints = setorLabpointsDoPedido(input);

  if (!input.aplis && !input.labpoints) {
    return { status: 400, payload: { success: false, error: 'Escolha onde criar: apLIS e/ou LabPoints.' } };
  }
  if (input.labpoints && !setorLabpoints) {
    return { status: 400, payload: { success: false, error: 'Selecione o setor do LabPoints.' } };
  }
  if (!isValidEmail(email)) {
    return { status: 400, payload: { success: false, error: 'Endereço de email inválido.' } };
  }
  if (cpf && !validateCPF(cpf)) {
    return { status: 400, payload: { success: false, error: 'CPF inválido.' } };
  }

  // ── Quem é a pessoa no Flow ─────────────────────────────────────────────────
  const perfis = await buscarPerfisFlow(supabase, email, cpf);
  // `in` e não `perfis.erro`: com `strict: false` o TS não estreita união por discriminante opcional.
  if ('erro' in perfis) {
    return { status: 500, payload: { success: false, error: 'Erro ao conferir a conta do Flow.' } };
  }
  const { porEmail, porCpf } = perfis;
  if (porCpf && (!porEmail || porCpf.id !== porEmail.id)) {
    return {
      status: 409,
      payload: {
        success: false,
        error: `Este CPF já está na conta do Flow de ${porCpf.name} (${porCpf.email}). Use o e-mail dela ou corrija o CPF. Nada foi criado.`,
      },
    };
  }
  if (porEmail) {
    if (porEmail.deleted_at) {
      return { status: 409, payload: { success: false, error: 'A conta do Flow desta pessoa foi removida. Nada foi criado.' } };
    }
    if (!cpf) {
      return {
        status: 409,
        payload: { success: false, error: 'Já há conta do Flow com este e-mail. Informe o CPF dela para conferir. Nada foi criado.' },
      };
    }
    if (normalizeCPF(porEmail.cpf ?? '') !== cpf) {
      return { status: 409, payload: { success: false, error: 'O CPF informado não confere com o da conta do Flow deste e-mail. Nada foi criado.' } };
    }
  }

  const nome = porEmail?.name ?? nomeInformado;
  if (nome.length < 3) {
    return { status: 400, payload: { success: false, error: 'Informe o nome completo.' } };
  }

  // ── Tudo que dá para conferir sem gravar, antes de criar qualquer coisa ──────
  let preparado: Awaited<ReturnType<typeof prepararAplis>> | null = null;
  if (input.aplis) {
    preparado = await prepararAplis(pedidoAplis(input, nome, email, cpf), true, aplisDeps);
    if ('problemas' in preparado) return recusaAplis(preparado.status, preparado.problemas);
    const duplicado = await duplicadoForteAplis(aplisDeps, cpf);
    if (duplicado) return recusaAplis(409, [duplicado]);
  }
  if (setorLabpoints) {
    const problema = (await validarSetorLabpoints(labpointsDeps, setorLabpoints)) ?? (await contaExistenteLabpoints(labpointsDeps, email));
    if (problema) {
      return { status: problema.status, payload: { success: false, error: `LabPoints: ${problema.mensagem} Nada foi criado.` } };
    }
  }

  // ── Criação: LabPoints, depois o apLIS (irreversível, por último) ────────────
  const warnings: string[] = [];

  let labpoints: ResultadoLabpoints | null = null;
  let emailSent = false;
  if (setorLabpoints) {
    const criada = await criarLabpointsComSenhaNova(labpointsDeps, { email, nome, department: setorLabpoints });
    labpoints = criada.labpoints;
    emailSent = criada.emailSent;
    if (labpoints.status === 'criado') warnings.push(...criada.warnings);
    else warnings.push(`A conta do LabPoints não foi criada: ${labpoints.mensagem}`);
  }

  let aplis: ResultadoAplis | null = null;
  if (preparado && !('problemas' in preparado)) {
    aplis = await executarAplis(preparado, callerId, aplisDeps);
    if (aplis.status !== 'criado') warnings.push(`O usuário do apLIS não foi criado: ${aplis.mensagem}`);
    else if (porEmail) await vincularLoginAplis(supabase, porEmail.id, aplis.login);
  }

  const criouAlgum = labpoints?.status === 'criado' || aplis?.status === 'criado';
  const resumoLabpoints = labpoints ? { status: labpoints.status, mensagem: labpoints.mensagem } : null;
  // Sem nada criado, o status HTTP e a mensagem são os da primeira falha (a tela mostra o desfecho de cada um).
  const falha = labpoints && labpoints.status !== 'criado' ? labpoints : null;
  const statusFalha = falha ? STATUS_HTTP_LABPOINTS[falha.status] : aplis ? STATUS_HTTP_APLIS[aplis.status] : 500;
  const mensagemFalha = falha?.mensagem ?? aplis?.mensagem ?? 'Não foi possível criar os acessos.';

  return {
    status: criouAlgum ? 201 : statusFalha,
    payload: {
      success: criouAlgum,
      ...(criouAlgum ? {} : { error: mensagemFalha }),
      flowExistia: Boolean(porEmail),
      emailSent,
      warnings,
      ...(resumoLabpoints ? { labpoints: resumoLabpoints } : {}),
      ...(aplis ? { aplis } : {}),
    },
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
  if (modo === 'consultar') return fluxoConsultar(supabase, input, aplisDeps, labpointsDeps);
  if (modo === 'acessos') return fluxoAcessos(supabase, caller.user.id, input, aplisDeps, labpointsDeps);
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
    const duplicado = await duplicadoForteAplis(aplisDeps, normalizedCpf);
    if (duplicado) return recusaAplis(409, [duplicado]);
  }

  // ── 3c. LabPoints: o setor escolhido existe lá? (só leitura, antes de criar qualquer conta) ──
  // LabPoints fora do ar ou setor inválido recusam o cadastro inteiro ("Nada foi criado"), como no apLIS.
  if (labpointsDepartment) {
    const problemaSetor = await validarSetorLabpoints(labpointsDeps, labpointsDepartment);
    if (problemaSetor) {
      return { status: problemaSetor.status, payload: { success: false, error: `LabPoints: ${problemaSetor.mensagem} Nada foi criado.` } };
    }
    // E-mail que já tem conta no LabPoints (por exemplo, criada pelo cadastro antigo): recusa antes de criar o Flow.
    const jaTemConta = await contaExistenteLabpoints(labpointsDeps, email);
    if (jaTemConta) {
      return { status: jaTemConta.status, payload: { success: false, error: `LabPoints: ${jaTemConta.mensagem} Nada foi criado.` } };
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
    } else {
      await vincularLoginAplis(supabase, conta.userId, aplis.login);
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
