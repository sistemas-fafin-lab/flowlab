// api/_lib/qualidade/ocorrenciaDocumentos.ts
// Ponte entre as funções qa_oc_* e o Autentique. As preparações e transições
// rodam com o JWT do usuário (auth.uid() vale e o banco decide quem pode); o
// que só o servidor sabe (id, links, estado lido da API) grava com service_role.

import type { SupabaseClient } from '@supabase/supabase-js';
import { describeError } from '../errors.js';
import { apagarDocumento, baixarPdf, buscarDocumento, criarDocumento } from './autentique.js';
import { conteudoRegistroFinal, conteudoTermo, desenharPdf, type DadosRegistroFinal, type DadosTermo, type Signatario } from './pdfOcorrencia.js';

export const BUCKET = 'qa-ocorrencias-anexos';

export class ErroFluxo extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

/** Erro de função qa_oc_* (RAISE com ERRCODE) para status HTTP; a mensagem do banco já é para o usuário. */
export function erroDoBanco(e: { code?: string; message?: string }): ErroFluxo {
  const status = ({ '42501': 403, P0002: 404, '55000': 409, '22023': 400 } as Record<string, number>)[e.code ?? ''];
  if (!status) console.error('[qualidade/ocorrencia] erro do banco:', describeError(e));
  return new ErroFluxo(status ?? 500, status ? (e.message ?? 'Falha.') : 'Falha ao gravar no banco.');
}

type Tipo = 'termo_ciencia' | 'registro_final';
type Preparo = { documento_id: string; link: string | null } | DadosTermo | DadosRegistroFinal;

/**
 * Gera o documento (ou devolve o que está em andamento) e o link de quem pediu.
 * Se o banco recusar o registro depois de criado no Autentique (clique duplo,
 * manifestação mudou, etapa andou), apaga lá na hora: o Autentique já mandou e-mail.
 */
export async function gerarDocumento(
  usuario: SupabaseClient,
  admin: SupabaseClient,
  userId: string,
  tipo: Tipo,
  registroId: string,
  diretoriaId: string | null,
): Promise<{ link: string | null }> {
  const { data, error } =
    tipo === 'termo_ciencia'
      ? await usuario.rpc('qa_oc_preparar_termo', { p_id: registroId })
      : await usuario.rpc('qa_oc_preparar_registro_final', { p_id: registroId, p_diretoria: diretoriaId });
  if (error) throw erroDoBanco(error);
  const prep = data as Preparo;
  if ('documento_id' in prep) return { link: prep.link };

  const termo = tipo === 'termo_ciencia' ? (prep as DadosTermo) : null;
  const final = tipo === 'registro_final' ? (prep as DadosRegistroFinal) : null;
  const numero = termo?.numero ?? final!.registro.numero;
  const signatarios: Signatario[] = prep.signatarios;
  const doc = await criarDocumento({
    nome: termo ? `Termo de ciência ${numero} - ${termo.colaborador_nome}` : `Registro de ocorrência ${numero}`,
    mensagem: termo ? `Termo de ciência da ocorrência ${numero}.` : `Registro final da ocorrência ${numero}.`,
    pdf: desenharPdf(termo ? conteudoTermo(termo) : conteudoRegistroFinal(final!)),
    emails: signatarios.map((s) => s.email),
    ordenado: !!termo,
  });

  const comLinks = signatarios.map((s) => {
    const a = doc.assinaturas.find((x) => x.email === s.email.toLowerCase());
    return { ...s, link: a?.link ?? null, public_id: a?.publicId ?? null };
  });
  const { error: erroRegistro } = await admin.rpc('qa_oc_registrar_documento', {
    p_registro_id: termo?.registro_id ?? final!.registro.id,
    p_tipo: tipo,
    p_envolvido_id: termo?.envolvido_id ?? null,
    p_autentique_id: doc.id,
    p_signatarios: comLinks,
    p_autor: userId,
    p_manifestacao: termo?.manifestacao ?? null,
  });
  if (erroRegistro) {
    await apagarDocumento(doc.id).catch((e) =>
      console.error(`[qualidade/ocorrencia] documento ${doc.id} ficou órfão no Autentique:`, describeError(e)),
    );
    throw erroDoBanco(erroRegistro);
  }
  return { link: comLinks.find((s) => s.user_profile_id === userId)?.link ?? null };
}

/** Lê o documento na API do Autentique e aplica; baixa o PDF assinado quando falta. */
export async function sincronizarDocumento(admin: SupabaseClient, autentiqueId: string) {
  const doc = await buscarDocumento(autentiqueId);
  if (!doc) return { ignorado: true, motivo: 'inexistente no Autentique' };
  const { data, error } = await admin.rpc('qa_oc_aplicar_documento', {
    p_autentique_id: autentiqueId,
    p_signatarios: doc.assinaturas.map((a) => ({
      public_id: a.publicId, email: a.email, assinado_em: a.assinadoEm, recusado_em: a.recusadoEm, motivo: a.motivo,
    })),
  });
  if (error) throw erroDoBanco(error);
  const r = data as { ignorado: boolean; registro_id?: string; documento_id?: string; status?: string; precisa_pdf?: boolean };

  if (r.precisa_pdf && doc.urlPdfAssinado) {
    // Falha aqui não perde a assinatura: o próximo evento ou o "Atualizar" tenta de novo.
    try {
      const caminho = `${r.registro_id}/assinados/${r.documento_id}.pdf`;
      const pdf = await baixarPdf(doc.urlPdfAssinado);
      const { error: erroUpload } = await admin.storage.from(BUCKET).upload(caminho, pdf, { contentType: 'application/pdf', upsert: true });
      if (erroUpload) throw erroUpload;
      const { error: erroGravar } = await admin.rpc('qa_oc_gravar_pdf_assinado', { p_documento_id: r.documento_id, p_caminho: caminho });
      if (erroGravar) throw erroGravar;
    } catch (e) {
      console.error(`[qualidade/ocorrencia] PDF assinado de ${autentiqueId} não baixou:`, describeError(e));
    }
  }
  return r;
}

/** Apaga no Autentique os documentos que o FlowLab cancelou; o que falhar fica pendente. */
export async function cancelarNoAutentique(admin: SupabaseClient, ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await apagarDocumento(id);
      await admin.rpc('qa_oc_confirmar_cancelamento', { p_autentique_id: id });
    } catch (e) {
      console.error(`[qualidade/ocorrencia] cancelamento de ${id} no Autentique ficou pendente:`, describeError(e));
    }
  }
}

/** Reconciliação de um registro: cancelamentos pendentes, documentos em andamento e PDFs que faltam. */
export async function atualizarDocumentos(admin: SupabaseClient, registroId: string): Promise<number> {
  const { data, error } = await admin
    .from('qa_ocorrencia_documentos')
    .select('autentique_id, status, caminho_pdf_assinado, cancelamento_pendente')
    .eq('registro_id', registroId);
  if (error) throw erroDoBanco(error);
  const docs = (data ?? []) as { autentique_id: string; status: string; caminho_pdf_assinado: string | null; cancelamento_pendente: boolean }[];
  await cancelarNoAutentique(admin, docs.filter((d) => d.cancelamento_pendente).map((d) => d.autentique_id));
  const abertos = docs.filter((d) => d.status === 'em_andamento' || (d.status === 'assinado' && !d.caminho_pdf_assinado));
  for (const d of abertos) await sincronizarDocumento(admin, d.autentique_id);
  return abertos.length;
}
