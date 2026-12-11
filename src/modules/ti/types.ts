// Tipos completos do módulo de TI (espelham `it_projects`, `it_sprints`, `it_project_visions`,
// `it_requests`, `it_task_comments`, `it_task_attachments` e `it_modelos_resposta`).
// A EVA mantém seus próprios subconjuntos (`ProjetoTI` / `SprintTI`) para o Início.

import type { AnexoIT } from '../../utils/itAnexos';
import type { TipoChamado } from '../../utils/itModelosResposta';

export type ITRequestType = 'suporte' | 'desenvolvimento' | 'consultoria' | 'novo_colaborador';
export type ITRequestPriority = 'low' | 'medium' | 'high' | 'critical';
export type ITRequestStatus = 'pending' | 'in_progress' | 'resolved' | 'cancelled';
export type KanbanColumn = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';

export interface AnexoAberturaChamado {
  url: string;
  name: string;
  size: number;
}

export interface ITRequest {
  id: string;
  codigo: string;
  title: string;
  description: string | null;
  request_type: ITRequestType;
  priority: ITRequestPriority;
  status: ITRequestStatus;
  kanban_status: KanbanColumn;
  kanban_hidden?: boolean;
  requested_by: string;
  assigned_to: string[];
  created_at: string;
  updated_at: string;
  last_status_email_at?: string | null;
  // Resolução obrigatória dos chamados (20261023120000_it_chamados_resolucao_anexos)
  resolution?: string | null;
  resolved_at?: string | null;
  // ITSM upgrade fields
  is_internal?: boolean;
  /** null = aberto pela tela; 'lab-brain' = aberto pela integração do LAB-BRAIN. */
  origem?: string | null;
  estimated_hours?: number | null;
  function_quantity?: number | null;
  due_date?: string | null;
  tags?: string[];
  attachments?: AnexoAberturaChamado[];
  // Project / Sprint
  project_id?: string | null;
  sprint_id?: string | null;
  // Joined
  requester_name?: string;
  requester_email?: string;
  assignee_names?: string[];
  project_name?: string | null;
  project_color?: string | null;
  sprint_name?: string | null;
}

export interface UsuarioPerfilTI {
  id: string;
  name: string;
  department?: string | null;
  disabled_at?: string | null;
  deleted_at?: string | null;
}

export interface ContatoSolicitanteTI {
  email: string | null;
  name: string | null;
}

export interface ModeloParaSalvar {
  /** sem id = modelo novo */
  id?: string;
  nome: string;
  texto: string;
  tipo_chamado: TipoChamado | null;
}

export interface ITProject {
  id: string;
  name: string;
  description: string | null;
  color: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type ITSprintStatus = 'planned' | 'active' | 'completed';

export interface ITSprint {
  id: string;
  project_id: string;
  name: string;
  goal: string | null;
  start_date: string | null;
  end_date: string | null;
  status: ITSprintStatus;
  created_at: string;
  updated_at: string;
}

export interface ITProjectVision {
  id: string;
  project_id: string;
  mission: string;
  vision: string;
  in_scope: string[];
  out_of_scope: string[];
  infra_details: Record<string, unknown>;
  team_details: Record<string, unknown>;
  nodes: unknown;
  edges: unknown;
}

export interface ITTaskComment {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  /** 'resolution' = texto gravado ao resolver o chamado */
  kind: 'comment' | 'resolution';
  attachments: AnexoIT[];
  author_name?: string;
}

export interface ITTaskAttachment {
  id: string;
  task_id: string;
  user_id: string;
  file_url: string;
  file_name: string;
  file_size: number | null;
  created_at: string;
}
