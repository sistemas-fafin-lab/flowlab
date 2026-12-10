// API Route: GET /api/faturamento/guias-importar-cron
// Vercel Cron da Situação de Guias (vercel.json, 09:00 UTC = 06h de Brasília): lê o banco do
// sistema de Admissão. Segurança: Authorization: Bearer <CRON_SECRET>.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../errors.js';
import { cronAutorizado } from '../faturamento/autorizacao.js';
import { sincronizarAdmissao } from '../guias/sincronizar.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (!cronAutorizado(req)) {
    res.status(401).json({ success: false, error: 'Não autorizado.' });
    return;
  }
  try {
    const admissao = await sincronizarAdmissao({ disparo: 'rotina' });
    const falhou = admissao.status === 'erro';
    if (falhou) console.error('[faturamento/guias-importar-cron]', admissao.erro ?? '');
    res.status(falhou ? 502 : 200).json({ success: !falhou, admissao });
  } catch (e) {
    console.error('[faturamento/guias-importar-cron]', describeError(e));
    res.status(500).json({ success: false, error: 'Erro interno' });
  }
}
