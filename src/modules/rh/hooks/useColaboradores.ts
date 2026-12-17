import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { definirDepartamentoDoColaborador } from '../departamentoDoRh';
import type { AtualizarCadastroInput, Colaborador } from '../types';

interface ColaboradorRow {
  id: string;
  user_profile_id: string | null;
  nome: string;
  email: string | null;
  cpf: string;
  departamento_id: string | null;
  cargo: string | null;
  data_admissao: string | null;
  data_desligamento: string | null;
  status: Colaborador['status'];
  matricula: string | null;
  created_at: string;
  updated_at: string;
  user_profiles: { name: string; email: string; disabled_at: string | null } | null;
  departamento_ref: { nome: string; departamento_responsaveis: { colaborador_id: string }[] | null } | null;
}

const mapColaborador = (row: ColaboradorRow): Colaborador => ({
  id: row.id,
  userProfileId: row.user_profile_id,
  nome: row.nome,
  email: row.email,
  cpf: row.cpf,
  departamentoId: row.departamento_id,
  departamentoNome: row.departamento_ref?.nome ?? null,
  cargo: row.cargo,
  dataAdmissao: row.data_admissao,
  dataDesligamento: row.data_desligamento,
  status: row.status,
  matricula: row.matricula,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  usuarioVinculado: row.user_profiles
    ? { nome: row.user_profiles.name, email: row.user_profiles.email, desativado: row.user_profiles.disabled_at !== null }
    : null,
  gestores: [],
});

/**
 * Preenche `gestores` com os gestores do departamento de cada um, pelo nome que
 * já está na própria lista (os responsáveis são colaboradores).
 */
const resolverGestores = (rows: ColaboradorRow[]): Colaborador[] => {
  const nomePorId = new Map(rows.map((r) => [r.id, r.nome]));
  return rows.map((row) => ({
    ...mapColaborador(row),
    gestores: (row.departamento_ref?.departamento_responsaveis ?? [])
      .map((r) => nomePorId.get(r.colaborador_id))
      .filter((nome): nome is string => !!nome)
      .sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }));
};

interface UseColaboradoresResult {
  colaboradores: Colaborador[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  /** Issue 02 — edita cargo/data_admissao/matricula (e departamento_id, se vier). Retorna mensagem de erro, ou null se ok. */
  atualizarCadastro: (id: string, dados: AtualizarCadastroInput) => Promise<string | null>;
  /** Issue 03 — vincula um user_profile ainda não vinculado. Bloqueia (mensagem clara) se o user_profile já está vinculado a outro colaborador. */
  vincularUsuario: (colaboradorId: string, userProfileId: string) => Promise<string | null>;
  /** Issue 03 — remove o vínculo sem apagar colaborador nem usuário. */
  desvincularUsuario: (colaboradorId: string) => Promise<string | null>;
  /**
   * Desativa (bloqueia o login, dados intactos) ou reativa o usuário vinculado — as mesmas
   * RPCs da tela de Usuários, que exigem canManageUsers. Retorna mensagem de erro, ou null se ok.
   */
  alterarAcessoUsuario: (userProfileId: string, ativar: boolean) => Promise<string | null>;
  /** Coloca o colaborador num departamento (ou tira, com null). Pede canManageDepartamentos (trigger do banco). */
  definirDepartamento: (colaboradorId: string, departamentoId: string | null) => Promise<string | null>;
}

export function useColaboradores(): UseColaboradoresResult {
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const fetchColaboradores = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('colaboradores')
        // Gestores do departamento: ids pelo embed, nomes em resolverGestores.
        .select(
          '*, user_profiles(name, email, disabled_at), departamento_ref:departamentos!departamento_id(nome, departamento_responsaveis(colaborador_id))',
        )
        .order('nome', { ascending: true });

      if (fetchError) throw fetchError;
      if (requestIdRef.current !== requestId) return;

      setColaboradores(resolverGestores((data as ColaboradorRow[] | null) ?? []));
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      console.error('Erro ao carregar colaboradores:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os colaboradores.');
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchColaboradores();
  }, [fetchColaboradores]);

  const atualizarCadastro = useCallback(async (id: string, dados: AtualizarCadastroInput): Promise<string | null> => {
    if (dados.dataAdmissao) {
      // Data local (não UTC) — mesmo critério de "hoje" usado na validação de
      // EditarCadastroSection, para não divergir perto da virada do dia num
      // fuso atrás de UTC (ex.: America/Sao_Paulo).
      const agora = new Date();
      const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
      if (dados.dataAdmissao > hoje) {
        return 'Data de admissão não pode ser futura.';
      }
    }
    try {
      const { error: erro } = await supabase
        .from('colaboradores')
        .update({
          cargo: dados.cargo ?? null,
          data_admissao: dados.dataAdmissao ?? null,
          matricula: dados.matricula ?? null,
        })
        .eq('id', id);
      if (erro) throw new Error(erro.message);
      // Pela RPC: os pedidos de pagamento aguardando seguem para o gestor do departamento novo.
      if (dados.departamentoId !== undefined) await definirDepartamentoDoColaborador(id, dados.departamentoId);
      await fetchColaboradores();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Não foi possível salvar as alterações.';
    }
  }, [fetchColaboradores]);

  const vincularUsuario = useCallback(async (colaboradorId: string, userProfileId: string): Promise<string | null> => {
    try {
      const { error: erro } = await supabase
        .from('colaboradores')
        .update({ user_profile_id: userProfileId })
        .eq('id', colaboradorId);
      if (erro) {
        if (erro.code === '23505') {
          return 'Este usuário já está vinculado a outro colaborador.';
        }
        throw new Error(erro.message);
      }
      await fetchColaboradores();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Não foi possível vincular o usuário.';
    }
  }, [fetchColaboradores]);

  const desvincularUsuario = useCallback(async (colaboradorId: string): Promise<string | null> => {
    try {
      const { error: erro } = await supabase
        .from('colaboradores')
        .update({ user_profile_id: null })
        .eq('id', colaboradorId);
      if (erro) throw new Error(erro.message);
      await fetchColaboradores();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Não foi possível desvincular o usuário.';
    }
  }, [fetchColaboradores]);

  const alterarAcessoUsuario = useCallback(async (userProfileId: string, ativar: boolean): Promise<string | null> => {
    const { error: erro } = await supabase.rpc(ativar ? 'reactivate_user' : 'deactivate_user', { p_user_id: userProfileId });
    if (erro) {
      console.error(`Erro ao ${ativar ? 'reativar' : 'desativar'} usuário:`, erro);
      return erro.message?.trim() || `Não foi possível ${ativar ? 'reativar' : 'desativar'} o usuário.`;
    }
    await fetchColaboradores();
    return null;
  }, [fetchColaboradores]);

  const definirDepartamento = useCallback(async (colaboradorId: string, departamentoId: string | null): Promise<string | null> => {
    try {
      // Pela RPC: os pedidos de pagamento aguardando seguem para o gestor do departamento novo.
      await definirDepartamentoDoColaborador(colaboradorId, departamentoId);
      await fetchColaboradores();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Não foi possível mudar o departamento.';
    }
  }, [fetchColaboradores]);

  return {
    colaboradores,
    loading,
    error,
    refetch: fetchColaboradores,
    atualizarCadastro,
    vincularUsuario,
    desvincularUsuario,
    alterarAcessoUsuario,
    definirDepartamento,
  };
}
