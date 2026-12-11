// Hooks do react-query para usuários de TI e checagem de CPF (ADR 0002).

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { derivarUsuariosTI } from '../domain/chamados';
import { listarUsuariosTI, verificarCpfCadastradoTI } from '../services/usuarios';
import type { UsuarioPerfilTI } from '../types';
import { chavesTI } from './chaves';

const SEM_USUARIOS: UsuarioPerfilTI[] = [];

/**
 * Consulta única de `user_profiles` compartilhada por Kanban, Drawer e Lista de chamados.
 * Deriva `nomesUsuarios`, `equipeTIAtiva` (sem desativados/excluídos) e `equipeTITodos`.
 */
export function useUsuariosTI({ enabled = true } = {}) {
  const query = useQuery({
    queryKey: chavesTI.usuarios,
    queryFn: listarUsuariosTI,
    enabled,
  });

  const derivados = useMemo(
    () => derivarUsuariosTI(query.data ?? SEM_USUARIOS),
    [query.data],
  );

  return {
    ...query,
    ...derivados,
  };
}

/** Confere via `rpc('cpf_ja_cadastrado')` se o CPF (11 dígitos) já tem conta no FlowLab. */
export function useCpfJaCadastradoTI(digits: string, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesTI.cpfCadastrado(digits),
    queryFn: () => verificarCpfCadastradoTI(digits),
    enabled: enabled && digits.length === 11,
  });
}
