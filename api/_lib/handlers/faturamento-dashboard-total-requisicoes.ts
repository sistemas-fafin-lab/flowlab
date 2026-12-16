/**
 * API Route: GET /api/faturamento/dashboard-total-requisicoes
 *
 * Dashboard do Contas a Receber, card "Total das requisições": o valor de todas as
 * requisições solicitadas no período, com ou sem lote e com ou sem NF, pela soma de
 * `ValorLiquido` dos procedimentos no apLIS (ver `totalRequisicoesDoPeriodo`). É a base
 * de valor do sistema do financeiro, para comparar com o "Valor faturado" (títulos).
 *
 * Obedece ao período e à operadora do Dashboard; ignora os filtros de lote e de nota.
 * Sem operadora = todas as fontes pagadoras do apLIS (não só as da meta).
 *
 * Autorização: header `Authorization: Bearer <access_token>` (canViewBilling ou a chave da
 * tela Contas a Receber). Operadoras lidas com o cliente do usuário (RLS).
 *
 * Query params:
 *   desde, ate   YYYY-MM-DD — obrigatórios (data de solicitação da requisição)
 *   operadoraId  repetível (`operadoras.id_operadora`); ausente = todas
 *
 * Falha do Supabase → 502; falha do banco do laboratório → status e mensagem dele.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../errors.js';
import { autorizarFaturamento, tokenDoHeader } from '../faturamento/autorizacao.js';
import { totalRequisicoesDoPeriodo } from '../faturamento/bdLab/recebidos.js';
import { getSupabaseUserClient } from '../supabase.js';

const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function lista(valor: string | string[] | undefined): string[] {
  const itens = Array.isArray(valor) ? valor : valor === undefined ? [] : [valor];
  return itens.map((v) => v.trim()).filter((v) => v !== '');
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ success: false, error: 'Método não permitido' });
    return;
  }

  try {
    const token = tokenDoHeader(req.headers.authorization);
    const erroAuth = await autorizarFaturamento(token, ['contasReceber']);
    if (erroAuth) {
      res.status(erroAuth.status).json(erroAuth.payload);
      return;
    }

    const q = req.query as Record<string, string | string[] | undefined>;
    const desde = lista(q.desde)[0] ?? '';
    const ate = lista(q.ate)[0] ?? '';
    if (!DATA_ISO_RE.test(desde) || !DATA_ISO_RE.test(ate) || desde > ate) {
      res.status(400).json({ success: false, error: 'Informe desde e ate no formato YYYY-MM-DD, com desde ≤ ate.' });
      return;
    }
    const operadoraIds = lista(q.operadoraId);

    // Operadora do FlowLab → fonte pagadora do apLIS (`aplis_id`). Sem filtro, todas.
    let fontes: number[] | null = null;
    if (operadoraIds.length > 0) {
      const { data, error } = await getSupabaseUserClient(token as string)
        .from('operadoras')
        .select('aplis_id')
        .in('id_operadora', operadoraIds);
      if (error) {
        console.error('[faturamento/dashboard-total-requisicoes] Supabase:', error.message);
        res.status(502).json({ success: false, error: 'Não foi possível ler as operadoras agora — tente novamente.' });
        return;
      }
      fontes = [
        ...new Set(
          ((data ?? []) as { aplis_id: string | number | null }[])
            .map((o) => Number(o.aplis_id ?? NaN))
            .filter((id) => Number.isInteger(id) && id > 0),
        ),
      ];
    }

    const resultado = await totalRequisicoesDoPeriodo({ desde, ate, fontes });
    if ('erro' in resultado) {
      res.status(resultado.erro.status).json({ success: false, error: resultado.erro.mensagem });
      return;
    }

    // Dado financeiro: não deixa ficar em cache de navegador nem de proxy.
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, desde, ate, total: resultado });
  } catch (err) {
    console.error('[faturamento/dashboard-total-requisicoes] erro:', describeError(err));
    res.status(500).json({ success: false, error: 'Erro interno' });
  }
}
