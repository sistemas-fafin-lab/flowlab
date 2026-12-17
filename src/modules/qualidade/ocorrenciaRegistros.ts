// Registro de ocorrência: tratativa e assinaturas pelo Autentique
// (openspec/changes/qualidade-ocorrencias-tratativa, migration 20261211120000).
//
// Leitura pelas tabelas (a RLS decide o que cada um vê: Qualidade tudo,
// supervisor o que recebeu, Diretoria a etapa final). Toda escrita é uma função
// qa_oc_* que confere status e quem chama. O colaborador lê só por
// qa_oc_minhas_ciencias(). O que fala com o Autentique passa por /api/qualidade.

import { supabase } from '../../lib/supabase';
import { chamarQualidadeApi } from './qualidadeApi';
import type { ClassificacaoEnvolvido, SugestaoIa } from './domain/classificacaoEnvolvido.js';

export type StatusRegistro =
  | 'rascunho'
  | 'com_supervisor'
  | 'com_colaborador'
  | 'aguardando_resolucao'
  | 'validacao_final'
  | 'concluida'
  | 'cancelada';

export type Classificacao = 'baixo' | 'medio' | 'alto' | 'critico';
export type PapelAssinatura = 'colaborador' | 'supervisor' | 'qualidade' | 'diretoria';
export type StatusDocumento = 'em_andamento' | 'assinado' | 'recusado' | 'cancelado';

export interface Envolvido {
  id: string;
  colaborador_id: string;
  colaborador_nome: string;
  manifestacao: string | null;
  recusa_motivo: string | null;
  recusa_registrada_em: string | null;
  recusa_origem: 'supervisor' | 'autentique' | null;
  classificacao: Classificacao | null;
  medida_id: string | null;
  medida_nome: string | null;
  justificativa: string | null;
  ia_sugestao: SugestaoIa | null;
  ia_divergencia_justificativa: string | null;
}

export interface Signatario {
  papel: PapelAssinatura;
  user_profile_id: string;
  nome: string;
  email: string;
  assinado_em?: string | null;
  recusado_em?: string | null;
  motivo?: string | null;
}

/** Um PDF no Autentique: termo de ciência (um por envolvido) ou Registro final. */
export interface Documento {
  id: string;
  tipo: 'termo_ciencia' | 'registro_final';
  envolvido_id: string | null;
  versao: number;
  status: StatusDocumento;
  signatarios: Signatario[];
  caminho_pdf_assinado: string | null;
  cancelamento_pendente: boolean;
  criado_em: string;
}

export interface Evento {
  id: number;
  acao: string;
  de_status: StatusRegistro | null;
  para_status: StatusRegistro | null;
  autor_nome: string | null;
  ocorrido_em: string;
  justificativa: string | null;
}

export interface Anexo {
  id: string;
  caminho: string;
  nome: string;
  tamanho: number | null;
  visivel_colaborador: boolean;
}

export interface Registro {
  id: string;
  numero: string;
  status: StatusRegistro;
  versao: number;
  ocorrencia_id: string | null;
  data_fato: string | null;
  unidade: string | null;
  motivo_id: string | null;
  motivo_nome: string | null;
  cod_requisicao: string | null;
  descricao: string | null;
  providencias_imediatas: string | null;
  impactos: string | null;
  departamento_id: string | null;
  setores_relacionados: string[];
  classificacao: Classificacao | null;
  justificativa_classificacao: string | null;
  criado_por_nome: string | null;
  criado_em: string;
  supervisor_id: string | null;
  supervisor_nome: string | null;
  enviado_supervisor_em: string | null;
  prazo_supervisor_em: string | null;
  analise_supervisor: string | null;
  conversa_realizada: boolean;
  orientacao: string | null;
  precisa_treinamento: boolean;
  tratado_em: string | null;
  resolucao_supervisor: string | null;
  acoes_tomadas: string[];
  resolucao_concluida_em: string | null;
  devolucao_motivo: string | null;
  concluido_em: string | null;
  cancelamento_motivo: string | null;
  origem: 'flowlab' | 'importada';
  registrado_originalmente_por: string | null;
  departamento: { nome: string } | null;
  envolvidos: Envolvido[];
  documentos: Documento[];
  eventos: Evento[];
  anexos: Anexo[];
}

