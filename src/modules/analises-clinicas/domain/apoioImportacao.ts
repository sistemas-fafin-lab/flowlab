// Regras puras da importação de documentos do agendamento e varredura de
// pendentes do Envio ao Apoio.

import { isImagem, type AcAgendamentoStatus, type DocumentoCheckin } from '../types';
import { normalizarBusca } from './exames';

export interface AgendamentoLabhubResumo {
  id: string;
  paciente_nome: string;
  data_hora: string;
  status: AcAgendamentoStatus;
  local_posto: string;
}

export interface AgendamentoApoioResumo {
  id: string;
  apoio_status: string | null;
  status: AcAgendamentoStatus;
  labhub_id: string | null;
}

export const importavel = (doc: Pick<DocumentoCheckin, 'mimeType'>): boolean =>
  isImagem(doc.mimeType) || doc.mimeType === 'application/pdf';

export const preSelecionarPedidosMedicos = (
  documentos: readonly DocumentoCheckin[],
  vagas: number,
): string[] =>
  documentos
    .filter((d) => importavel(d) && d.tipo === 'pedido_medico')
    .slice(0, Math.max(0, vagas))
    .map((d) => d.id);

export const filtrarAgendamentosPorNome = <T extends { paciente_nome: string }>(
  agendamentos: readonly T[],
  busca: string,
): T[] => {
  const q = normalizarBusca(busca);
  if (!q) return [...agendamentos];
  return agendamentos.filter((a) => normalizarBusca(a.paciente_nome).includes(q));
};

const STATUS_APOIO_REPROCESSAVEIS = new Set(['pendente', 'sem_documento', 'erro']);

export const agendamentosApoioPendentes = <T extends { apoio_status: string | null }>(
  agendamentos: readonly T[],
): T[] =>
  agendamentos.filter((a) => a.apoio_status == null || STATUS_APOIO_REPROCESSAVEIS.has(a.apoio_status));
