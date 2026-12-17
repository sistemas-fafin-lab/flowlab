// Leituras e gravações de chamados de TI (`it_requests`, bucket `it-attachments` e RPC `it_resolver_chamado`).

import { descartarAnexosIT, enviarAnexosIT } from '../../../lib/itStorage';
import { supabase } from '../../../lib/supabase';
import { BUCKET_ANEXOS_CHAMADOS_TI, nomeArquivoSeguro } from '../domain/anexos';
import { hidratarChamadoTI, type LinhaChamadoTI } from '../domain/chamados';
import { camposMovimentoKanban } from '../domain/kanban';
import type {
  AnexoAberturaChamado,
  ITRequest,
  ITRequestPriority,
  ITRequestStatus,
  ITRequestType,
  KanbanColumn,
} from '../types';

export interface DadosAbrirChamadoTI {
  userId: string;
  title: string;
  description: string | null;
  request_type: ITRequestType;
  priority: ITRequestPriority;
  arquivos?: File[];
}

export interface DadosCriarTarefaKanbanTI {
  userId: string;
  title: string;
  kanban_status: KanbanColumn;
  project_id?: string | null;
  sprint_id?: string | null;
}

export interface DadosMoverCardKanbanTI {
  id: string;
  kanban_status: KanbanColumn;
}

export type CamposAtualizaveisChamadoTI = Partial<
  Pick<
    ITRequest,
    | 'title'
    | 'description'
    | 'priority'
    | 'status'
    | 'kanban_status'
    | 'kanban_hidden'
    | 'project_id'
    | 'sprint_id'
    | 'assigned_to'
    | 'tags'
    | 'due_date'
    | 'estimated_hours'
    | 'function_quantity'
  >
>;

export interface DadosAtualizarChamadoTI {
  id: string;
  campos: CamposAtualizaveisChamadoTI;
}

export interface DadosAtribuirChamadoTI {
  id: string;
  assigned_to: string[];
  novoStatus?: ITRequestStatus;
}

export interface DadosResolverChamadoTI {
  chamadoId: string;
  userId: string;
  resolucao: string;
  arquivos?: File[];
  concluirCard?: boolean;
}

export interface ResultadoResolucaoChamadoTI {
  status: 'resolved';
  kanban_status: string;
  resolution: string;
  resolved_at: string | null;
  resolved_by: string | null;
  last_status_email_at?: string | null;
}

/**
 * Lê os cards visíveis no Kanban (`kanban_hidden = false`, `updated_at DESC`) com joins de
 * solicitante, projeto e sprint. Mantém o fallback para bancos sem a coluna `kanban_hidden` (42703).
 */
