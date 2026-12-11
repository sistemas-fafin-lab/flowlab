// Regras puras para chamados de TI: hidratação com joins/nomes, derivação da equipe de TI,
// filtros da lista de solicitações e normalização de tags.

import type { ITRequest, UsuarioPerfilTI } from '../types';

export interface LinhaChamadoTI extends Omit<ITRequest, 'assigned_to' | 'kanban_hidden'> {
  assigned_to?: string[] | null;
  kanban_hidden?: boolean | null;
  requester?: { name?: string | null; email?: string | null } | null;
  project?: { id: string; name?: string | null; color?: string | null } | null;
  sprint?: { id: string; name?: string | null; status?: string | null } | null;
}

export interface PessoaEquipeTI {
  id: string;
  name: string;
}

export interface UsuariosTIDerivados {
  nomesUsuarios: Record<string, string>;
  /** Equipe atribuível (`department = 'TI'`, sem desativados nem excluídos), usada na lista de solicitações. */
  equipeTIAtiva: PessoaEquipeTI[];
  /** Todos os usuários com `department = 'TI'` (ordenados por nome), usados no Kanban e no Drawer. */
  equipeTITodos: PessoaEquipeTI[];
}

export interface FiltrosListaChamados {
  busca: string;
  status: string;
  tipo: string;
}

/** Deriva o mapa de nomes completo e as duas visões da equipe de TI a partir de `user_profiles`. */
export function derivarUsuariosTI(usuarios: readonly UsuarioPerfilTI[]): UsuariosTIDerivados {
  const nomesUsuarios: Record<string, string> = {};
  const equipeTIAtiva: PessoaEquipeTI[] = [];
  const equipeTITodos: PessoaEquipeTI[] = [];

  for (const u of usuarios) {
    nomesUsuarios[u.id] = u.name;
    if (u.department === 'TI') {
      const pessoa = { id: u.id, name: u.name };
      equipeTITodos.push(pessoa);
      if (!u.disabled_at && !u.deleted_at) {
        equipeTIAtiva.push(pessoa);
      }
    }
  }

  equipeTIAtiva.sort((a, b) => a.name.localeCompare(b.name));
  equipeTITodos.sort((a, b) => a.name.localeCompare(b.name));

  return { nomesUsuarios, equipeTIAtiva, equipeTITodos };
}

/** Hidrata uma linha vinda de `it_requests` (com joins opcionais) e resolve nomes dos responsáveis. */
export function hidratarChamadoTI(
  linha: LinhaChamadoTI,
  mapaNomes: Readonly<Record<string, string>> = {},
): ITRequest {
  const { requester, project, sprint, ...resto } = linha;
  const assignedTo = linha.assigned_to ?? [];

  return {
    ...resto,
    assigned_to: assignedTo,
    kanban_hidden: Boolean(linha.kanban_hidden),
    requester_name: requester?.name ?? resto.requester_name,
    requester_email: requester?.email ?? resto.requester_email,
    assignee_names: assignedTo.map((id) => mapaNomes[id]).filter(Boolean),
    project_name: project?.name ?? null,
    project_color: project?.color ?? null,
    sprint_name: sprint?.name ?? null,
  };
}

/** Atualiza `assignee_names` de uma lista de chamados a partir do mapa de nomes atual. */
export function aplicarNomesResponsaveis(
  chamados: readonly ITRequest[],
  mapaNomes: Readonly<Record<string, string>>,
): ITRequest[] {
  return chamados.map((c) => ({
    ...c,
    assignee_names: (c.assigned_to ?? []).map((id) => mapaNomes[id]).filter(Boolean),
  }));
}

/** Filtra a lista de chamados do solicitante / gestor por busca livre, status e tipo. */
export function filtrarChamadosLista(
  chamados: readonly ITRequest[],
  { busca, status, tipo }: FiltrosListaChamados,
): ITRequest[] {
  const q = busca.toLowerCase();
  return chamados.filter((r) => {
    const matchesSearch =
      !q ||
      r.codigo.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      (r.requester_name || '').toLowerCase().includes(q);
    const matchesStatus = status === 'all' || r.status === status;
    const matchesType = tipo === 'all' || r.request_type === tipo;
    return matchesSearch && matchesStatus && matchesType;
  });
}

/**
 * Normaliza (trim + lowercase) e adiciona uma tag sem duplicar.
 * Devolve `null` quando a entrada é vazia ou já existe na lista.
 */
export function adicionarTagChamado(
  tagsAtuais: readonly string[] | undefined,
  entrada: string,
): string[] | null {
  const tag = entrada.trim().toLowerCase();
  if (!tag) return null;
  const atuais = tagsAtuais ?? [];
  if (atuais.includes(tag)) return null;
  return [...atuais, tag];
}

/** Remove uma tag da lista de tags do chamado. */
export function removerTagChamado(
  tagsAtuais: readonly string[] | undefined,
  tagParaRemover: string,
): string[] {
  return (tagsAtuais ?? []).filter((t) => t !== tagParaRemover);
}
