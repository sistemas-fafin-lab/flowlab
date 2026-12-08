// Texto da tarefa aberta no apLIS para uma guia devolvida ou não recebida (spec
// situacao-guias-tarefas-aplis). O mesmo texto vai no "Copiar texto" da tela, para abrir a
// tarefa à mão quando o apLIS não responde. Sem dependências do navegador: a API usa também.

import { formatarDataHora } from './datas.js';

export interface DadosMensagemTarefa {
  status: 'devolvido' | 'nao_recebido';
  codRequisicao: string;
  paciente: string | null;
  convenio: string | null;
  motivo: string;
  admitidaPor: string | null;
  admitidaEm: string | null;
  conferidaPor: string | null;
  conferidaEm: string | null;
}

const TITULO: Record<DadosMensagemTarefa['status'], string> = {
  devolvido: 'Guia devolvida',
  nao_recebido: 'Guia não recebida pelo Faturamento',
};

const ou = (texto: string | null | undefined, padrao: string) => (texto ?? '').trim() || padrao;

export function montarMensagemTarefa(d: DadosMensagemTarefa): string {
  const admissao = d.admitidaPor || d.admitidaEm
    ? `Admitida por ${ou(d.admitidaPor, 'não informado')}${d.admitidaEm ? ` em ${formatarDataHora(d.admitidaEm)}` : ''}`
    : 'Admissão: não informada';
  return [
    TITULO[d.status],
    `Req. ${d.codRequisicao} · ${ou(d.paciente, 'paciente não informado')} · ${ou(d.convenio, 'convênio não informado')}`,
    `Motivo: ${d.motivo.trim()}`,
    admissao,
    `Conferida por ${ou(d.conferidaPor, 'não informado')}${d.conferidaEm ? ` em ${formatarDataHora(d.conferidaEm)}` : ''}`,
  ].join('\n');
}

/** Observação de conclusão da tarefa quando a guia chega ao Faturamento. */
export function montarObsConclusao(recebidaEm: string | Date, recebidaPor: string | null): string {
  return `Guia recebida no Faturamento em ${formatarDataHora(recebidaEm)} por ${ou(recebidaPor, 'não informado')}`;
}
