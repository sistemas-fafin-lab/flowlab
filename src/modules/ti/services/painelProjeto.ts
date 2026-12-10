// Métricas do painel de projetos de TI (RPC `get_it_project_dashboard_metrics`).

import { supabase } from '../../../lib/supabase';
import type { ITSprintStatus } from '../types';

// Espelham exatamente o payload JSON da RPC get_it_project_dashboard_metrics
export interface DashboardProject {
  id: string;
  name: string;
  description: string | null;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface DashboardMetrics {
  total_tasks: number;
  completed_tasks: number;
  total_sprints: number;
  completed_sprints: number;
  active_sprints: number;
  planned_sprints: number;
}

export interface StatusDistributionItem {
  kanban_status: string;
  count: number;
}

export interface SprintTimelineItem {
  id: string;
  name: string;
  goal: string | null;
  start_date: string | null;
  end_date: string | null;
  status: ITSprintStatus;
  total_tasks: number;
  completed_tasks: number;
  progress_pct: number;
}

export interface PriorityDistributionItem {
  priority: string;
  count: number;
}

export interface TypeDistributionItem {
  request_type: string;
  count: number;
}

export interface ITProjectDashboardData {
  project: DashboardProject;
  metrics: DashboardMetrics;
  status_distribution: StatusDistributionItem[];
  sprints_timeline: SprintTimelineItem[];
  priority_distribution: PriorityDistributionItem[];
  type_distribution: TypeDistributionItem[];
}

export interface DashboardRPCError {
  error: string;
}

export async function lerPainelProjetoTI(projectId: string): Promise<ITProjectDashboardData> {
  const { data: rpcResult, error: rpcError } = await supabase.rpc(
    'get_it_project_dashboard_metrics',
    { p_project_id: projectId },
  );

  if (rpcError) {
    console.error('[lerPainelProjetoTI] RPC error:', rpcError);
    throw new Error(rpcError.message);
  }

  if (!rpcResult) {
    throw new Error('Nenhum dado retornado pela função.');
  }

  const result = rpcResult as ITProjectDashboardData | DashboardRPCError;

  if ('error' in result) {
    throw new Error(result.error);
  }

  return result;
}
