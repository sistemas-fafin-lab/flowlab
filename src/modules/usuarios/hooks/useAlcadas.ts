// Hooks do react-query para níveis de alçada e alçadas dos usuários (ADR 0002).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarAlcadasDosUsuarios,
  listarNiveisDeAlcada,
  salvarNiveisDeAlcada,
} from '../services/alcadas';
import { chavesUsuarios } from './chaves';

/** Configuração dos níveis de alçada ordenada por `display_order`. */
export function useNiveisDeAlcada() {
  return useQuery({
    queryKey: chavesUsuarios.niveisDeAlcada,
    queryFn: listarNiveisDeAlcada,
  });
}

/** Salva alterações nos níveis de alçada e invalida níveis e alçadas dos usuários. */
export function useSalvarNiveisDeAlcada() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarNiveisDeAlcada,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.niveisDeAlcada }),
        // O limite efetivo de cada usuário depende do valor do nível.
        queryClient.invalidateQueries({ queryKey: chavesUsuarios.alcadas }),
      ]),
  });
}

/** Alçadas de aprovação dos usuários lidas da view `user_approval_limits_with_details`. */
export function useAlcadas() {
  return useQuery({
    queryKey: chavesUsuarios.alcadas,
    queryFn: listarAlcadasDosUsuarios,
  });
}
