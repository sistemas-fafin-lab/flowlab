import type { OrigemGuia, SetorGuia, SituacaoTarefa, StatusGuia } from './utils/dominio';

/** Linha de public.guias como a tela lê (RLS: canConferirGuias, canViewSituacaoGuias ou canGerenciarGuias). */
export interface Guia {
  id: string;
  cod_requisicao: string;
  paciente_nome: string | null;
  id_fonte_pagadora: number | null;
  fonte_pagadora_nome: string | null;
  id_convenio: number | null;
  convenio_nome: string | null;
  admitida_em: string | null;
  admitida_por_login: string | null;
  admitida_por_nome: string | null;
  origem: OrigemGuia;
  status: StatusGuia;
  motivo: string | null;
  conferida_em: string | null;
  conferida_por_nome: string | null;
  tarefa_cod_aplis: string | null;
  tarefa_situacao: SituacaoTarefa;
  /** Local de Origem da requisição no apLIS. */
  clinica_nome: string | null;
  setor: SetorGuia | null;
  /** Envio bipado pelo Atendimento (null = entrou sozinha). */
  envio_id: string | null;
  enviada_em: string | null;
  enviada_por_nome: string | null;
  /** Data de envio: a do envio bipado; senão a da admissão; senão a da criação. */
  data_referencia: string;
  created_at: string;
}

export interface EventoGuia {
  id: number;
  guia_id: string;
  tipo: string;
  status_anterior: StatusGuia | null;
  status_novo: StatusGuia | null;
  motivo: string | null;
  usuario_nome: string | null;
  dados: Record<string, unknown> | null;
  criado_em: string;
}

/** Fonte pagadora que NÃO entra na fila de guias (guia_fontes_excluidas). Toda outra entra. */
export interface FonteExcluida {
  id_fonte_pagadora: number;
  nome: string;
}

export interface MotivoSugerido {
  id: number;
  texto: string;
  ordem: number;
  ativo: boolean;
}
