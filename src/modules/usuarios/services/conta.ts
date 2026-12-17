// Leituras e gravações de perfis, CPFs e conta na gestão de Usuários.
// Mantém a ordem e as travas existentes no banco: RPCs de conta conferem permissão
// no servidor (`assert_can_manage_users` / `assert_can_delete_users`) e devolvem
// mensagens de erro prontas para exibição via RAISE EXCEPTION.

import { supabase } from '../../../lib/supabase';
import type { Department, UserProfile } from '../../../types';
import { definirDepartamentoDoUsuario } from '../../rh/departamentoDoRh';
import {
  juntarUsuariosComCpfs,
  type LinhaCpfUsuario,
  type LinhaPerfilUsuario,
} from '../domain/listaDeUsuarios';
import type { ResultadoDepartamentoRh } from '../domain/mensagemEdicaoUsuario';
import { salvarAlcadaDoUsuario, type DadosAlcadaUsuario } from './alcadas';

/**
 * Erro com mensagem pronta para o usuário final (RAISE do banco ou recusa de CPF).
 * Permite à tela distinguir avisos esperados de falhas inesperadas.
 */
export class ErroContaUsuario extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErroContaUsuario';
  }
}

/**
 * Lista perfis com o cargo e junta os CPFs pela RPC `usuarios_cpfs` (exige
 * `canManageUsers`). Se a RPC de CPFs falhar, registra no console e devolve a lista
 * sem CPF, sem derrubar a tela.
 */
export async function listarUsuariosComCpfs(): Promise<UserProfile[]> {
  // cpf não é legível por authenticated (20261202190000_user_profiles_sem_cpf_para_todos):
  // vem da RPC usuarios_cpfs, que exige canManageUsers, a mesma permissão desta tela.
  const [{ data, error }, cpfs] = await Promise.all([
    supabase
      .from('user_profiles')
      .select(
        'id, email, name, department, created_at, updated_at, custom_role_id, disabled_at, deleted_at, custom_roles(id, name, permissions)',
      )
      .order('created_at', { ascending: false }),
    supabase.rpc('usuarios_cpfs'),
  ]);

  if (error) throw error;
  if (cpfs.error) console.error('Erro ao carregar CPFs dos usuários:', cpfs.error);

  return juntarUsuariosComCpfs(
    (data ?? []) as unknown as LinhaPerfilUsuario[],
    cpfs.error ? [] : ((cpfs.data ?? []) as LinhaCpfUsuario[]),
  );
}

/** Lê o `login_aplis` de um usuário sob demanda ao abrir a edição. */
export async function lerLoginAplis(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('login_aplis')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;
  return (data as { login_aplis?: string | null } | null)?.login_aplis ?? '';
}

async function executarRpcDeConta(
  rpc: 'deactivate_user' | 'reactivate_user' | 'soft_delete_user',
  userId: string,
  erroPadrao: string,
  sucessoPadrao: string,
): Promise<string> {
  const { data, error } = await supabase.rpc(rpc, { p_user_id: userId });
  if (error) throw new ErroContaUsuario(error.message || erroPadrao);
  return (data as string | null) || sucessoPadrao;
}

export function desativarUsuario(userId: string): Promise<string> {
  return executarRpcDeConta(
    'deactivate_user',
    userId,
    'Erro ao desativar usuário.',
    'Usuário desativado com sucesso!',
  );
}

export function reativarUsuario(userId: string): Promise<string> {
  return executarRpcDeConta(
    'reactivate_user',
    userId,
    'Erro ao reativar usuário.',
    'Usuário reativado com sucesso!',
  );
}

export function excluirUsuario(userId: string): Promise<string> {
  return executarRpcDeConta(
    'soft_delete_user',
    userId,
    'Erro ao excluir usuário.',
    'Usuário removido com sucesso!',
  );
}

export async function alterarEmailDoUsuario(userId: string, novoEmail: string): Promise<void> {
  const { error } = await supabase.rpc('change_user_email', {
    p_user_id: userId,
    p_new_email: novoEmail,
  });
  // As mensagens do RAISE EXCEPTION já são escritas para o usuário final.
  if (error) throw new ErroContaUsuario(error.message || 'Erro ao alterar o e-mail.');
}

