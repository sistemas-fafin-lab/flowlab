/**
 * API Route: /api/faturamento/[action]
 *
 * Dispatcher (dynamic route) — colapsa as rotas de faturamento numa única Serverless
 * Function, para caber no limite do plano Vercel (12 functions no Hobby). O segmento
 * `[action]` do path vira `req.query.action` e seleciona o handler, então as URLs
 * públicas ficam idênticas (ex.: /api/faturamento/lotes) e novas actions não custam
 * function nova.
 *
 * Cada handler vive em api/_lib/handlers/ — o prefixo `_` faz o Vercel NÃO contá-los
 * como functions. Autorização, parsing e validação seguem dentro de cada handler.
 *
 * Espelha api/analises-clinicas/[action].ts.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import faturamentoLotes from '../_lib/handlers/faturamento-lotes.js';
import faturamentoEnviosPorConvenio from '../_lib/handlers/faturamento-envios-por-convenio.js';
import faturamentoLoteDetalhe from '../_lib/handlers/faturamento-lote-detalhe.js';
import faturamentoPendencias from '../_lib/handlers/faturamento-pendencias.js';
import faturamentoPendenciaDetalhe from '../_lib/handlers/faturamento-pendencia-detalhe.js';
import faturamentoPendenciasParticulares from '../_lib/handlers/faturamento-pendencias-particulares.js';
import faturamentoPendenciasSemLote from '../_lib/handlers/faturamento-pendencias-sem-lote.js';
import faturamentoTarefasRequisicao from '../_lib/handlers/faturamento-tarefas-requisicao.js';
import faturamentoLocaisOrigem from '../_lib/handlers/faturamento-locais-origem.js';
import faturamentoTituloCriar from '../_lib/handlers/faturamento-titulo-criar.js';
import faturamentoTituloLotesEnvio from '../_lib/handlers/faturamento-titulo-lotes-envio.js';
import faturamentoTituloAtualizarNumeroNota from '../_lib/handlers/faturamento-titulo-atualizar-numero-nota.js';
import faturamentoTituloDesvincularLote from '../_lib/handlers/faturamento-titulo-desvincular-lote.js';
import faturamentoTitulosAplisPrevia from '../_lib/handlers/faturamento-titulos-aplis-previa.js';
import faturamentoSaldoOperadorasAplis from '../_lib/handlers/faturamento-saldo-operadoras-aplis.js';
import faturamentoTitulosConferenciaAplis from '../_lib/handlers/faturamento-titulos-conferencia-aplis.js';
import faturamentoTitulosBaixasAplisPrevia from '../_lib/handlers/faturamento-titulos-baixas-aplis-previa.js';
import faturamentoTitulosGlosasAplis from '../_lib/handlers/faturamento-titulos-glosas-aplis.js';
import faturamentoTituloGlosasAplis from '../_lib/handlers/faturamento-titulo-glosas-aplis.js';
import faturamentoOperadorasSync from '../_lib/handlers/faturamento-operadoras-sync.js';
import faturamentoGlosasLegado from '../_lib/handlers/faturamento-glosas-legado.js';
import faturamentoRecursosLegado from '../_lib/handlers/faturamento-recursos-legado.js';
import faturamentoImagensLegado from '../_lib/handlers/faturamento-imagens-legado.js';
import faturamentoImagemLegadoArquivo from '../_lib/handlers/faturamento-imagem-legado-arquivo.js';
import faturamentoStatusFaturamento from '../_lib/handlers/faturamento-status-faturamento.js';
import faturamentoRecebidosMes from '../_lib/handlers/faturamento-recebidos-mes.js';
import faturamentoAplisCobrancasTestes from '../_lib/handlers/faturamento-aplis-cobrancas-testes.js';
import faturamentoGlosasRecursosSincronizar from '../_lib/handlers/faturamento-glosas-recursos-sincronizar.js';
import faturamentoTitulosSincronizarAplis from '../_lib/handlers/faturamento-titulos-sincronizar-aplis.js';
import faturamentoGlosasRecursosLotes from '../_lib/handlers/faturamento-glosas-recursos-lotes.js';
import faturamentoGlosasRecursosResumo from '../_lib/handlers/faturamento-glosas-recursos-resumo.js';
import faturamentoGlosasRecursosDetalhe from '../_lib/handlers/faturamento-glosas-recursos-detalhe.js';
import faturamentoGlosasRecursosEditar from '../_lib/handlers/faturamento-glosas-recursos-editar.js';
import faturamentoGlosasRecursosCron from '../_lib/handlers/faturamento-glosas-recursos-cron.js';
import faturamentoGlosasRecursosForaDeLote from '../_lib/handlers/faturamento-glosas-recursos-fora-de-lote.js';
import faturamentoGlosasRecursosRecentes from '../_lib/handlers/faturamento-glosas-recursos-recentes.js';
import faturamentoGlosasRecursosDashboard from '../_lib/handlers/faturamento-glosas-recursos-dashboard.js';
import faturamentoGlosasRecursosCalendario from '../_lib/handlers/faturamento-glosas-recursos-calendario.js';
import faturamentoGlosasRecursosPendencias from '../_lib/handlers/faturamento-glosas-recursos-pendencias.js';
import faturamentoGlosasRecursosAging from '../_lib/handlers/faturamento-glosas-recursos-aging.js';
import faturamentoIndicadores from '../_lib/handlers/faturamento-indicadores.js';
import faturamentoDashboardGlosaSaldo from '../_lib/handlers/faturamento-dashboard-glosa-saldo.js';
import faturamentoDashboardTotalRequisicoes from '../_lib/handlers/faturamento-dashboard-total-requisicoes.js';
import faturamentoComparativosFunilGlosa from '../_lib/handlers/faturamento-comparativos-funil-glosa.js';
import faturamentoComparativosVolumeEnvio from '../_lib/handlers/faturamento-comparativos-volume-envio.js';
import faturamentoComparativosGlosaPorMes from '../_lib/handlers/faturamento-comparativos-glosa-por-mes.js';
import faturamentoComparativosRankingGlosa from '../_lib/handlers/faturamento-comparativos-ranking-glosa.js';
import faturamentoComparativosSla from '../_lib/handlers/faturamento-comparativos-sla.js';
import faturamentoComparativosConversao from '../_lib/handlers/faturamento-comparativos-conversao.js';
import faturamentoMetaSugerida from '../_lib/handlers/faturamento-meta-sugerida.js';
import faturamentoPontuacao from '../_lib/handlers/faturamento-pontuacao.js';
import faturamentoCalendarioEnvios from '../_lib/handlers/faturamento-calendario-envios.js';
import faturamentoRecebidosAplisSiteCapturar from '../_lib/handlers/faturamento-recebidos-aplis-site-capturar.js';
import faturamentoRecebidosAplisSiteCron from '../_lib/handlers/faturamento-recebidos-aplis-site-cron.js';
import faturamentoGuiasSincronizar from '../_lib/handlers/faturamento-guias-sincronizar.js';
import faturamentoGuiasImportar from '../_lib/handlers/faturamento-guias-importar.js';
import faturamentoGuiasImportarCron from '../_lib/handlers/faturamento-guias-importar-cron.js';
import faturamentoGuiasMarcar from '../_lib/handlers/faturamento-guias-marcar.js';
import faturamentoGuiasMarcarRecebidas from '../_lib/handlers/faturamento-guias-marcar-recebidas.js';
import faturamentoGuiasBipar from '../_lib/handlers/faturamento-guias-bipar.js';
import faturamentoGuiasTarefaRetentar from '../_lib/handlers/faturamento-guias-tarefa-retentar.js';
import faturamentoGuiasUsuariosAplis from '../_lib/handlers/faturamento-guias-usuarios-aplis.js';
import faturamentoGuiasEnvioPrevia from '../_lib/handlers/faturamento-guias-envio-previa.js';
import faturamentoGuiasEnviar from '../_lib/handlers/faturamento-guias-enviar.js';
import faturamentoGuiasSetoresUsuarios from '../_lib/handlers/faturamento-guias-setores-usuarios.js';

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;

// Chave = segmento do path.
const ROTAS: Record<string, Handler> = {
  lotes: faturamentoLotes,
  'envios-por-convenio': faturamentoEnviosPorConvenio,
  'dashboard-glosa-saldo': faturamentoDashboardGlosaSaldo,
  'dashboard-total-requisicoes': faturamentoDashboardTotalRequisicoes,
  'comparativos-funil-glosa': faturamentoComparativosFunilGlosa,
  'comparativos-volume-envio': faturamentoComparativosVolumeEnvio,
  'comparativos-glosa-por-mes': faturamentoComparativosGlosaPorMes,
  'comparativos-ranking-glosa': faturamentoComparativosRankingGlosa,
  'comparativos-sla': faturamentoComparativosSla,
  'comparativos-conversao': faturamentoComparativosConversao,
  'lote-detalhe': faturamentoLoteDetalhe,
  'pendencias-nao-faturadas': faturamentoPendencias,
  'pendencia-lote-detalhe': faturamentoPendenciaDetalhe,
  'pendencias-particulares': faturamentoPendenciasParticulares,
  'pendencias-sem-lote': faturamentoPendenciasSemLote,
  'tarefas-requisicao': faturamentoTarefasRequisicao,
  'locais-origem': faturamentoLocaisOrigem,
  'titulo-criar': faturamentoTituloCriar,
  'titulo-lotes-envio': faturamentoTituloLotesEnvio,
  'titulo-atualizar-numero-nota': faturamentoTituloAtualizarNumeroNota,
  'titulo-desvincular-lote': faturamentoTituloDesvincularLote,
  'titulos-aplis-previa': faturamentoTitulosAplisPrevia,
  'saldo-operadoras-aplis': faturamentoSaldoOperadorasAplis,
  'titulos-conferencia-aplis': faturamentoTitulosConferenciaAplis,
  'titulos-baixas-aplis-previa': faturamentoTitulosBaixasAplisPrevia,
  'titulos-glosas-aplis': faturamentoTitulosGlosasAplis,
  'titulos-sincronizar-aplis': faturamentoTitulosSincronizarAplis,
  'titulo-glosas-aplis': faturamentoTituloGlosasAplis,
  'operadoras-sync': faturamentoOperadorasSync,
  'glosas-legado': faturamentoGlosasLegado,
  'recursos-legado': faturamentoRecursosLegado,
  'imagens-legado': faturamentoImagensLegado,
  'imagem-legado-arquivo': faturamentoImagemLegadoArquivo,
  'status-faturamento': faturamentoStatusFaturamento,
  'recebidos-mes': faturamentoRecebidosMes,
  'aplis-cobrancas-testes': faturamentoAplisCobrancasTestes,
  'glosas-recursos-sincronizar': faturamentoGlosasRecursosSincronizar,
  'glosas-recursos-lotes': faturamentoGlosasRecursosLotes,
  'glosas-recursos-resumo': faturamentoGlosasRecursosResumo,
  'glosas-recursos-detalhe': faturamentoGlosasRecursosDetalhe,
  'glosas-recursos-editar': faturamentoGlosasRecursosEditar,
  'glosas-recursos-cron': faturamentoGlosasRecursosCron,
  'glosas-recursos-fora-de-lote': faturamentoGlosasRecursosForaDeLote,
  'glosas-recursos-recentes': faturamentoGlosasRecursosRecentes,
  'glosas-recursos-dashboard': faturamentoGlosasRecursosDashboard,
  'glosas-recursos-calendario': faturamentoGlosasRecursosCalendario,
  'glosas-recursos-pendencias': faturamentoGlosasRecursosPendencias,
  'glosas-recursos-aging': faturamentoGlosasRecursosAging,
  indicadores: faturamentoIndicadores,
  'meta-sugerida': faturamentoMetaSugerida,
  pontuacao: faturamentoPontuacao,
  'calendario-envios': faturamentoCalendarioEnvios,
  'recebidos-aplis-site-capturar': faturamentoRecebidosAplisSiteCapturar,
  'recebidos-aplis-site-cron': faturamentoRecebidosAplisSiteCron,
  // Situação de Guias (openspec/changes/situacao-de-guias)
  'guias-sincronizar': faturamentoGuiasSincronizar,
  'guias-importar': faturamentoGuiasImportar,
  'guias-importar-cron': faturamentoGuiasImportarCron,
  'guias-marcar': faturamentoGuiasMarcar,
  'guias-marcar-recebidas': faturamentoGuiasMarcarRecebidas,
  'guias-bipar': faturamentoGuiasBipar,
  'guias-tarefa-retentar': faturamentoGuiasTarefaRetentar,
  'guias-usuarios-aplis': faturamentoGuiasUsuariosAplis,
  'guias-envio-previa': faturamentoGuiasEnvioPrevia,
  'guias-enviar': faturamentoGuiasEnviar,
  'guias-setores-usuarios': faturamentoGuiasSetoresUsuarios,
};

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const raw = req.query.action;
  const action = Array.isArray(raw) ? raw[0] : raw;
  const rota = action ? ROTAS[action] : undefined;

  if (!rota) {
    res.status(404).json({ success: false, error: 'Rota não encontrada.' });
    return;
  }

  await rota(req, res);
}