/** O que o colaborador vê do registro em que é envolvido (qa_oc_minhas_ciencias). */
export interface MinhaCiencia {
  id: string;
  numero: string;
  status: StatusRegistro;
  motivo_nome: string | null;
  data_fato: string | null;
  descricao: string | null;
  orientacao: string | null;
  supervisor_nome: string | null;
  tratado_em: string | null;
  concluido_em: string | null;
  manifestacao: string | null;
  recusa_motivo: string | null;
  recusa_origem: 'supervisor' | 'autentique' | null;
  /** Só a do próprio colaborador. */
  classificacao: Classificacao | null;
  medida_nome: string | null;
  /** O último termo não cancelado; link só do próprio e só em andamento. */
  termo: {
    id: string;
    status: StatusDocumento;
    caminho_pdf_assinado: string | null;
    assinado_em: string | null;
    supervisor_assinado_em: string | null;
    link: string | null;
  } | null;
  anexos: { id: string; nome: string; caminho: string }[];
}

export interface DadosRascunho {
  ocorrencia_id?: string | null;
  data_fato: string;
  unidade: string;
  motivo_id: string;
  cod_requisicao: string;
  descricao: string;
  providencias_imediatas: string;
  impactos: string;
  departamento_id: string;
  setores_relacionados: string[];
  /** Derivados dos envolvidos no banco (maior risco, junção das justificativas). */
  classificacao: Classificacao | '';
  justificativa_classificacao: string;
  envolvidos: ClassificacaoEnvolvido[];
}

export interface OpcaoColaborador {
  id: string;
  nome: string;
  departamento_id: string | null;
  tem_conta: boolean;
}

export interface OpcaoDepartamento {
  id: string;
  nome: string;
  responsaveis: string[];
}

const BUCKET = 'qa-ocorrencias-anexos';

const SELECT_REGISTRO =
  '*, departamento:departamentos(nome), envolvidos:qa_ocorrencia_envolvidos(*), ' +
  'documentos:qa_ocorrencia_documentos(*), eventos:qa_ocorrencia_eventos(*), anexos:qa_ocorrencia_anexos(*)';

async function rpc<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function listarRegistros(): Promise<Registro[]> {
  const { data, error } = await supabase
    .from('qa_ocorrencia_registros')
    .select(SELECT_REGISTRO)
    .order('criado_em', { ascending: false });
  if (error) throw new Error(`Falha ao listar registros de ocorrência: ${error.message}`);
  return ((data ?? []) as unknown as Registro[]).map((r) => ({
    ...r,
    eventos: [...r.eventos].sort((a, b) => a.ocorrido_em.localeCompare(b.ocorrido_em)),
    documentos: [...r.documentos].sort((a, b) => a.criado_em.localeCompare(b.criado_em)),
  }));
}

export const minhasCiencias = () => rpc<MinhaCiencia[]>('qa_oc_minhas_ciencias');
export const minhasPendencias = () => rpc<number>('qa_oc_minhas_pendencias');
export const colaboradoresOpcoes = () => rpc<OpcaoColaborador[]>('qa_oc_colaboradores_opcoes');
export const prazoPrevisto = () => rpc<string>('qa_oc_prazo_previsto');
export const meuColaboradorId = () => rpc<string | null>('qa_oc_meu_colaborador_id');
export const diretoriaOpcoes = () => rpc<{ id: string; nome: string }[]>('qa_oc_diretoria_opcoes');

/** Links de assinatura da conta logada (documento → link), só documentos em andamento. */
export async function meusLinks(): Promise<Record<string, string>> {
  const linhas = await rpc<{ documento_id: string; link: string | null }[]>('qa_oc_meus_links');
  return Object.fromEntries(linhas.filter((l) => l.link).map((l) => [l.documento_id, l.link as string]));
}

export async function departamentosOpcoes(): Promise<OpcaoDepartamento[]> {
  const { data, error } = await supabase
    .from('departamentos')
    .select('id, nome, departamento_responsaveis(colaborador_id)')
    .eq('ativo', true)
    .order('nome');
  if (error) throw new Error(`Falha ao listar departamentos: ${error.message}`);
  return (data ?? []).map((d) => ({
    id: d.id,
    nome: d.nome,
    responsaveis: (d.departamento_responsaveis ?? []).map((r: { colaborador_id: string }) => r.colaborador_id),
  }));
}

// ─── Etapa 1 · Qualidade ─────────────────────────────────────────────────────
export const salvarRascunho = (id: string | null, dados: DadosRascunho) =>
  rpc<string>('qa_oc_salvar_rascunho', { p_id: id, p_dados: dados });
/** Sugestão da IA para um envolvido (não grava: vai no próximo salvar). */
export const classificarEnvolvido = (p: { colaboradorId: string; motivoId: string; departamentoId: string; descricao: string; registroId: string | null }) =>
  chamarQualidadeApi<{ sugestao: SugestaoIa; avisos: string[] }>('classificar-envolvido', p, 'Não foi possível sugerir. Preencha manualmente.');
export const enviarSupervisor = (id: string, supervisorId: string | null) =>
  rpc('qa_oc_enviar_supervisor', { p_id: id, p_supervisor_id: supervisorId });