export async function definirLoginAplisDoUsuario(userId: string, login: string | null): Promise<void> {
  const { error } = await supabase.rpc('definir_login_aplis', {
    p_user_id: userId,
    p_login: login || null,
  });
  // As mensagens do RAISE já são escritas para o usuário final.
  if (error) throw new ErroContaUsuario(error.message || 'Erro ao salvar o login do apLIS.');
}

/**
 * Troca o CPF da conta pela RPC `usuario_trocar_cpf`. Um UPDATE direto em `user_profiles.cpf` é
 * recusado pelo banco para quem já tem colaborador (`user_profiles_cpf_igual_ao_do_rh`).
 * "Mesma pessoa" muda conta e colaborador no mesmo commit; "outra pessoa" desvincula o colaborador
 * antigo (que fica no RH com o histórico), encerra as sessões da conta e o sync cria o novo com `nome`.
 */
export async function trocarCpfDoUsuario(params: {
  userId: string;
  cpf: string | null;
  mesmaPessoa: boolean;
  nome: string;
}): Promise<void> {
  const { error } = await supabase.rpc('usuario_trocar_cpf', {
    p_user_id: params.userId,
    p_cpf: params.cpf,
    p_mesma_pessoa: params.mesmaPessoa,
    p_nome: params.nome,
  });
  if (!error) return;
  // As mensagens do RAISE EXCEPTION já são escritas para o usuário final.
  const recusadoPeloBanco = ['42501', '22023', '23514', 'P0002'].includes(error.code);
  if (!recusadoPeloBanco) console.error('Erro ao alterar o CPF:', error);
  throw new ErroContaUsuario(recusadoPeloBanco ? error.message : 'Erro ao alterar o CPF. Tente novamente.');
}

function enviarAvisoTrocaDeEmail(params: { nome: string; emailAntigo: string; emailNovo: string }): void {
  // Avisa no endereço novo — sem isso a pessoa só descobre a troca quando o login falha.
  // Best-effort: a troca já está commitada, uma falha de SMTP não pode derrubar a operação.
  void supabase.auth
    .getSession()
    .then(({ data: { session } }) =>
      fetch('/api/notifications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({
          to: params.emailNovo,
          templateSlug: 'user_email_changed',
          variables: {
            name: params.nome,
            old_email: params.emailAntigo,
            new_email: params.emailNovo,
          },
        }),
      }),
    )
    .catch((err) => console.warn('[UserManagement] Aviso de troca de e-mail não enviado:', err));
}

export interface EntradaSalvarEdicaoUsuario {
  userId: string;
  nome: string;
  nomeAtual: string;
  /**
   * Quem edita tem `canManageRoles`: grava nome, cargo e departamento direto no perfil. Sem ela,
   * o nome vai pela RPC `usuario_definir_nome` (`canManageUsers`), o cargo não muda e o
   * departamento só muda pelo colaborador do RH.
   */
  podeGerirCargos: boolean;
  email: string;
  emailAtual: string;
  loginAplis: string;
  loginAplisOriginal: string;
  customRoleId: string;
  departamento: Department;
  departamentoAtual: Department;
  cpfEditado: { cpf: string | null; mudou: boolean };
  /** Só conta quando um CPF existente é trocado: false = passar a conta para outra pessoa. */
  cpfMesmaPessoa: boolean;
  /** Chamado logo após a conta passar para outra pessoa, antes das etapas seguintes. */
  aoPassarContaParaOutraPessoa?: () => void;
  /** Alçada gravada por upsert na mesma posição do envio (erro apenas no console). */
  alcada?: DadosAlcadaUsuario;
}

export interface ResultadoSalvarEdicaoUsuario {
  emailAlterado: boolean;
  novoEmail: string;
  departamentoRh: ResultadoDepartamentoRh | null;
  departamentoNaoGravado: boolean;
}

