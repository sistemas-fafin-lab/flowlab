// Exportação das guias filtradas (spec situacao-guias-exportacao): as mesmas linhas e colunas
// da tela. Excel com a planilha "Guias" e a "Histórico"; CSV em UTF-8 com BOM e ";" (abre certo
// no Excel em português); PDF em paisagem com os filtros no cabeçalho. Tudo no navegador.

import type { EventoGuia, Guia } from '../types';
import { formatarDataHora } from './datas';
import { ROTULO_ORIGEM, ROTULO_SETOR, ROTULO_STATUS, ROTULO_TAREFA, type StatusGuia } from './dominio';
import { chaveSetor, enviadoPor, nomeClinica, nomeConvenio } from './filtros';

export type Visao = 'recebimento' | 'consulta';

export interface Coluna {
  titulo: string;
  valor(g: Guia): string;
}

const envio = (g: Guia) => `${formatarDataHora(g.data_referencia)} por ${enviadoPor(g)}`;
const conferencia = (g: Guia) => [formatarDataHora(g.conferida_em), g.conferida_por_nome ?? ''].filter(Boolean).join(' · ');

/** As colunas visíveis de cada tela, na mesma ordem. */
export function colunasDaVisao(visao: Visao): Coluna[] {
  const base: Coluna[] = [
    { titulo: 'Requisição', valor: (g) => g.cod_requisicao },
    { titulo: 'Paciente', valor: (g) => g.paciente_nome ?? '' },
  ];
  const dataEnvio: Coluna = { titulo: 'Data de envio', valor: envio };
  const convenio: Coluna[] = [
    { titulo: 'Convênio', valor: (g) => nomeConvenio(g) },
    { titulo: 'Clínica', valor: (g) => nomeClinica(g) },
    { titulo: 'Setor', valor: (g) => ROTULO_SETOR[chaveSetor(g)] },
  ];
  const resto: Coluna[] = [
    { titulo: visao === 'recebimento' ? 'Status' : 'Status no Faturamento', valor: (g) => ROTULO_STATUS[g.status] },
    { titulo: 'Conferência', valor: conferencia },
    { titulo: 'Observação', valor: (g) => g.motivo ?? '' },
    { titulo: 'Tarefa no apLIS', valor: (g) => [ROTULO_TAREFA[g.tarefa_situacao], g.tarefa_cod_aplis ?? ''].filter(Boolean).join(' ') },
    { titulo: 'Origem', valor: (g) => ROTULO_ORIGEM[g.origem] },
  ];
  return visao === 'recebimento' ? [...base, dataEnvio, ...convenio, ...resto] : [...base, ...convenio, dataEnvio, ...resto];
}

export function tabelaGuias(guias: Guia[], colunas: Coluna[]): string[][] {
  return [colunas.map((c) => c.titulo), ...guias.map((g) => colunas.map((c) => c.valor(g)))];
}

const ROTULO_EVENTO: Record<string, string> = {
  entrada: 'Entrou na fila',
  envio: 'Enviada pelo Atendimento',
  reenvio: 'Reenviada pelo Atendimento',
  readmissao: 'Readmissão',
  complemento: 'Dados da admissão completados',
  status: 'Mudança de status',
  tarefa_criada: 'Tarefa criada no apLIS',
  tarefa_falhou: 'Tarefa não criada',
  tarefa_incerta: 'Tarefa incerta',
  tarefa_concluida: 'Tarefa concluída no apLIS',
  tarefa_conclusao_falhou: 'Conclusão da tarefa falhou',
};

const rotuloStatus = (s: StatusGuia | null) => (s ? ROTULO_STATUS[s] : '');

export function tabelaHistorico(eventos: EventoGuia[], codPorGuia: Map<string, string>): string[][] {
  const linhas = [...eventos]
    .sort((a, b) => (codPorGuia.get(a.guia_id) ?? '').localeCompare(codPorGuia.get(b.guia_id) ?? '') || a.criado_em.localeCompare(b.criado_em))
    .map((e) => {
      const cod = (e.dados?.cod_tarefa as string | undefined) ?? '';
      const acao = e.tipo.startsWith('tarefa_') ? `${ROTULO_EVENTO[e.tipo] ?? e.tipo}${cod ? ` ${cod}` : ''}` : '';
      return [
        codPorGuia.get(e.guia_id) ?? '',
        formatarDataHora(e.criado_em),
        e.usuario_nome ?? '',
        ROTULO_EVENTO[e.tipo] ?? e.tipo,
        rotuloStatus(e.status_anterior),
        rotuloStatus(e.status_novo),
        e.motivo ?? '',
        acao,
      ];
    });
  return [['Requisição', 'Data/hora', 'Usuário', 'Evento', 'Status anterior', 'Status novo', 'Motivo', 'Ação de tarefa'], ...linhas];
}

/** CSV para o Excel em português: BOM, ";" e aspas quando preciso. */
export function gerarCsv(tabela: string[][]): string {
  const celula = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return '﻿' + tabela.map((l) => l.map(celula).join(';')).join('\r\n');
}

export function nomeArquivo(visao: Visao, extensao: string, agora: Date = new Date()): string {
  const d = formatarDataHora(agora).slice(0, 10).split('/').reverse().join('-');
  return `${visao === 'recebimento' ? 'recebimento-guias' : 'situacao-guias'}-${d}.${extensao}`;
}

function baixar(conteudo: Blob, nome: string) {
  const url = URL.createObjectURL(conteudo);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function baixarCsv(tabela: string[][], nome: string) {
  baixar(new Blob([gerarCsv(tabela)], { type: 'text/csv;charset=utf-8' }), nome);
}

export async function baixarXlsx(guias: string[][], historico: string[][], nome: string) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guias), 'Guias');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(historico), 'Histórico');
  XLSX.writeFile(wb, nome);
}

export async function baixarPdf(tabela: string[][], titulo: string, filtros: string, nome: string) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.text(titulo, 14, 14);
  doc.setFontSize(9);
  doc.text(filtros, 14, 20);
  autoTable(doc, {
    startY: 25,
    head: [tabela[0]],
    body: tabela.slice(1),
    styles: { fontSize: 7, cellPadding: 1.5 },
    headStyles: { fillColor: [37, 99, 235] },
  });
  doc.save(nome);
}