/** Pela API: cancela também os documentos em andamento no Autentique. */
export const cancelarRegistro = (id: string, motivo: string) =>
  chamarQualidadeApi<Record<string, never>>('ocorrencia-cancelar', { registroId: id, motivo });

// ─── Etapa 2 · supervisor ────────────────────────────────────────────────────
export const devolverQualidade = (id: string, motivo: string) =>
  rpc('qa_oc_devolver_qualidade', { p_id: id, p_motivo: motivo });
export const salvarTratativa = (
  id: string,
  t: { analise: string; conversa: boolean; orientacao: string; treinamento: boolean },
) =>
  rpc('qa_oc_salvar_tratativa', {
    p_id: id,
    p_analise: t.analise,
    p_conversa: t.conversa,
    p_orientacao: t.orientacao,
    p_treinamento: t.treinamento,
  });
export const enviarCiencia = (id: string) => rpc('qa_oc_enviar_ciencia', { p_id: id });

// ─── Etapa 3 · colaborador (termo no Autentique) ou recusa pelo supervisor ───
export const salvarManifestacao = (id: string, manifestacao: string) =>
  rpc('qa_oc_salvar_manifestacao', { p_id: id, p_manifestacao: manifestacao });
/** Gera o termo (ou reaproveita o que está em andamento) e devolve o link de assinatura. */
export const gerarTermo = (id: string) =>
  chamarQualidadeApi<{ link: string | null }>('ocorrencia-gerar-termo', { registroId: id });
/** Um termo em andamento do colaborador é cancelado; a reconciliação apaga no Autentique. */
export async function registrarRecusa(id: string, colaboradorId: string, motivo: string): Promise<void> {
  await rpc<string[]>('qa_oc_registrar_recusa', { p_id: id, p_colaborador_id: colaboradorId, p_motivo: motivo });
  await atualizarDoAutentique(id).catch(() => undefined);
}

// ─── Etapa 4 · resolução do supervisor ───────────────────────────────────────
export const salvarResolucao = (id: string, resolucao: string, acoes: string[]) =>
  rpc('qa_oc_salvar_resolucao', { p_id: id, p_resolucao: resolucao, p_acoes: acoes });
export const concluirResolucao = (id: string) => rpc('qa_oc_concluir_resolucao', { p_id: id });

// ─── Etapa 5 · Registro final ────────────────────────────────────────────────
export const gerarRegistroFinal = (id: string, diretoriaId: string) =>
  chamarQualidadeApi<{ link: string | null }>('ocorrencia-gerar-registro-final', { registroId: id, diretoriaId });
/** Pela API: cancela também o Registro final em andamento no Autentique. */
export const devolverSupervisor = (id: string, motivo: string) =>
  chamarQualidadeApi<Record<string, never>>('ocorrencia-devolver-supervisor', { registroId: id, motivo });

/** Relê no Autentique os documentos do registro (webhook atrasado) e baixa PDFs que faltam. */
export const atualizarDoAutentique = (id: string) =>
  chamarQualidadeApi<{ atualizados: number }>('ocorrencia-atualizar-documentos', { registroId: id });

/** Abre o Autentique em outra aba; a tela recarrega quando o usuário volta. */
export function abrirLinkAssinatura(link: string): void {
  window.open(link, '_blank', 'noopener');
}

// ─── Anexos (bucket privado, pasta = id do registro) ─────────────────────────
export async function enviarAnexo(registroId: string, arquivo: File, visivel: boolean): Promise<void> {
  const nomeSeguro = arquivo.name.replace(/[^\w.-]+/g, '_');
  const caminho = `${registroId}/${crypto.randomUUID()}-${nomeSeguro}`;
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type });
  if (error) throw new Error(`Falha ao enviar ${arquivo.name}: ${error.message}`);
  try {
    await rpc('qa_oc_registrar_anexo', {
      p_registro_id: registroId,
      p_caminho: caminho,
      p_nome: arquivo.name,
      p_tamanho: arquivo.size,
      p_visivel: visivel,
    });
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([caminho]);
    throw e;
  }
}

export const alterarVisibilidadeAnexo = (anexoId: string, visivel: boolean) =>
  rpc<string>('qa_oc_alterar_anexo', { p_anexo_id: anexoId, p_visivel: visivel, p_remover: false });

export async function removerAnexo(anexoId: string): Promise<void> {
  const caminho = await rpc<string>('qa_oc_alterar_anexo', { p_anexo_id: anexoId, p_visivel: false, p_remover: true });
  await supabase.storage.from(BUCKET).remove([caminho]);
}

export async function abrirAnexo(caminho: string): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 60);
  if (error || !data) throw new Error(`Falha ao abrir o anexo: ${error?.message ?? 'sem URL'}`);
  window.open(data.signedUrl, '_blank', 'noopener');
}