/**
 * Grava a edição do usuário mantendo a ordem sem transação:
 * 1. CPF (RPC `usuario_trocar_cpf`): primeiro porque é a que mais recusa (CPF de outra pessoa),
 *    e a troca de e-mail derruba o acesso antigo na hora
 * 2. E-mail (RPC `change_user_email` + aviso `user_email_changed` best-effort)
 * 3. Login do apLIS (RPC `definir_login_aplis`)
 * 4. Com `canManageRoles`: update de `user_profiles` (nome, cargo e, só se mudou, departamento),
 *    conferindo a linha alterada. Sem ela: só o nome, pela RPC `usuario_definir_nome`
 * 5. Alçada (upsert em `user_approval_limits`; erro apenas no console)
 * 6. Departamento pelo RH (`definirDepartamentoDoUsuario`)
 */
export async function salvarEdicaoUsuario(
  entrada: EntradaSalvarEdicaoUsuario,
): Promise<ResultadoSalvarEdicaoUsuario> {
  const novoEmail = entrada.email.trim().toLowerCase();
  const emailAlterado = novoEmail !== entrada.emailAtual.trim().toLowerCase();

  if (entrada.cpfEditado.mudou) {
    await trocarCpfDoUsuario({
      userId: entrada.userId,
      cpf: entrada.cpfEditado.cpf,
      mesmaPessoa: entrada.cpfMesmaPessoa,
      nome: entrada.nome,
    });
    if (!entrada.cpfMesmaPessoa) entrada.aoPassarContaParaOutraPessoa?.();
  }

  if (emailAlterado) {
    await alterarEmailDoUsuario(entrada.userId, novoEmail);
    enviarAvisoTrocaDeEmail({
      nome: entrada.nome,
      emailAntigo: entrada.emailAtual,
      emailNovo: novoEmail,
    });
  }

  const novoLoginAplis = entrada.loginAplis.trim().toLowerCase();
  if (novoLoginAplis !== entrada.loginAplisOriginal.trim().toLowerCase()) {
    await definirLoginAplisDoUsuario(entrada.userId, novoLoginAplis || null);
  }

  // O departamento só vai quando foi mudado na tela: ao ganhar colaborador (troca de CPF acima), o
  // departamento do RH passa para a conta pelo trigger colaboradores_seguir_departamento, e regravar
  // o valor antigo do formulário desfaria isso. Quando muda, definirDepartamentoDoUsuario (abaixo)
  // leva a troca para o colaborador.
  if (entrada.podeGerirCargos) {
    // A RLS recusa sem erro (0 linhas): sem a conferência a tela dizia que salvou.
    const { data, error } = await supabase
      .from('user_profiles')
      .update({
        name: entrada.nome,
        custom_role_id: entrada.customRoleId || null,
        ...(entrada.departamento !== entrada.departamentoAtual ? { department: entrada.departamento } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', entrada.userId)
      .select('id');

    if (error) throw error;
    if (!data?.length) {
      // CPF, e-mail e login do apLIS (etapas 1 a 3) já foram gravados a esta altura.
      throw new ErroContaUsuario(
        'Nome, cargo e departamento não foram salvos: sem permissão, ou o usuário não existe mais. ' +
          'CPF, e-mail e login do apLIS, se mudaram, já foram salvos. Recarregue a página e confira.',
      );
    }
  } else if (entrada.nome.trim() !== entrada.nomeAtual.trim()) {
    const { error } = await supabase.rpc('usuario_definir_nome', {
      p_user: entrada.userId,
      p_nome: entrada.nome,
    });
    if (error) throw new ErroContaUsuario(error.message);
  }

  if (entrada.alcada) {
    await salvarAlcadaDoUsuario(entrada.userId, entrada.alcada);
  }

  let departamentoRh: ResultadoDepartamentoRh | null = null;
  if (entrada.departamento !== entrada.departamentoAtual) {
    departamentoRh = await definirDepartamentoDoUsuario(entrada.userId, entrada.departamento);
  }

  return {
    emailAlterado,
    novoEmail,
    departamentoRh,
    departamentoNaoGravado:
      !entrada.podeGerirCargos && departamentoRh !== null && departamentoRh.situacao !== 'ok',
  };
}
