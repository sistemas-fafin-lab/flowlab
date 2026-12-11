// api/_lib/faturamento/bdLab/sql.ts
// Pedaços de SQL e constantes que mais de um assunto das consultas ao MySQL usa:
// a busca com LIKE, o corte dos eventos não cobráveis, a guia sem lote, a
// requisição glosada, os tipos de tarefa do recebimento, o setor de glosa, o
// tamanho da página, os rótulos de status do lote e o filtro e o resumo do
// Status Faturamento por lote. Ficam aqui para os módulos de cada assunto não
// importarem uns dos outros.

import {
  EVENTOS_NAO_COBRAVEIS,
  ID_FONTE_PAGADORA_CORTESIA,
  ID_FONTE_PAGADORA_PARTICULAR,
} from '../../../../src/modules/faturamento/utils/regrasCobranca.js';
import { STATUS_FOTO } from '../recursoGlosa.js';

/** Teto do termo de busca: ele vira 7 predicados LIKE, não faz sentido aceitar texto longo. */
export const MAX_BUSCA = 100;

// O termo de busca é sempre bind (`?`), então não há injeção — mas `%` e `_` digitados
// pelo operador continuariam valendo como curinga do LIKE: buscar "%" traria todos os
// lotes e "_" casaria qualquer caractere. O escape usa `!` em vez de `\` para não
// depender do sql_mode do servidor (com NO_BACKSLASH_ESCAPES ligado, `\` é literal).
const ESCAPE_BUSCA = '!';

export function escaparLike(termo: string): string {
  return termo.replace(/[!%_]/g, (c) => `${ESCAPE_BUSCA}${c}`);
}

/** Predicado LIKE de busca sobre `expressao`, ignorando acento e caixa. Consome um `?`. */
export function like(expressao: string): string {
  return `${expressao} COLLATE utf8mb4_unicode_ci LIKE CONCAT('%', ?, '%') ESCAPE '${ESCAPE_BUSCA}'`;
}


// `requisicao.CodEvento` que não pode ser faturado — a requisição não gera NF,
// então sai das três listas de Pendências (lotes, Particulares e Sem lote: lista
// e total) e vai para o resumo `naoFaturaveis`. Códigos conferidos em `evento` no
// banco real (19/10/2026):
//   8    Exame Cancelado
//   58   Aguarda resolução de não conformidade
//   64   Amostra DEVOLVIDA
//   1015 Amostra Aguardando Retirada pelo Paciente
//   1020 Aguardando DEVOLUÇÃO / RETIRADA
//   1023 Material Encaminhado p/ Descarte Definitivo
//   1037 Amostra Encaminhada p/ Descarte/Sem Contato com Paciente
//   1040 Requisição para pagamento no particular ("Requsição", com o erro de
//        digitação, no `evento`) — guia aberta num convênio mas que o paciente
//        paga no particular: não vai para lote do convênio (03/11/2026, 307 de
//        310 sem lote no banco).
// 1015 e 1020 entraram a pedido do financeiro (29/10/2026): mesmo sendo estados de
// espera, a amostra devolvida/retirada não é cobrada. 58 e 1040 entraram também a
// pedido do financeiro (03/11/2026); o 58 é espera, então a requisição volta para
// as Pendências sozinha quando a não conformidade é resolvida e o evento muda. 1034 (Aguardando descarte)
// continua fora. Comparado só com `CodEvento` (não `StatusExame`, que é uma faixa
// larga e também cobre eventos faturáveis como "Exame adicional"/"FAT. EXTERNO").
// "DEVOLVIDO" do Status Faturamento (`eventofatur` 26) NÃO entra: é guia devolvida
// pelo convênio, que ainda pode ser corrigida e reenviada.
// A lista fica em regrasCobranca.ts, compartilhada com a conversão da aba Comparativos.

export function sqlEventoCobravel(alias: string, eventos: number[] = EVENTOS_NAO_COBRAVEIS): string {
  return `(${alias}.CodEvento IS NULL OR ${alias}.CodEvento NOT IN (${eventos.join(', ')}))`;
}

