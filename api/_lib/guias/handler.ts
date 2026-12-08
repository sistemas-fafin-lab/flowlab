// api/_lib/guias/handler.ts
// Esqueleto comum das ações /api/faturamento/guias-*: método, sessão + permissão, corpo JSON e
// tradução de ErroConferencia para HTTP. Cada handler só escreve o que é dele.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../errors.js';
import { tokenDoHeader } from '../faturamento/autorizacao.js';
import { autorizarGuias, type ChaveGuias, type OperadorGuias } from './autorizacao.js';
import { ErroConferencia } from './conferencia.js';

export interface OpcoesAcao {
  metodo: 'GET' | 'POST';
  chaves: ChaveGuias[];
  rotulo: string;
}

export function criarAcaoGuias(
  opcoes: OpcoesAcao,
  executar: (ctx: { operador: OperadorGuias; corpo: Record<string, unknown>; req: VercelRequest }) => Promise<Record<string, unknown>>,
  autorizar: typeof autorizarGuias = autorizarGuias,
) {
  return async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== opcoes.metodo) {
      res.setHeader('Allow', opcoes.metodo);
      res.status(405).json({ success: false, error: 'Método não permitido' });
      return;
    }
    try {
      const auth = await autorizar(tokenDoHeader(req.headers.authorization), opcoes.chaves);
      // `in` e não `!auth.ok`: com `strict: false` (api/tsconfig.json) o TS não estreita a união.
      if ('payload' in auth) {
        res.status(auth.status).json(auth.payload);
        return;
      }
      const corpo = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const resultado = await executar({ operador: auth.operador, corpo, req });
      res.status(200).json({ success: true, ...resultado });
    } catch (e) {
      if (e instanceof ErroConferencia) {
        res.status(e.status).json({ success: false, error: e.message });
        return;
      }
      console.error(`[faturamento/${opcoes.rotulo}]`, describeError(e));
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuidDoCorpo(valor: unknown, campo: string): string {
  if (typeof valor !== 'string' || !UUID.test(valor)) throw new ErroConferencia(400, `Informe ${campo}.`);
  return valor;
}
