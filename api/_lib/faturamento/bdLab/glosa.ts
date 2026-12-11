// api/_lib/faturamento/bdLab/glosa.ts
// Código da glosa de cada procedimento (demonstrativo → catálogo → texto livre),
// a pendência do procedimento e os códigos de glosa das requisições (ranking da
// aba Comparativos).

import mysql from 'mysql2/promise';
import type { ProcedimentoGlosado } from '../../../../src/modules/faturamento/utils/rankingCodigosGlosa.js';
import { comConexao, dataIso, inteiroOuNulo, numero, texto } from './conexao.js';

// O apLIS guarda a glosa em dois lugares (achado de 24/09, lote 6485 da CASSI):
//   1. na requisição — fatrequisicaoprocedimento.IdMotivoGlosa (catálogo
//      `fatmotivoglosa`, com Codigo/Descricao) e DesMotivoGlosa (texto livre);
//   2. no demonstrativo de pagamento importado do convênio —
//      fatdemonstrativoguiaprocedimento.CodGlosa/DesGlosa/VlrGlosa.
// Na prática o (1) vem incompleto: no 6485 as 3 glosas têm IdMotivoGlosa NULL e
// só "3292" digitado no texto, código que nem existe no catálogo; o 3292 certo
// está no demonstrativo. Por isso o código é resolvido nesta ordem.

export interface GlosaResolvida {
  /** Código da glosa (ex.: "3292"), ou null quando nenhuma fonte tem. */
  codigo: string | null;
  descricao: string | null;
  /** Valor glosado: `VlrGlosa` do demonstrativo; sem demonstrativo, o que ficou
   *  sem receber depois do retorno da operadora (cobrado − recebido). null quando
   *  a operadora ainda não retornou — aí não dá para separar glosa de atraso. */
  valor: number | null;
}

/** Glosa do demonstrativo de um procedimento: códigos distintos, a descrição e o
 *  valor glosado (do demonstrativo mais recente — ver `glosasDoDemonstrativo`). */
export interface GlosaDemonstrativo {
  codigos: string;
  descricao: string | null;
  valor: number;
}

const SO_DIGITOS = /^\d+$/;

/** Resolve código e descrição da glosa: código do demonstrativo → código do
 *  catálogo → texto livre quando ele é só um número. A descrição prefere o
 *  catálogo, depois o texto livre (se não for só o código), depois o demonstrativo.
 *  Pura, exportada para teste. */
export function resolverCodigoGlosa(fontes: {
  demonstrativo: GlosaDemonstrativo | null;
  motivoCodigo: number | null;
  motivoDescricao: string | null;
  desMotivoGlosa: string | null;
  /** `valor − valorRecebido` quando a operadora já retornou; senão null. */
  valorNaoRecebido?: number | null;
}): GlosaResolvida {
  const des = fontes.desMotivoGlosa;
  const desEhCodigo = des !== null && SO_DIGITOS.test(des);
  const desDemonstrativo = fontes.demonstrativo?.descricao ?? null;
  return {
    codigo:
      fontes.demonstrativo?.codigos
      ?? (fontes.motivoCodigo !== null ? String(fontes.motivoCodigo) : null)
      ?? (desEhCodigo ? des : null),
    descricao:
      fontes.motivoDescricao
      ?? (des !== null && !desEhCodigo ? des : null)
      ?? (desDemonstrativo !== null && !SO_DIGITOS.test(desDemonstrativo) ? desDemonstrativo : null),
    valor: fontes.demonstrativo?.valor ?? fontes.valorNaoRecebido ?? null,
  };
}

/** Houve glosa de fato no procedimento? Demonstrativo com valor glosado sempre
 *  conta. Motivo/texto na requisição só conta se o procedimento NÃO foi recebido
 *  integralmente — o apLIS deixa texto de glosa em procedimento pago por inteiro
 *  (no 6485, "QUANTIDADE SOLICITADA… ACIMA DA AUTORIZADA" com 100% recebido), e
 *  mostrar isso como glosa é alarme falso. Pura, exportada para teste. */
export function procedimentoTemGlosa(p: {
  temDemonstrativo: boolean;
  idMotivoGlosa: number | null;
  desMotivoGlosa: string | null;
  valor: number;
  valorRecebido: number;
  dtaRecebido: string | null;
}): boolean {
  if (p.temDemonstrativo) return true;
  if (p.idMotivoGlosa === null && p.desMotivoGlosa === null) return false;
  const recebidoIntegral = p.dtaRecebido !== null && p.valorRecebido >= p.valor;
  return !recebidoIntegral;
}

