// ─── Atribuição de chamados de TI ────────────────────────────────────────────
// Regras do botão "Atribuir" da lista de Solicitações de TI, sem tela nem banco.
// it_requests.assigned_to é um array de user_profiles.id (vários responsáveis, como no
// Kanban). A equipe de TI é quem tem department = 'TI' em user_profiles, a mesma regra
// do drawer e do filtro do Kanban.

export interface PessoaTI {
  id: string;
  name: string;
}

export interface OpcaoResponsavel {
  value: string;
  label: string;
}

export type StatusChamado = 'pending' | 'in_progress' | 'resolved' | 'cancelled';

export interface MudancaAtribuicao {
  adicionados: string[];
  removidos: string[];
  /** Só vem quando a atribuição também muda o status do chamado. */
  novoStatus?: StatusChamado;
}

/**
 * O que muda ao trocar a lista de responsáveis de `atuais` para `novos`.
 *
 * Quem se coloca como responsável de um chamado pendente começa a atendê-lo: o status vai
 * para "Em andamento", como o antigo "Assumir" fazia. Atribuir a outra pessoa não mexe no
 * status (ela é quem começa), e chamado resolvido ou cancelado nunca muda de status por
 * aqui: reabri-lo apagaria a resolução (trigger it_requests_exigir_resolucao).
 */
export function calcularAtribuicao(
  atuais: readonly string[],
  novos: readonly string[],
  statusAtual: StatusChamado,
  meuId: string,
): MudancaAtribuicao {
  const adicionados = novos.filter((id) => !atuais.includes(id));
  const removidos = atuais.filter((id) => !novos.includes(id));
  const mudanca: MudancaAtribuicao = { adicionados, removidos };
  if (statusAtual === 'pending' && adicionados.includes(meuId)) mudanca.novoStatus = 'in_progress';
  return mudanca;
}

/**
 * Pessoas que aparecem na lista de um chamado: a equipe de TI e, além dela, quem está
 * logado (um gestor de TI de outro departamento também pode assumir) e quem já é
 * responsável (para poder tirar). Quem está logado vai primeiro, marcado "(você)".
 */
export function opcoesResponsavel(params: {
  equipe: readonly PessoaTI[];
  meuId: string;
  meuNome: string;
  /** user_profiles.id → nome, de todos os usuários (resolve responsáveis de fora da equipe). */
  nomes: Readonly<Record<string, string>>;
  atribuidos: readonly string[];
}): OpcaoResponsavel[] {
  const { equipe, meuId, meuNome, nomes, atribuidos } = params;
  const porId = new Map<string, string>();
  for (const p of equipe) porId.set(p.id, p.name);
  if (meuId && !porId.has(meuId)) porId.set(meuId, meuNome || nomes[meuId] || 'Você');
  for (const id of atribuidos) if (!porId.has(id)) porId.set(id, nomes[id] ?? 'Usuário removido');

  const opcoes = [...porId.entries()]
    .map(([value, nome]) => ({ value, label: value === meuId ? `${nome} (você)` : nome }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  const euIndice = opcoes.findIndex((o) => o.value === meuId);
  if (euIndice > 0) opcoes.unshift(...opcoes.splice(euIndice, 1));
  return opcoes;
}