export async function listarChamadosKanbanTI(): Promise<ITRequest[]> {
  let { data, error } = await supabase
    .from('it_requests')
    .select(
      '*, requester:user_profiles!requested_by(name, email), project:it_projects!project_id(id,name,color), sprint:it_sprints!sprint_id(id,name,status)',
    )
    .eq('kanban_hidden', false)
    .order('updated_at', { ascending: false });

  if (error && (error as { code?: string }).code === '42703') {
    const fallback = await supabase
      .from('it_requests')
      .select('*, requester:user_profiles!requested_by(name, email)')
      .neq('status', 'cancelled')
      .order('updated_at', { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }

  if (error) throw error;
  return ((data ?? []) as unknown as LinhaChamadoTI[]).map((linha) => hidratarChamadoTI(linha));
}

/**
 * Lê os chamados externos (`is_internal = false`, `created_at DESC`) para a tela de solicitações.
 * `escopo` é `'todos'` para gestores de TI ou o `userId` do solicitante.
 */
export async function listarChamadosListaTI(escopo: string): Promise<ITRequest[]> {
  let query = supabase
    .from('it_requests')
    .select('*, requester:user_profiles!requested_by(name, email)')
    .eq('is_internal', false)
    .order('created_at', { ascending: false });

  if (escopo !== 'todos') {
    query = query.eq('requested_by', escopo);
  }

  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown as LinhaChamadoTI[]).map((linha) => hidratarChamadoTI(linha));
}

/** Sobe os anexos de abertura em `it-attachments` e cria o chamado (`kanban_hidden: true`). */
export async function abrirChamadoTI({
  userId,
  title,
  description,
  request_type,
  priority,
  arquivos = [],
}: DadosAbrirChamadoTI): Promise<void> {
  const uploadedAttachments: AnexoAberturaChamado[] = [];

  for (const file of arquivos) {
    const timestamp = Date.now();
    const safeName = nomeArquivoSeguro(file.name);
    const filePath = `${userId}/${timestamp}_${safeName}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET_ANEXOS_CHAMADOS_TI)
      .upload(filePath, file, { cacheControl: '3600', upsert: false });

    if (uploadError) throw uploadError;

    const { data: urlData } = supabase.storage
      .from(BUCKET_ANEXOS_CHAMADOS_TI)
      .getPublicUrl(filePath);

    uploadedAttachments.push({
      url: urlData.publicUrl,
      name: file.name,
      size: file.size,
    });
  }

  const { error } = await supabase.from('it_requests').insert({
    title,
    description,
    request_type,
    priority,
    requested_by: userId,
    attachments: uploadedAttachments,
    kanban_hidden: true,
  });

  if (error) throw error;
}

/** Cria uma tarefa interna inline diretamente em uma coluna do Kanban (`is_internal: true`). */
export async function criarTarefaKanbanTI({
  userId,
  title,
  kanban_status,
  project_id,
  sprint_id,
}: DadosCriarTarefaKanbanTI): Promise<void> {
  const contextoSprint =
    sprint_id !== undefined ? { sprint_id, project_id: project_id ?? null } : {};

  const { error } = await supabase.from('it_requests').insert({
    title: title.trim(),
    request_type: 'desenvolvimento',
    priority: 'medium',
    status: 'pending',
    kanban_status,
    requested_by: userId,
    is_internal: true,
    ...contextoSprint,
  });

  if (error) throw error;
}

/**
 * Grava `campos` no chamado e confere que a linha foi alterada: a RLS não devolve erro quando
 * recusa o UPDATE, apenas 0 linhas.
 */
async function gravarChamadoTI(
  id: string,
  campos: Record<string, unknown>,
  semPermissao: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('it_requests')
    .update(campos)
    .eq('id', id)
    .select('id');

  if (error) throw error;
  if (!data?.length) throw new Error(semPermissao);
}

/** Atualiza a coluna do card no Kanban (e marca `status: 'resolved'` ao levar para `done`). */
export async function moverCardKanbanTI({ id, kanban_status }: DadosMoverCardKanbanTI): Promise<void> {
  await gravarChamadoTI(id, camposMovimentoKanban(kanban_status), 'Sem permissão para mover este card.');
}

/** Oculta o card do Kanban (`kanban_hidden = true`). */
export async function ocultarCardKanbanTI(id: string): Promise<void> {
  await gravarChamadoTI(id, { kanban_hidden: true }, 'Sem permissão para remover este card do Kanban.');
}

/** Atualiza campos arbitrários de um chamado (Drawer, mudança de status e modal de promoção). */
export async function atualizarChamadoTI({ id, campos }: DadosAtualizarChamadoTI): Promise<void> {
  await gravarChamadoTI(id, campos, 'Sem permissão para alterar este chamado.');
}

/**
 * Atribui responsáveis ao chamado com conferência `.select('id')`:
 * a RLS não devolve erro quando recusa a gravação, apenas 0 linhas alteradas.
 */
export async function atribuirChamadoTI({
  id,
  assigned_to,
  novoStatus,
}: DadosAtribuirChamadoTI): Promise<void> {
  await gravarChamadoTI(
    id,
    { assigned_to, ...(novoStatus ? { status: novoStatus } : {}) },
    'Sem permissão para atribuir este chamado.',
  );
}

/**
 * Sobe os anexos de resolução (descartando-os em caso de erro) e executa `rpc('it_resolver_chamado')`.
 */
export async function resolverChamadoTI({
  chamadoId,
  userId,
  resolucao,
  arquivos = [],
  concluirCard = false,
}: DadosResolverChamadoTI): Promise<{ resultado: ResultadoResolucaoChamadoTI; qtdAnexos: number }> {
  let anexos: Awaited<ReturnType<typeof enviarAnexosIT>> = [];
  try {
    anexos = await enviarAnexosIT(arquivos, userId, chamadoId);
    const { data, error } = await supabase.rpc('it_resolver_chamado', {
      p_id: chamadoId,
      p_resolucao: resolucao,
      p_anexos: anexos,
      p_concluir_card: concluirCard,
    });
    if (error) throw new Error(error.message);

    const linha = (Array.isArray(data) ? data[0] : data) as Partial<ResultadoResolucaoChamadoTI> | null;
    return {
      qtdAnexos: anexos.length,
      resultado: {
        status: 'resolved',
        kanban_status: linha?.kanban_status ?? (concluirCard ? 'done' : ''),
        resolution: linha?.resolution ?? resolucao,
        resolved_at: linha?.resolved_at ?? new Date().toISOString(),
        resolved_by: linha?.resolved_by ?? userId,
      },
    };
  } catch (erro) {
    await descartarAnexosIT(anexos);
    throw erro;
  }
}

/** Registra o carimbo do último e-mail de status enviado (para o cooldown de 5 minutos). */
export async function registrarEmailStatusChamadoTI(id: string): Promise<string> {
  const agora = new Date().toISOString();
  await gravarChamadoTI(
    id,
    { last_status_email_at: agora },
    'Sem permissão para registrar o e-mail de status deste chamado.',
  );
  return agora;
}