export function chaveGlosaDemonstrativo(idRequisicao: number, codigoProcedimento: string | null): string {
  return `${idRequisicao}|${codigoProcedimento ?? ''}`;
}

/**
 * Glosas do demonstrativo de pagamento das requisições informadas, por
 * requisição + código do procedimento (o demonstrativo não guarda o
 * IdRequisicaoProcedimento; o par casa 1:1 nos casos conferidos).
 *
 * Uma consulta só para a lista inteira, nunca subconsulta por linha:
 * fatdemonstrativoguia.IdRequisicao não tem índice (~240 mil guias), então cada
 * consulta é uma varredura da tabela — ~0,8 s medido, aceitável uma vez por
 * lote/página (e cacheado junto), inviável por procedimento.
 *
 * Só guia com glosa de valor (`VlrGlosa > 0`) de demonstrativo ativo. O mesmo
 * demonstrativo costuma ser reimportado (10 mil pares repetidos), quase sempre
 * com o mesmo código; os ~340 que divergem saem com os códigos juntos.
 */
export async function glosasDoDemonstrativo(
  conn: mysql.Connection,
  idsRequisicao: number[],
): Promise<Map<string, GlosaDemonstrativo>> {
  const mapa = new Map<string, GlosaDemonstrativo>();
  const ids = [...new Set(idsRequisicao.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return mapa;
  // Linhas cruas, mais recente primeiro: o valor soma só as linhas do
  // demonstrativo mais recente de cada procedimento — somar as reimportações
  // contaria a mesma glosa duas vezes. Os códigos juntam todos os demonstrativos.
  const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
    `SELECT g.IdRequisicao, p.Codigo, p.CodGlosa, NULLIF(TRIM(p.DesGlosa), '') AS DesGlosa,
            p.VlrGlosa, g.IdDemonstrativo
       FROM fatdemonstrativoguia g
       JOIN fatdemonstrativo d ON d.IdDemonstrativo = g.IdDemonstrativo
       JOIN fatdemonstrativoguiaprocedimento p ON p.IdGuia = g.IdGuia
      WHERE g.IdRequisicao IN (${ids.map(() => '?').join(', ')})
        AND p.CodGlosa IS NOT NULL
        AND p.VlrGlosa > 0
        AND COALESCE(d.Inativo, 0) = 0
      ORDER BY d.DtaImportacao DESC, g.IdDemonstrativo DESC`,
    ids,
  );
  const acumulado = new Map<string, { codigos: Set<string>; descricao: string | null; valor: number; demonstrativo: number }>();
  for (const linha of linhas) {
    const chave = chaveGlosaDemonstrativo(numero(linha.IdRequisicao), texto(linha.Codigo));
    const idDemonstrativo = numero(linha.IdDemonstrativo);
    let item = acumulado.get(chave);
    if (!item) {
      item = { codigos: new Set(), descricao: null, valor: 0, demonstrativo: idDemonstrativo };
      acumulado.set(chave, item);
    }
    item.codigos.add(String(numero(linha.CodGlosa)));
    item.descricao ??= texto(linha.DesGlosa);
    if (idDemonstrativo === item.demonstrativo) {
      item.valor = Math.round((item.valor + numero(linha.VlrGlosa)) * 100) / 100;
    }
  }
  for (const [chave, item] of acumulado) {
    mapa.set(chave, {
      codigos: [...item.codigos].sort((a, b) => Number(a) - Number(b)).join(', '),
      descricao: item.descricao,
      valor: item.valor,
    });
  }
  return mapa;
}

/** Pendente = ValorRecebido < ValorLiquido (issue 09: inclui glosa integral, VR = 0).
 *  `valorPendente` é `valorLiquido - valorRecebido`, nunca negativo. Exportada pura
 *  para teste direto, sem precisar de uma linha de mysql2 ou conexão de banco. */
export function calcularPendenciaProcedimento(
  valorLiquido: number,
  valorRecebido: number,
): { pendente: boolean; valorPendente: number } {
  const pendente = valorRecebido < valorLiquido;
  const valorPendente = pendente ? Math.round((valorLiquido - valorRecebido) * 100) / 100 : 0;
  return { pendente, valorPendente };
}

// --- Códigos de glosa das requisições (aba Comparativos → ranking de códigos, issue 05) ---
// Os mesmos procedimentos e a mesma resolução de código da tela do lote
// (`resolverCodigoGlosa`), por requisição e sem o paciente.

export type GlosasDasRequisicoesResultado =
  | { porRequisicao: Map<number, ProcedimentoGlosado[]> }
  | { erro: { status: number; mensagem: string } };

/** Requisições por consulta: a lista vai em `IN (...)`, e o demonstrativo varre a tabela uma vez por bloco. */
const REQUISICOES_POR_CONSULTA = 2000;

const SQL_GLOSAS_DAS_REQUISICOES = `
  SELECT frp.IdRequisicao, tp.Codigo, tp.Descricao,
         frp.ValorLiquido, frp.ValorRecebido,
         DATE_FORMAT(frp.DtaRecebido, '%Y-%m-%d') AS DtaRecebido,
         frp.DesMotivoGlosa, frp.IdMotivoGlosa,
         fmg.Codigo AS MotivoGlosaCodigo, fmg.Descricao AS MotivoGlosaDescricao
    FROM fatrequisicaoprocedimento frp
    LEFT JOIN fatconvenioprocedimento cp ON cp.IdConvenioProcedimento = frp.IdConvenioProcedimento
    LEFT JOIN fattabelaprocedimento tp ON tp.IdTabelaProcedimento = cp.IdTabelaProcedimento
    LEFT JOIN fatmotivoglosa fmg ON fmg.IdMotivoGlosa = frp.IdMotivoGlosa
   WHERE frp.IdRequisicao IN (__IDS__)
   ORDER BY frp.IdRequisicao, tp.Codigo`;

/** Procedimentos com sinal de glosa de cada requisição, com o código resolvido. Requisição sem nenhum fica de fora. */
export async function glosasDasRequisicoes(idsRequisicao: number[]): Promise<GlosasDasRequisicoesResultado> {
  const ids = [...new Set(idsRequisicao.map((n) => Math.trunc(n)))];
  if (ids.length === 0) return { porRequisicao: new Map() };

  return comConexao('glosasDasRequisicoes', async (conn) => {
    const porRequisicao = new Map<number, ProcedimentoGlosado[]>();
    for (let i = 0; i < ids.length; i += REQUISICOES_POR_CONSULTA) {
      const bloco = ids.slice(i, i + REQUISICOES_POR_CONSULTA);
      const [linhas] = await conn.execute<mysql.RowDataPacket[]>(
        SQL_GLOSAS_DAS_REQUISICOES.replace('__IDS__', bloco.map(() => '?').join(', ')),
        bloco,
      );
      const demonstrativo = await glosasDoDemonstrativo(conn, bloco);
      for (const linha of linhas) {
        const idRequisicao = numero(linha.IdRequisicao);
        const codigo = texto(linha.Codigo);
        const valor = numero(linha.ValorLiquido);
        const valorRecebido = numero(linha.ValorRecebido);
        const dtaRecebido = dataIso(linha.DtaRecebido);
        const desMotivoGlosa = texto(linha.DesMotivoGlosa);
        const idMotivoGlosa = inteiroOuNulo(linha.IdMotivoGlosa);
        const glosaDemonstrativo = demonstrativo.get(chaveGlosaDemonstrativo(idRequisicao, codigo)) ?? null;
        // A requisição já é glosada (está no funil). Aqui não vale `procedimentoTemGlosa`: no recurso
        // pago o apLIS sobrescreve o recebido, e o procedimento "recebido por inteiro" sumiria. Conta
        // qualquer sinal de glosa, como em SQL_PROCEDIMENTOS_GLOSADOS.
        const temSinal = glosaDemonstrativo !== null || idMotivoGlosa !== null || desMotivoGlosa !== null
          || valorRecebido < valor;
        if (!temSinal) continue;
        const glosa = resolverCodigoGlosa({
          demonstrativo: glosaDemonstrativo,
          motivoCodigo: inteiroOuNulo(linha.MotivoGlosaCodigo),
          motivoDescricao: texto(linha.MotivoGlosaDescricao),
          desMotivoGlosa,
          valorNaoRecebido: dtaRecebido !== null ? calcularPendenciaProcedimento(valor, valorRecebido).valorPendente : null,
        });
        const lista = porRequisicao.get(idRequisicao) ?? [];
        lista.push({
          procedimento: codigo,
          procedimentoDescricao: texto(linha.Descricao),
          codigo: glosa.codigo,
          descricao: glosa.descricao,
          valor: glosa.valor,
          data: dtaRecebido,
        });
        porRequisicao.set(idRequisicao, lista);
      }
    }
    return { porRequisicao };
  });
}
