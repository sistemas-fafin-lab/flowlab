// api/_lib/handlers/qualidade-buscar-pii-cortesias.ts
// Ação `buscar-pii-cortesias` — nome do paciente por `codRequisicao`, em
// lote, para a listagem de Cortesias (src/modules/qualidade/cortesias.ts,
// `buscarNomesPacientes`). PII sob demanda (P10): nunca persistida em
// `qa_cortesias`, só devolvida nesta resposta. `periodo`/`recorte` do corpo
// não estreitam a consulta ao LIS (o filtro real já é `codigosRequisicao`,
// vindo da listagem já lida de `qa_cortesias`) — aceitos só para manter o
// mesmo contrato de `chamarQualidadeApi`. Só os códigos que existem em
// `qa_cortesias` vão ao LIS (S-15, auditoria de segurança de 02/12/2026).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../errors.js';
import { autorizarQualidade, tokenDoHeader } from '../qualidade/autorizacao.js';
import { buscarNomesPacientesPorRequisicoesLis, ehErroConsulta } from '../qualidade/bdLabQualidade.js';
import { codigosNaTabela, ERRO_LEITURA_ESCOPO } from '../qualidade/escopoCodigos.js';

const MAX_CODIGOS = 500;

interface CorpoBuscarPii {
  codigosRequisicao?: unknown;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, error: 'Método não permitido.' });
    return;
  }

  const token = tokenDoHeader(req.headers.authorization);
  const erroAuth = await autorizarQualidade(token, 'canViewQualidade');
  if (erroAuth) {
    res.status(erroAuth.status).json(erroAuth.payload);
    return;
  }

  const corpo = req.body as CorpoBuscarPii;
  const codigos = Array.isArray(corpo?.codigosRequisicao) ? corpo.codigosRequisicao.filter((c): c is string => typeof c === 'string') : [];
  if (codigos.length === 0) {
    res.status(200).json({ success: true, data: {} });
    return;
  }
  const codigosUnicos = [...new Set(codigos)];
  if (codigosUnicos.length > MAX_CODIGOS) {
    res.status(400).json({ success: false, error: `No máximo ${MAX_CODIGOS} códigos por chamada.` });
    return;
  }

  try {
    // Só os códigos que a tela mostra (qa_cortesias), não qualquer requisição do LIS (S-15).
    const codigosDaTela = await codigosNaTabela(token as string, 'qa_cortesias', codigosUnicos);
    if (codigosDaTela === null) {
      res.status(502).json({ success: false, error: ERRO_LEITURA_ESCOPO });
      return;
    }
    if (codigosDaTela.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ success: true, data: {} });
      return;
    }

    const resultado = await buscarNomesPacientesPorRequisicoesLis(codigosDaTela);
    if (ehErroConsulta(resultado)) {
      res.status(resultado.erro.status).json({ success: false, error: resultado.erro.mensagem });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: resultado.nomes });
  } catch (err) {
    console.error('[qualidade/buscar-pii-cortesias] erro:', describeError(err));
    res.status(500).json({ success: false, error: 'Erro interno ao buscar nomes de pacientes.' });
  }
}
