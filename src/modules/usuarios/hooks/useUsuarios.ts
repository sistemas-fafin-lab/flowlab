// Hooks do react-query para perfis, CPFs e conta na gestão de Usuários (ADR 0002).
// Privacidade: a chave `['usuarios', 'lista']` contém CPFs vindos da RPC `usuarios_cpfs`
// e só deve ser usada por telas restritas a `canManageUsers`. O cliente do react-query
// é recriado quando o usuário muda, então nada sobrevive ao logout.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  alterarEmailDoUsuario,
  definirLoginAplisDoUsuario,
  desativarUsuario,
  excluirUsuario,
  lerLoginAplis,
  listarUsuariosComCpfs,
  reativarUsuario,
  salvarEdicaoUsuario,
  type EntradaSalvarEdicaoUsuario,
} from '../services/conta';

export const chavesUsuarios = {
  lista: ['usuarios', 'lista'] as const,
  loginAplis: (userId: string) => ['usuarios', userId, 'login-aplis'] as const,
};

/** Lista completa de usuários com cargo e CPF (uso exclusivo de telas com `canManageUsers`). */
export function useUsuarios() {
  return useQuery({
    queryKey: chavesUsuarios.lista,
    queryFn: listarUsuariosComCpfs,
  });
}

/** Login do apLIS de um usuário, buscado sob demanda ao abrir o formulário de edição. */
export function useLoginAplis(userId: string | null) {
  return useQuery({
    queryKey: chavesUsuarios.loginAplis(userId ?? ''),
    queryFn: () => lerLoginAplis(userId!),
    enabled: !!userId,
  });
}

function useMutacaoListaUsuarios<TEntrada, TRetorno>(
  acao: (entrada: TEntrada) => Promise<TRetorno>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: acao,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesUsuarios.lista }),
  });
}

export function useDesativarUsuario() {
  return useMutacaoListaUsuarios(desativarUsuario);
}

export function useReativarUsuario() {
  return useMutacaoListaUsuarios(reativarUsuario);
}

export function useExcluirUsuario() {
  return useMutacaoListaUsuarios(excluirUsuario);
}

export function useAlterarEmailUsuario() {
  return useMutacaoListaUsuarios(({ userId, novoEmail }: { userId: string; novoEmail: string }) =>
    alterarEmailDoUsuario(userId, novoEmail),
  );
}

export function useDefinirLoginAplis() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, login }: { userId: string; login: string | null }) =>
      definirLoginAplisDoUsuario(userId, login),
    onSuccess: (_data, { userId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.lista }),
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.loginAplis(userId) }),
      ]),
  });
}

export function useSalvarEdicaoUsuario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entrada: EntradaSalvarEdicaoUsuario) => salvarEdicaoUsuario(entrada),
    // Usa onSettled em vez de onSuccess porque a edição grava em etapas sem transação:
    // se e-mail ou login do apLIS já tiverem commitado antes de uma etapa posterior falhar,
    // invalidar aqui evita que a lista ou o login fiquem defasados no cache.
    onSettled: (_data, _error, entrada) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.lista }),
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.loginAplis(entrada.userId) }),
      ]),
  });
}
