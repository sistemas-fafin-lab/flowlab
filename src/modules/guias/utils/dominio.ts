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
 * O que o leitor (ou a pessoa) digitou no campo de bipe. Leitores mandam os 13 dígitos com ou
 * sem Enter, às vezes com espaço ou símbolo em volta: só dígitos e separadores viram código;
 * com letra é busca por nome.
 */
export type LeituraBipe =
  | { tipo: 'codigo'; cod: string }
  | { tipo: 'digitos'; digitos: string }
  | { tipo: 'texto' };

export function lerBipe(texto: string, noEnter = false): LeituraBipe {
  const t = texto.trim();
  if (!t || /[a-zA-ZÀ-ÿ]/.test(t)) return { tipo: 'texto' };
  const digitos = t.replace(/\D/g, '');
  if (digitos.length === 13) return { tipo: 'codigo', cod: digitos };
  // Há leitor que come o zero inicial e manda 12 dígitos + Enter. Só no Enter: enquanto digita,
  // os leitores que mandam os 13 também passam pelos 12.
  if (noEnter && digitos.length === 12) return { tipo: 'codigo', cod: `0${digitos}` };
  return { tipo: 'digitos', digitos };
}

/** Setor de quem enviou a guia; null = sem setor. */
export type SetorGuia = 'admissao' | 'atendimento';

export const ROTULO_SETOR: Record<SetorGuia | 'sem', string> = {
  admissao: 'Admissão',
  atendimento: 'Atendimento',
  sem: 'Sem setor',
};

/**
 * Setor de um usuário: o do apLIS (setores 2 = Admissão, 24 = Atendimento) manda; com os dois ou
 * nenhum, o cargo do FlowLab desempata; sem nada, null.
 */
export function setorDoUsuario(codSetoresAplis: number[], cargoFlow: string | null | undefined): SetorGuia | null {
  const adm = codSetoresAplis.includes(SETORES_DESTINO.admissao.codSetor);
  const atd = codSetoresAplis.includes(SETORES_DESTINO.atendimento.codSetor);
  if (adm !== atd) return adm ? 'admissao' : 'atendimento';
  return setorDoCargo(cargoFlow);
}

export function setorDoCargo(cargoFlow: string | null | undefined): SetorGuia | null {
  const c = semAcento(cargoFlow);
  if (c.includes('atendimento')) return 'atendimento';
  if (c.includes('admissao')) return 'admissao';
  return null;
}

/**
 * A requisição pode entrar num envio do Atendimento? Espelha a RPC guia_registrar_envio.
 * `guia` null = ainda não está na fila (entra nova, com a ficha do apLIS).
 */
export function avaliarEnvio(
  guia: { status: StatusGuia; setor: SetorGuia | null; envio_id: string | null; enviada_por_nome: string | null } | null,
): { ok: true; reenvio: boolean } | { ok: false; motivo: string } {
  if (!guia) return { ok: true, reenvio: false };
  const ocorrencia = ehOcorrencia(guia.status);
  if (guia.envio_id) {
    return ocorrencia
      ? { ok: true, reenvio: true }
      : { ok: false, motivo: `Já foi enviada por ${guia.enviada_por_nome ?? 'Atendimento'} (${ROTULO_STATUS[guia.status]}).` };
  }
  if (guia.status === 'recebido') return { ok: false, motivo: 'O Faturamento já recebeu esta guia.' };
  if (guia.setor === 'admissao') return { ok: false, motivo: 'Já foi enviada sozinha quando a Admissão aprovou: não precisa bipar.' };
  return { ok: true, reenvio: ocorrencia };
}

/**
 * A guia pode mudar de `atual` para `novo`? Espelha a RPC guia_marcar_status: Recebido só é
 * desmarcado pelo supervisor do Faturamento; com tarefa criada, pendente ou incerta no apLIS, só
 * sai para Recebido. Devolve o motivo da recusa, ou null.
 */
export function motivoTransicaoInvalida(
  atual: StatusGuia,
  novo: StatusGuia,
  tarefa: SituacaoTarefa,
  supervisor = false,
): string | null {
  if (atual === novo) return `A guia já está como ${ROTULO_STATUS[atual]}.`;
  if (atual === 'recebido' && !supervisor) return 'Guia já recebida: só o supervisor do Faturamento pode desmarcar.';
  if ((tarefa === 'criada' || tarefa === 'pendente' || tarefa === 'incerta') && novo !== 'recebido') {
    return `Esta guia tem tarefa no apLIS: ela só sai de ${ROTULO_STATUS[atual]} ao ser recebida.`;
  }
  return null;
}