export const SQL_EVENTO_COBRAVEL = sqlEventoCobravel('r');

// Tipos de tarefa (`tarefatipo`) que registram a chegada da guia ao setor:
// 37 "Recebido no Faturamento" e 44 "Recebido no Faturamento sem protocolo",
// conferidos no banco em 30/10/2026. A tarefa é criada no ato do recebimento
// (`DtaInclusao`); a conclusão vem depois e não marca a chegada. Algumas
// requisições têm mais de uma — vale a primeira.
export const TIPOS_TAREFA_RECEBIDO_FATURAMENTO = [37, 44];

/** "Enviados" — status default da aba Envios (issue 01) e dos lotes enviados
 *  no mês do Calendário de envios: Conciliação + Faturado.
 *  Espelhado em src/modules/faturamento/types/index.ts, mesmo motivo de STLOT_LABELS
 *  (SPA e functions não compartilham pacote de tipos). */
export const STATUS_ENVIADOS_PADRAO = [2, 3];

/** STLOT 5 — Cancelado. */
export const STATUS_LOTE_CANCELADO = 5;

// `NOT EXISTS` de RPS/NFe individual: mesmo cuidado de
// SQL_PARTICULARES_BASE_WHERE (Pendências → Particulares) — uma requisição sem lote pode já ter
// sido cobrada fora do fluxo de lote (RPS/NFe lançado direto na requisição).
// `rps.DataCancelamento IS NULL` porque um RPS cancelado não é "já cobrado".
// `SQL_EVENTO_COBRAVEL` (issue 26, ampliado depois): requisição em estado final
// não cobrável nunca vai gerar lote — sem esse corte a lista mistura pendência
// real com requisição que nunca vai sair do estado "sem lote".
//
// Dividida em duas partes para a Pontuação do setor (guias sem lote) contar por
// convênio com a mesma regra: `SQL_CONVENIO_COBRAVEL` é o universo (requisição de
// convênio que deveria ir para um lote) e `SQL_SEM_LOTE_WHERE`, a pendência.
export const SQL_CONVENIO_COBRAVEL = `
  r.IdFontePagadora NOT IN (${ID_FONTE_PAGADORA_PARTICULAR}, ${ID_FONTE_PAGADORA_CORTESIA})
  AND ${SQL_EVENTO_COBRAVEL}
  AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)`;

export const SQL_SEM_LOTE_WHERE = `
  r.Lote IS NULL
  AND ${SQL_CONVENIO_COBRAVEL}
  AND NOT EXISTS (
    SELECT 1 FROM fatrpsrequisicao frr JOIN fatrps rps ON rps.IdRPS = frr.IdRps
    WHERE frr.IdRequisicao = r.IdRequisicao AND rps.DataCancelamento IS NULL
  )`;

// Último lote de recurso da requisição, em `lr`; pede `r` e o lote de faturamento
// `l` no FROM. `fatloterecursoprocedimento` não tem índice em IdRequisicao (~4 mil
// linhas): entra por tabela derivada agrupada, não por EXISTS correlacionado.
// Lote de recurso criado antes do lote de faturamento atual é de um faturamento
// anterior da requisição (refaturada, por exemplo, para outro convênio) e não conta.
export const SQL_JOIN_LOTE_RECURSO = `
    LEFT JOIN (SELECT lrp.IdRequisicao, MAX(lrc.DtaCriacao) AS UltimoRecurso
                 FROM fatloterecursoprocedimento lrp
                 JOIN fatloterecurso lrc ON lrc.IdLoteRecurso = lrp.IdLoteRecurso
                GROUP BY lrp.IdRequisicao) lr
           ON lr.IdRequisicao = r.IdRequisicao
          AND lr.UltimoRecurso >= DATE(l.DtaCriacao)`;

