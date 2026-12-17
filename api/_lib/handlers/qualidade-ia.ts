/**
 * Qualidade — IA e POPs (openspec qualidade-medidas-disciplinares-ia).
 *
 *  classificar-envolvido       sugestão de risco, medida e justificativa (D2/D3)
 *  pops-sincronizar            cópia incremental dos POPs do Notion (D5); cron diário
 *  importacao-ler-item         leitura imediata de um arquivo (lotes até 15)
 *  importacao-preparar-item    sobe o arquivo à File API ou extrai o DOCX (lotes > 15)
 *  importacao-criar-batch      cria o job da Batch API do Gemini
 *  importacao-consultar-batches consulta os jobs abertos; cron e aba aberta (D6)
 *
 * Usuário: canManageQualidade. Cron: Authorization Bearer CRON_SECRET (GET).
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Part } from '@google/genai';
import { Client as ClienteNotionSdk } from '@notionhq/client';
import mammoth from 'mammoth';
import { describeError } from '../errors.js';
import { getSupabaseAdminClient } from '../supabase.js';
import { autorizarQualidadeERetornarUsuario, tokenDoHeader } from '../qualidade/autorizacao.js';
import { cronAutorizado } from '../faturamento/autorizacao.js';
import {
  contarReincidencia, escolherEscada, historicoNaJanela, INSTRUCOES_CLASSIFICACAO, lerSugestao,
  montarPedidoClassificacao, SCHEMA_SUGESTAO, type Degrau, type OcorrenciaHistorico, type Pop,
} from '../qualidade/classificacaoRisco.js';
import { instrucoesExtracao, lerExtracao, SCHEMA_EXTRACAO, type ColaboradorRh, type Opcao } from '../qualidade/leituraOcorrenciaAntiga.js';
import { sincronizarPops, type ClienteNotion } from '../qualidade/popsNotion.js';
import {
  consultarLote, criarLote, ErroIa, gerarJson, LOTE_FALHA, LOTE_SUCESSO, modeloQualidade, pedidoEmLote,
  respostasDoLote, subirArquivo,
} from '../qualidade/geminiQualidade.js';

const BUCKET = 'qa-ocorrencias-anexos';
const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

class ErroUso extends Error {
  constructor(readonly status: number, mensagem: string) { super(mensagem); }
}

type Corpo = Record<string, unknown>;
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const exigir = (corpo: Corpo, campo: string) => {
  const v = texto(corpo[campo]);
  if (!v) throw new ErroUso(400, `Informe "${campo}".`);
  return v;
};
const falhou = (oque: string, e: { message: string } | null) => {
  if (e) throw new Error(`${oque}: ${e.message}`);
};

/** POST de quem tem canManageQualidade; GET só do cron (quando `aceitaCron`). */
function rota(executar: (admin: SupabaseClient, corpo: Corpo) => Promise<unknown>, aceitaCron = false) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    const ehCron = aceitaCron && req.method === 'GET' && cronAutorizado(req);
    if (!ehCron) {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        res.status(405).json({ success: false, error: 'Método não permitido.' });
        return;
      }
      const auth = await autorizarQualidadeERetornarUsuario(tokenDoHeader(req.headers.authorization), 'canManageQualidade');
      if (!('userId' in auth)) { res.status(auth.status).json(auth.payload); return; }
    }
    try {
      const data = await executar(getSupabaseAdminClient(), ehCron ? {} : ((req.body ?? {}) as Corpo));
      res.status(200).json({ success: true, data });
    } catch (e) {
      if (e instanceof ErroUso) { res.status(e.status).json({ success: false, error: e.message }); return; }
      if (e instanceof ErroIa) {
        console.error('[qualidade/ia]', e.message);
        res.status(e.tempoEsgotado ? 504 : 502).json({ success: false, error: e.message });
        return;
      }
      console.error('[qualidade/ia] erro inesperado:', describeError(e));
      res.status(500).json({ success: false, error: 'Falha inesperada.' });
    }
  };
}

const hojeSaoPaulo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

// ─── Classificação ───────────────────────────────────────────────────────────

