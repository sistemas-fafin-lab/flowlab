// api/_lib/handlers/qualidade-ocorrencia.ts
// Ações do registro de ocorrência que falam com o Autentique (o token é
// segredo do servidor). Quem pode o quê é decidido pelas funções qa_oc_*, que
// rodam com o JWT da sessão; aqui só se exige uma sessão válida.
//   POST ocorrencia-gerar-termo            { registroId }               colaborador envolvido
//   POST ocorrencia-gerar-registro-final   { registroId, diretoriaId }  Qualidade
//   POST ocorrencia-devolver-supervisor    { registroId, motivo }       Qualidade
//   POST ocorrencia-cancelar               { registroId, motivo }       Qualidade
//   POST ocorrencia-atualizar-documentos   { registroId }               qualquer sessão
// A reconciliação aceita qualquer sessão: só relê o Autentique, a fonte da
// verdade, e aplica o que já aconteceu lá (idempotente).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describeError } from '../errors.js';
import { tokenDoHeader } from '../qualidade/autorizacao.js';
import { ErroAutentique } from '../qualidade/autentique.js';
import { atualizarDocumentos, cancelarNoAutentique, erroDoBanco, ErroFluxo, gerarDocumento } from '../qualidade/ocorrenciaDocumentos.js';
import { getSupabaseAdminClient, getSupabaseUserClient } from '../supabase.js';
import type { SupabaseClient } from '@supabase/supabase-js';

interface Contexto {
  admin: SupabaseClient;
  usuario: SupabaseClient;
  userId: string;
  registroId: string;
  corpo: Record<string, unknown>;
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function acao(executar: (c: Contexto) => Promise<Record<string, unknown>>) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ success: false, error: 'Método não permitido.' });
      return;
    }
    const token = tokenDoHeader(req.headers.authorization);
    if (!token) {
      res.status(401).json({ success: false, error: 'Token de autenticação ausente.' });
      return;
    }
    const admin = getSupabaseAdminClient();
    const { data: sessao, error: erroSessao } = await admin.auth.getUser(token);
    if (erroSessao || !sessao?.user) {
      res.status(401).json({ success: false, error: 'Sessão inválida ou expirada.' });
      return;
    }
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const registroId = texto(corpo.registroId);
    if (!registroId) {
      res.status(400).json({ success: false, error: 'Informe "registroId".' });
      return;
    }
    try {
      const resultado = await executar({ admin, usuario: getSupabaseUserClient(token), userId: sessao.user.id, registroId, corpo });
      res.status(200).json({ success: true, data: resultado });
    } catch (e) {
      if (e instanceof ErroFluxo) {
        res.status(e.status).json({ success: false, error: e.message });
      } else if (e instanceof ErroAutentique) {
        console.error('[qualidade/ocorrencia]', e.message);
        res.status(502).json({
          success: false,
          error: e.paraUsuario ?? 'O Autentique não respondeu como esperado. Tente de novo em instantes.',
        });
      } else {
        console.error('[qualidade/ocorrencia] erro inesperado:', describeError(e));
        res.status(500).json({ success: false, error: 'Falha inesperada.' });
      }
    }
  };
}

export const gerarTermo = acao(async (c) => gerarDocumento(c.usuario, c.admin, c.userId, 'termo_ciencia', c.registroId, null));

export const gerarRegistroFinal = acao(async (c) =>
  gerarDocumento(c.usuario, c.admin, c.userId, 'registro_final', c.registroId, texto(c.corpo.diretoriaId)),
);

/** Transição como o usuário e, depois, apagar no Autentique o que ela cancelou. */
const transicaoQueCancela = (funcao: 'qa_oc_devolver_supervisor' | 'qa_oc_cancelar') =>
  acao(async (c) => {
    const { data, error } = await c.usuario.rpc(funcao, { p_id: c.registroId, p_motivo: texto(c.corpo.motivo) ?? '' });
    if (error) throw erroDoBanco(error);
    await cancelarNoAutentique(c.admin, (data as string[] | null) ?? []);
    return {};
  });

export const devolverSupervisor = transicaoQueCancela('qa_oc_devolver_supervisor');
export const cancelar = transicaoQueCancela('qa_oc_cancelar');

export const atualizar = acao(async (c) => ({ atualizados: await atualizarDocumentos(c.admin, c.registroId) }));
