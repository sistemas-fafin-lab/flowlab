// Tipos completos do módulo de TI (espelham `it_projects`, `it_sprints`, `it_project_visions`,
// `it_task_comments` e `it_task_attachments`).
// A EVA mantém seus próprios subconjuntos (`ProjetoTI` / `SprintTI`) para o Início.

import type { AnexoIT } from '../../utils/itAnexos';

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
