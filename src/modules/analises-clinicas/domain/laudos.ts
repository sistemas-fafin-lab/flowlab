// Regras puras da tela de Laudos: cruzamento de agendamentos elegíveis para novo
// laudo, progresso percentual, filtro/ordenação pt-BR e validação de contagens.

import type { AcAgendamento, AcAgendamentoStatus, AcLaudo } from '../types';

export interface ExameDoAgendamento {
  id: string;
  exame_nome: string;
  is_cultura: boolean;
  concluido: boolean;
}

export interface AgendamentoBaseParaLaudo {
  id: string;
  paciente_nome: string;
  local_posto: string;
  data_hora: string;
  status: AcAgendamentoStatus;
}

export interface AgendamentoParaLaudo extends AgendamentoBaseParaLaudo {
  exames_count: number;
}

export const cruzamentoAgendamentosParaLaudo = (
  agendamentos: readonly AgendamentoBaseParaLaudo[],
  laudosExistentes: readonly { agendamento_id: string }[],
  examesRows: readonly { agendamento_id: string }[],
): AgendamentoParaLaudo[] => {
  const comLaudo = new Set(laudosExistentes.map((l) => l.agendamento_id));
  const examesCountMap = new Map<string, number>();
  for (const row of examesRows) {
    examesCountMap.set(row.agendamento_id, (examesCountMap.get(row.agendamento_id) ?? 0) + 1);
  }
  return agendamentos
    .filter((a) => !comLaudo.has(a.id))
    .map((a) => ({ ...a, exames_count: examesCountMap.get(a.id) ?? 0 }));
};

export const filtrarAgendamentosParaLaudo = (
  agendamentos: readonly AgendamentoParaLaudo[],
  busca: string,
  limite = 20,
): AgendamentoParaLaudo[] => {
  const q = busca.trim().toLowerCase();
  if (!q) return agendamentos.slice(0, limite);
  return agendamentos
    .filter(
      (a) =>
        a.paciente_nome.toLowerCase().includes(q) ||
        a.local_posto.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q),
    )
    .slice(0, limite);
};

export const progressoExames = (concluidos: number, total: number): number =>
  total > 0 ? Math.round((concluidos / total) * 100) : 0;

export const postosDosLaudos = (
  laudos: readonly AcLaudo[],
  agendamentos: readonly AcAgendamento[],
): { id: string; nome: string }[] => {
  const agPorId = new Map(agendamentos.map((a) => [a.id, a]));
  const postos = new Map<string, string>();
  for (const l of laudos) {
    const ag = agPorId.get(l.agendamento_id);
    const key = ag?.posto_id ?? ag?.local_posto ?? '';
    if (key && !postos.has(key)) postos.set(key, ag?.local_posto ?? '—');
  }
  return [...postos.entries()].map(([id, nome]) => ({ id, nome }));
};

export const filtrarEOrdenarLaudos = (
  laudos: readonly AcLaudo[],
  agendamentos: readonly AcAgendamento[],
  filtros: { postoSel: string; busca: string },
): AcLaudo[] => {
  const agPorId = new Map(agendamentos.map((a) => [a.id, a]));
  let resultado: AcLaudo[] = [...laudos];

  if (filtros.postoSel) {
    resultado = resultado.filter((l) => {
      const ag = agPorId.get(l.agendamento_id);
      return (ag?.posto_id ?? ag?.local_posto ?? '') === filtros.postoSel;
    });
  }

  const q = filtros.busca.trim().toLowerCase();
  if (q) {
    resultado = resultado.filter((l) => {
      const ag = agPorId.get(l.agendamento_id);
      const nome = ag?.paciente_nome?.toLowerCase() ?? '';
      const posto = ag?.local_posto?.toLowerCase() ?? '';
      const idAg = l.agendamento_id.toLowerCase();
      const nota = l.nota?.toLowerCase() ?? '';
      return nome.includes(q) || posto.includes(q) || idAg.includes(q) || nota.includes(q);
    });
  }

  return resultado.sort((a, b) => {
    const nomeA = agPorId.get(a.agendamento_id)?.paciente_nome ?? '';
    const nomeB = agPorId.get(b.agendamento_id)?.paciente_nome ?? '';
    return nomeA.localeCompare(nomeB, 'pt-BR', { sensitivity: 'base' });
  });
};

export const validarContagemManualLaudo = (
  examesConcluidos: string,
  examesTotal: string,
): { ok: true; concluidos: number; total: number } | { ok: false; erro: string } => {
  const concl = Number(examesConcluidos);
  const total = Number(examesTotal);
  if (Number.isNaN(concl) || concl < 0) {
    return { ok: false, erro: 'Informe um número válido de exames concluídos.' };
  }
  if (Number.isNaN(total) || total < 0) {
    return { ok: false, erro: 'Informe um número válido de exames total.' };
  }
  if (concl > total) {
    return { ok: false, erro: 'Exames concluídos não pode ser maior que o total.' };
  }
  return { ok: true, concluidos: concl, total };
};

export const validarExamesTotalOpcional = (
  examesTotalManual: string,
): { ok: true; total: number | undefined } | { ok: false; erro: string } => {
  if (!examesTotalManual.trim()) return { ok: true, total: undefined };
  const total = Number(examesTotalManual);
  if (Number.isNaN(total) || total < 0) {
    return { ok: false, erro: 'Informe um número válido para exames total.' };
  }
  return { ok: true, total };
};