// Requisição glosada para o módulo Glosas e Recursos: num status de glosa/recurso
// ou num lote de recurso do faturamento atual. Única definição; a Pontuação do
// setor (zero glosa) usa a mesma. Pede `SQL_JOIN_LOTE_RECURSO`.
export const SQL_REQUISICAO_GLOSADA = `(r.CodEventoFatur IN (${STATUS_FOTO.join(', ')}) OR lr.IdRequisicao IS NOT NULL)`;

/** Setor "GLOSA - FATURAMENTO" (`setor.CodSetor`): as tarefas dele são as observações do card. */
export const SETOR_GLOSA_FATURAMENTO = 22;

export const TAMANHO_PADRAO = 50;

/** Ids por `IN (...)`: ~1.700 lotes com título hoje → 2 consultas (medido 14/10). */
export const BLOCO_RECEBIDOS = 1000;

// Tabela de código STLOT ("Status de Lote") do apLIS, lida de tabelacodigoitem.
// `fatlote.Status` guarda só o número. Os códigos 9 a 14 foram criados no apLIS
// em outubro de 2026 (conferido em 30/10/2026); a lista precisa acompanhar a tabela.
export const STLOT_LABELS: Record<number, string> = {
  1: 'Em Processamento',
  2: 'Conciliação',
  3: 'Faturado',
  4: 'Recebido',
  5: 'Cancelado',
  6: 'Exportado TOTVS',
  7: 'Recebido - parcial',
  8: 'Prejuízo',
  9: 'Glosado',
  10: 'Devolvido',
  11: 'Cobrado',
  12: 'NFe Emitida',
  13: 'Aguardando Laudo',
  14: 'Aguardando Data para Envio',
};

/** Predicado "o lote `l` tem ao menos uma requisição neste Status Faturamento"
 *  (`requisicao.CodEventoFatur`). Consome um `?`. Entra pelo índice de
 *  requisicao.Lote, como os EXISTS da busca textual. Compartilhado pela aba
 *  Faturas (`filtroLotes`, bdLab.ts) e pela de Pendências (`listarLotesPendentes`,
 *  bdLab/pendencias.ts). */
export function filtroEventoFatur(): string {
  return 'EXISTS (SELECT 1 FROM requisicao rf WHERE rf.Lote = l.IdLote AND rf.CodEventoFatur = ?)';
}

// Resumo do "Status Faturamento" do lote `l`: 'codigo:qtd' por status, separados
// por vírgula, mais frequente primeiro — decodificado por `statusFaturamentoResumo`
// (bdLab/statusFaturamento.ts).
// Conta só requisição com procedimento cobrado, como QtdRequisicoes, então as
// quantidades somam o mesmo número da coluna Requisições. Compartilhado pela aba
// Faturas (SQL_LISTA, bdLab.ts) e pela de Pendências (listarLotesPendentes,
// bdLab/pendencias.ts).
//
// COALESCE(...,0): requisicao.CodEventoFatur é nulável; sem isto o GROUP_CONCAT
// descarta silenciosamente o grupo NULL (comportamento padrão do MySQL) e a soma
// das quantidades divergiria de QtdRequisicoes. 0 nunca é um CodEvento real (a
// tabela começa em 1). ~33 status × 'cc:nnnn,' cabem folgados no
// group_concat_max_len padrão (1024).
export const SQL_RESUMO_EVENTO_FATUR = `(SELECT GROUP_CONCAT(CONCAT(t.CodEventoFatur, ':', t.Qtd) ORDER BY t.Qtd DESC SEPARATOR ',')
     FROM (
       SELECT COALESCE(r.CodEventoFatur, 0) AS CodEventoFatur, COUNT(*) AS Qtd
         FROM requisicao r
        WHERE r.Lote = l.IdLote
          AND EXISTS (SELECT 1 FROM fatrequisicaoprocedimento f WHERE f.IdRequisicao = r.IdRequisicao)
        GROUP BY COALESCE(r.CodEventoFatur, 0)
     ) t)`;