export const classificarEnvolvido = rota(async (admin, corpo) => {
  const colaboradorId = exigir(corpo, 'colaboradorId');
  const motivoId = texto(corpo.motivoId);
  const departamentoOcorrencia = texto(corpo.departamentoId);
  const registroId = texto(corpo.registroId);

  const { data: colab, error: eColab } = await admin.from('colaboradores').select('id, nome, departamento_id').eq('id', colaboradorId).maybeSingle();
  falhou('Falha ao ler o colaborador', eColab);
  if (!colab) throw new ErroUso(404, 'Colaborador não encontrado.');
  const depColab = colab.departamento_id as string | null;
  const deps = [...new Set([depColab, departamentoOcorrencia].filter((d): d is string => !!d))];

  const [medidas, configs, departamentos, motivo, envolvimentos, parametro] = await Promise.all([
    admin.from('qa_medidas_disciplinares').select('id, departamento_id, nome, ordem, descricao, reincidencias_a_partir, risco_minimo')
      .in('departamento_id', deps.length ? deps : ['00000000-0000-0000-0000-000000000000']).eq('ativo', true),
    admin.from('qa_departamento_config').select('departamento_id, janela_meses, pastas_pop').in('departamento_id', deps.length ? deps : ['00000000-0000-0000-0000-000000000000']),
    admin.from('departamentos').select('id, nome').in('id', deps.length ? deps : ['00000000-0000-0000-0000-000000000000']),
    motivoId ? admin.from('qa_motivos_ocorrencia').select('nome').eq('id', motivoId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    admin.from('qa_ocorrencia_envolvidos')
      .select('classificacao, medida_nome, registro:qa_ocorrencia_registros!inner(id, numero, data_fato, status, origem, motivo_id, motivo_nome, descricao)')
      .eq('colaborador_id', colaboradorId),
    admin.from('qa_parametros').select('valor').eq('chave', 'ocorrencias.pop_criterios_notion_id').maybeSingle(),
  ]);
  for (const [oque, r] of [['medidas', medidas], ['configuração', configs], ['departamentos', departamentos], ['motivo', motivo], ['histórico', envolvimentos], ['parâmetros', parametro]] as const) {
    falhou(`Falha ao ler ${oque}`, r.error);
  }

  const degrausDe = (dep: string | null) => (medidas.data ?? []).filter((m) => m.departamento_id === dep) as Degrau[];
  const escada = escolherEscada(degrausDe(depColab), degrausDe(departamentoOcorrencia));
  const config = (dep: string | null) => (configs.data ?? []).find((c) => c.departamento_id === dep);
  const janelaMeses = (config(depColab)?.janela_meses as number | undefined) ?? 12;
  const pastas = ((config(depColab)?.pastas_pop as string[] | undefined)?.length ? config(depColab)!.pastas_pop : config(departamentoOcorrencia)?.pastas_pop ?? []) as string[];
  const nomeDep = (dep: string | null) => (departamentos.data ?? []).find((d) => d.id === dep)?.nome ?? null;

  const criteriosId = typeof parametro.data?.valor === 'string' ? (parametro.data.valor as string).replace(/-/g, '') : null;
  const { data: pops, error: ePops } = await admin.from('qa_pops')
    .select('notion_page_id, titulo, pasta, conteudo, notion_editado_em')
    .eq('ativo', true)
    .or([pastas.length ? `pasta_id.in.(${pastas.join(',')})` : null, criteriosId ? `notion_page_id.eq.${criteriosId}` : null].filter(Boolean).join(',') || 'notion_page_id.eq.__nenhum__');
  falhou('Falha ao ler os POPs', ePops);
  const popCriterios = (pops ?? []).find((p) => p.notion_page_id === criteriosId) as Pop | undefined;
  const popsSetor = (pops ?? []).filter((p) => p.notion_page_id !== criteriosId) as Pop[];

  const historicoBruto: OcorrenciaHistorico[] = (envolvimentos.data ?? []).map((e) => {
    const r = e.registro as unknown as Record<string, string | null>;
    return {
      registro_id: r.id!, numero: r.numero!, data_fato: r.data_fato, status: r.status!, origem: r.origem!,
      motivo_id: r.motivo_id, motivo_nome: r.motivo_nome, descricao: r.descricao,
      classificacao: e.classificacao as string | null, medida_nome: e.medida_nome as string | null,
    };
  });
  const historico = historicoNaJanela(historicoBruto, { hoje: hojeSaoPaulo(), janelaMeses, registroAtualId: registroId });
  const reincidencia = contarReincidencia(historico, motivoId);

  const { conteudo, popsUsados, popsCortados } = montarPedidoClassificacao({
    motivoNome: (motivo.data as { nome?: string } | null)?.nome ?? null,
    setorOcorrencia: nomeDep(departamentoOcorrencia), setorColaborador: nomeDep(depColab),
    descricao: texto(corpo.descricao), colaboradorNome: colab.nome as string,
    historico, reincidencia, janelaMeses, degraus: escada.degraus, popCriterios: popCriterios ?? null, pops: popsSetor,
  });

  const resposta = await gerarJson({ instrucoes: INSTRUCOES_CLASSIFICACAO, partes: [{ text: conteudo }], schema: SCHEMA_SUGESTAO }, 40_000);
  const sugestao = lerSugestao(resposta, escada.degraus, reincidencia.efetiva);
  if (!sugestao) throw new ErroIa('A IA respondeu fora do formato esperado.');

  const avisos: string[] = [];
  if (!escada.degraus.length) avisos.push('Setor sem escada de medidas');
  else if (escada.origem === 'ocorrencia') avisos.push('Usada a escada do setor da ocorrência (o setor do colaborador não tem escada)');
  if (!popsSetor.length) avisos.push('Sem POP vinculado ao setor');
  if (!popCriterios) avisos.push('POP de critérios de risco não configurado');
  if (popsCortados) avisos.push('POPs longos demais: parte do texto não foi enviada à IA');
  if (sugestao.medida_corrigida) avisos.push('A medida sugerida pela IA estava fora da escada e foi trocada pela da régua');

  return {
    sugestao: {
      risco: sugestao.risco,
      medida_id: sugestao.medida_id,
      medida_nome: escada.degraus.find((d) => d.id === sugestao.medida_id)?.nome ?? null,
      justificativa: sugestao.justificativa,
      modelo: modeloQualidade(),
      escada_origem: escada.origem,
      reincidencia,
      historico_ids: historico.map((h) => h.registro_id),
      pops_usados: popsUsados.map((p) => ({ id: p.notion_page_id, titulo: p.titulo, editado_em: p.notion_editado_em })),
      gerado_em: new Date().toISOString(),
    },
    avisos,
  };
});

// ─── POPs ────────────────────────────────────────────────────────────────────

export const popsSincronizar = rota(async (admin) => {
  const token = process.env.NOTION_TOKEN?.trim();
  const raizId = process.env.NOTION_POPS_PAGE_ID?.trim();
  if (!token || !raizId) throw new ErroUso(503, 'Integração com o Notion não configurada (NOTION_TOKEN e NOTION_POPS_PAGE_ID).');
  const notion = new ClienteNotionSdk({ auth: token }) as unknown as ClienteNotion;
  try {
    return await sincronizarPops(admin, notion, { raizId, prazoMs: 45_000 });
  } catch (e) {
    console.error('[qualidade/pops] falha na sincronização:', describeError(e));
    throw new ErroUso(502, `Falha ao sincronizar com o Notion: ${e instanceof Error ? e.message : 'erro desconhecido'}`);
  }
}, true);

// ─── Importação ──────────────────────────────────────────────────────────────

interface Item { id: string; lote_id: string; caminho: string; nome: string; mime: string; status: string; gemini_file_uri: string | null; texto_docx: string | null }

async function lerItem(admin: SupabaseClient, id: string): Promise<Item> {
  const { data, error } = await admin.from('qa_importacao_itens')
    .select('id, lote_id, caminho, nome, mime, status, gemini_file_uri, texto_docx').eq('id', id).maybeSingle();
  falhou('Falha ao ler o item', error);
  if (!data) throw new ErroUso(404, 'Item de importação não encontrado.');
  return data as Item;
}

async function baixar(admin: SupabaseClient, caminho: string): Promise<Buffer> {
  const { data, error } = await admin.storage.from(BUCKET).download(caminho);
  if (error || !data) throw new Error(`Falha ao baixar ${caminho}: ${error?.message ?? 'sem dados'}`);
  return Buffer.from(await data.arrayBuffer());
}

const textoDoDocx = async (dados: Buffer) => (await mammoth.extractRawText({ buffer: dados })).value.trim();

async function listasDeApoio(admin: SupabaseClient) {
  const [motivos, departamentos, colaboradores] = await Promise.all([
    admin.from('qa_motivos_ocorrencia').select('id, nome').eq('ativo', true).order('nome'),
    admin.from('departamentos').select('id, nome').eq('ativo', true).order('nome'),
    admin.from('colaboradores').select('id, nome, departamento_id, status'),
  ]);
  falhou('Falha ao ler motivos', motivos.error);
  falhou('Falha ao ler departamentos', departamentos.error);
  falhou('Falha ao ler colaboradores', colaboradores.error);
  return {
    motivos: (motivos.data ?? []) as Opcao[],
    departamentos: (departamentos.data ?? []) as Opcao[],
    colaboradores: (colaboradores.data ?? []) as ColaboradorRh[],
  };
}

const PEDIDO_TRANSCRICAO = 'Transcreva este registro de ocorrência antigo seguindo as regras.';

function pedidoDoItem(listas: Awaited<ReturnType<typeof listasDeApoio>>, documento: Part) {
  return { instrucoes: instrucoesExtracao(listas.motivos, listas.departamentos), partes: [{ text: PEDIDO_TRANSCRICAO }, documento], schema: SCHEMA_EXTRACAO };
}

async function gravarLeitura(admin: SupabaseClient, itemId: string, textoIa: string | null, erroIa: string | null, listas: Awaited<ReturnType<typeof listasDeApoio>>) {
  const extracao = textoIa ? lerExtracao(textoIa, listas) : null;
  const patch = extracao
    ? { status: 'lido', extraido: extracao, assinado: extracao.assinado, erro: null }
    : { status: 'erro', erro: erroIa ?? 'A IA respondeu fora do formato esperado.' };
  // Só pendente/erro: uma consulta atrasada (aba + GitHub Actions) não reabre item já revisado.
  const { error } = await admin.from('qa_importacao_itens').update({ ...patch, atualizado_em: new Date().toISOString() })
    .eq('id', itemId).in('status', ['pendente', 'erro']);
  falhou('Falha ao gravar a leitura', error);
  return patch.status;
}

/** Sem itens pendentes, o lote fica pronto para revisão. */
async function fecharLoteSePronto(admin: SupabaseClient, loteId: string) {
  const { count } = await admin.from('qa_importacao_itens').select('id', { count: 'exact', head: true }).eq('lote_id', loteId).eq('status', 'pendente');
  if (!count) await admin.from('qa_importacao_lotes').update({ status: 'pronto', atualizado_em: new Date().toISOString() }).eq('id', loteId);
}

export const importacaoLerItem = rota(async (admin, corpo) => {
  const item = await lerItem(admin, exigir(corpo, 'itemId'));
  if (!['pendente', 'erro'].includes(item.status)) throw new ErroUso(409, 'Este arquivo já foi lido.');
  const listas = await listasDeApoio(admin);
  let status: string;
  try {
    const dados = await baixar(admin, item.caminho);
    const documento: Part = item.mime === MIME_DOCX
      ? { text: `Documento (texto extraído do DOCX):\n${await textoDoDocx(dados)}` }
      : { inlineData: { mimeType: item.mime, data: dados.toString('base64') } };
    status = await gravarLeitura(admin, item.id, await gerarJson(pedidoDoItem(listas, documento), 45_000), null, listas);
  } catch (e) {
    // Qualquer falha (IA, 429 do Gemini, storage, DOCX) vira "erro" no item, que pode ser lido de novo; nunca fica pendente.
    status = await gravarLeitura(admin, item.id, null, e instanceof ErroIa ? e.message : describeError(e), listas);
  }
  await fecharLoteSePronto(admin, item.lote_id);
  return { status };
});

export const importacaoPrepararItem = rota(async (admin, corpo) => {
  const item = await lerItem(admin, exigir(corpo, 'itemId'));
  if (item.gemini_file_uri || item.texto_docx) return { preparado: true };
  const dados = await baixar(admin, item.caminho);
  const patch = item.mime === MIME_DOCX
    ? { texto_docx: await textoDoDocx(dados) }
    : { gemini_file_uri: await subirArquivo(dados, item.mime, item.nome) };
  const { error } = await admin.from('qa_importacao_itens').update({ ...patch, atualizado_em: new Date().toISOString() }).eq('id', item.id);
  falhou('Falha ao gravar o preparo', error);
  return { preparado: true };
});

const itensPendentes = async (admin: SupabaseClient, loteId: string) => {
  const { data, error } = await admin.from('qa_importacao_itens')
    .select('id, lote_id, caminho, nome, mime, status, gemini_file_uri, texto_docx')
    .eq('lote_id', loteId).eq('status', 'pendente').order('criado_em').order('id');
  falhou('Falha ao ler os itens', error);
  return (data ?? []) as Item[];
};

export const importacaoCriarBatch = rota(async (admin, corpo) => {
  const loteId = exigir(corpo, 'loteId');
  const { data: lote, error } = await admin.from('qa_importacao_lotes').select('id, status, gemini_batch_name').eq('id', loteId).maybeSingle();
  falhou('Falha ao ler o lote', error);
  if (!lote) throw new ErroUso(404, 'Lote não encontrado.');
  if (lote.gemini_batch_name) return { batch: lote.gemini_batch_name };

  const itens = await itensPendentes(admin, loteId);
  const semPreparo = itens.filter((i) => !i.gemini_file_uri && !i.texto_docx);
  if (!itens.length) throw new ErroUso(409, 'O lote não tem arquivos pendentes.');
  if (semPreparo.length) throw new ErroUso(409, `${semPreparo.length} arquivo(s) ainda não foram preparados.`);

  const listas = await listasDeApoio(admin);
  const pedidos = itens.map((i) => pedidoEmLote(pedidoDoItem(listas, i.texto_docx
    ? { text: `Documento (texto extraído do DOCX):\n${i.texto_docx}` }
    : { fileData: { fileUri: i.gemini_file_uri!, mimeType: i.mime } }), i.id));
  const nome = await criarLote(pedidos, `flowlab-importacao-${loteId}`);
  const { error: e2 } = await admin.from('qa_importacao_lotes')
    .update({ gemini_batch_name: nome, status: 'processando', atualizado_em: new Date().toISOString() }).eq('id', loteId);
  falhou('Falha ao gravar o lote', e2);
  return { batch: nome };
});

export const importacaoConsultarBatches = rota(async (admin, corpo) => {
  let consulta = admin.from('qa_importacao_lotes').select('id, total, criado_por, gemini_batch_name, notificado_em')
    .eq('status', 'processando').not('gemini_batch_name', 'is', null);
  const loteId = texto(corpo.loteId);
  if (loteId) consulta = consulta.eq('id', loteId);
  const { data: lotes, error } = await consulta;
  falhou('Falha ao ler os lotes', error);

  const resultado: { id: string; status: string }[] = [];
  let listas: Awaited<ReturnType<typeof listasDeApoio>> | null = null;
  for (const lote of lotes ?? []) {
    const job = await consultarLote(lote.gemini_batch_name as string);
    const estado = String(job.state ?? '');
    if (LOTE_FALHA.has(estado)) {
      await admin.from('qa_importacao_lotes').update({ status: 'erro', erro: job.error?.message ?? `O lote terminou como ${estado}.`, atualizado_em: new Date().toISOString() }).eq('id', lote.id);
      resultado.push({ id: lote.id, status: 'erro' });
      continue;
    }
    if (!LOTE_SUCESSO.has(estado)) { resultado.push({ id: lote.id, status: 'processando' }); continue; }

    listas ??= await listasDeApoio(admin);
    const itens = await itensPendentes(admin, lote.id);
    const respostas = respostasDoLote(job, itens.map((i) => i.id));
    for (const i of itens) {
      const r = respostas.get(i.id);
      await gravarLeitura(admin, i.id, r?.texto ?? null, r?.erro ?? 'Sem resposta da IA para este arquivo.', listas);
    }
    await fecharLoteSePronto(admin, lote.id);
    // Marca antes de avisar: só quem trocou o null notifica (consultas simultâneas não duplicam o sino).
    const { data: marcado } = lote.notificado_em ? { data: [] } : await admin.from('qa_importacao_lotes')
      .update({ notificado_em: new Date().toISOString() }).eq('id', lote.id).is('notificado_em', null).select('id');
    if (marcado?.length) {
      const { error: eAviso } = await admin.from('user_notifications').insert({
        user_id: lote.criado_por, title: 'Importação pronta para revisão',
        content: `Importação de ${lote.total} ocorrência(s) pronta para revisão.`, module: 'QUALIDADE', type: 'info',
        link: '/qualidade/ocorrencias?visao=importacoes',
      });
      if (eAviso) console.error('[qualidade/importacao] falha ao notificar:', eAviso.message);
    }
    resultado.push({ id: lote.id, status: 'pronto' });
  }
  return { lotes: resultado };
}, true);
