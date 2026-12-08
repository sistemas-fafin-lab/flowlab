// Regras do domínio da Situação de Guias (openspec/changes/situacao-de-guias).
// Sem dependências do navegador: a API (api/_lib/guias) importa daqui também.

export type StatusGuia = 'aguardando' | 'recebido' | 'nao_recebido' | 'devolvido';
export type OrigemGuia = 'admissao' | 'aplis' | 'pedido_externo' | 'bipagem';
export type SituacaoTarefa = 'nenhuma' | 'pendente' | 'criada' | 'falhou' | 'incerta' | 'concluida';

export const STATUS_GUIA: StatusGuia[] = ['aguardando', 'recebido', 'nao_recebido', 'devolvido'];

export const ROTULO_STATUS: Record<StatusGuia, string> = {
  aguardando: 'Aguardando',
  recebido: 'Recebido',
  nao_recebido: 'Não recebido',
  devolvido: 'Devolvido',
};

export const ROTULO_ORIGEM: Record<OrigemGuia, string> = {
  admissao: 'Sistema de Admissão',
  aplis: 'apLIS',
  pedido_externo: 'Pedido externo',
  bipagem: 'Bipagem',
};

export const ROTULO_TAREFA: Record<SituacaoTarefa, string> = {
  nenhuma: '',
  pendente: 'Criando tarefa no apLIS…',
  criada: 'Tarefa aberta no apLIS',
  falhou: 'Tarefa não criada',
  incerta: 'Tarefa incerta: confira no apLIS',
  concluida: 'Tarefa concluída no apLIS',
};

/** Tipos de tarefa do apLIS (tarefas-ajax listarTipo). */
export const TIPO_TAREFA: Record<'devolvido' | 'nao_recebido', number> = {
  devolvido: 43, // Guia Devolvida
  nao_recebido: 32, // Guia Não recebida no Faturamento
};

/**
 * Setores do apLIS que podem receber a tarefa (tabela `setor`; 32 e 43 liberados nos dois).
 * O setor 37 (Protocolo/Recebimento de Requisições Autorizadas) foi descontinuado como destino
 * em 08/12/2026, a pedido da responsável pelo Faturamento.
 */
export const SETORES_DESTINO = {
  admissao: { codSetor: 2, nome: 'Admissão' },
  atendimento: { codSetor: 24, nome: 'Atendimento' },
} as const;

/**
 * Para quem vai a tarefa de Não recebido/Devolvido.
 * `admitiu` = a pessoa que admitiu a requisição (login do apLIS gravado na guia): é o padrão.
 * Sem esse login (bipagem, pedido externo), o padrão é o setor Admissão.
 */
export type EscolhaDestino =
  | { tipo: keyof typeof SETORES_DESTINO }
  | { tipo: 'admitiu' }
  | { tipo: 'usuario'; idUsuario: number; nome: string };

/** Padrão da guia: quem admitiu; sem login de quem admitiu, o setor Admissão. */
export function destinoPadrao(guia: { admitida_por_login: string | null }): EscolhaDestino {
  return guia.admitida_por_login?.trim() ? { tipo: 'admitiu' } : { tipo: 'admissao' };
}

/** Lê a escolha vinda do corpo da requisição; qualquer coisa inválida vira null. */
export function escolhaDestinoValida(v: unknown): EscolhaDestino | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.tipo === 'admissao' || o.tipo === 'atendimento' || o.tipo === 'admitiu') return { tipo: o.tipo };
  if (o.tipo === 'usuario') {
    const id = Number(o.idUsuario);
    const nome = typeof o.nome === 'string' ? o.nome.trim().slice(0, 200) : '';
    if (Number.isInteger(id) && id > 0 && nome) return { tipo: 'usuario', idUsuario: id, nome };
  }
  return null;
}

/** Status que exigem motivo e geram tarefa no apLIS. */
export function ehOcorrencia(status: StatusGuia): status is 'nao_recebido' | 'devolvido' {
  return status === 'nao_recebido' || status === 'devolvido';
}

/** Nº da requisição do apLIS (o que o leitor de código de barras digita): exatamente 13 dígitos. */
export function ehCodRequisicao(texto: string): boolean {
  return /^\d{13}$/.test(texto.trim());
}

/** Minúsculas e sem acentos, para busca. */
export function semAcento(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * A guia pode mudar de `atual` para `novo`? Espelha a RPC guia_marcar_status: com tarefa criada,
 * pendente ou incerta no apLIS, só sai para Recebido. Devolve o motivo da recusa, ou null.
 */
export function motivoTransicaoInvalida(
  atual: StatusGuia,
  novo: StatusGuia,
  tarefa: SituacaoTarefa,
): string | null {
  if (atual === novo) return `A guia já está como ${ROTULO_STATUS[atual]}.`;
  if ((tarefa === 'criada' || tarefa === 'pendente' || tarefa === 'incerta') && novo !== 'recebido') {
    return `Esta guia tem tarefa no apLIS: ela só sai de ${ROTULO_STATUS[atual]} ao ser recebida.`;
  }
  return null;
}
