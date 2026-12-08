import { buscarEventos } from '../hooks/useGuias';
import type { Guia } from '../types';
import {
  baixarCsv,
  baixarPdf,
  baixarXlsx,
  colunasDaVisao,
  nomeArquivo,
  tabelaGuias,
  tabelaHistorico,
  type Visao,
} from '../utils/exportacao';
import type { FormatoExportacao } from './compartilhados';

/** Exporta exatamente as guias filtradas da tela, com as colunas da tela. */
export async function exportarGuias(formato: FormatoExportacao, visao: Visao, guias: Guia[], descricaoFiltros: string): Promise<void> {
  const tabela = tabelaGuias(guias, colunasDaVisao(visao));
  if (formato === 'csv') {
    baixarCsv(tabela, nomeArquivo(visao, 'csv'));
    return;
  }
  if (formato === 'pdf') {
    const titulo = visao === 'recebimento' ? 'Recebimento de guias' : 'Situação das guias';
    await baixarPdf(tabela, titulo, descricaoFiltros, nomeArquivo(visao, 'pdf'));
    return;
  }
  const eventos = await buscarEventos(guias.map((g) => g.id));
  const codPorGuia = new Map(guias.map((g) => [g.id, g.cod_requisicao]));
  await baixarXlsx(tabela, tabelaHistorico(eventos, codPorGuia), nomeArquivo(visao, 'xlsx'));
}
