// Filtros da gestão de Solicitações: o que aparece na lista, os cards e o menu de
// status, e o "Aguardando minha aprovação". Regras tiradas da tela sem mudança.

import type { Request } from '../../../types';
import { canSeeRequest, isApproverOf, requestActions, type RequestViewer } from './acoes';

/** Os filtros de "Filtros e Pesquisa", menos o status. 'all' = sem filtro. */
export interface FiltrosDaLista {
  tipo: string;
  departamento: string;
  /** YYYY-MM-DD; vazio = sem limite. */
  dataDe: string;
  dataAte: string;
  pesquisa: string;
  aguardandoMinhaAprovacao: boolean;
}

export const SEM_FILTROS: FiltrosDaLista = {
  tipo: 'all',
  departamento: 'all',
  dataDe: '',
  dataAte: '',
  pesquisa: '',
  aguardandoMinhaAprovacao: false,
};

/**
 * Pesquisa no id, solicitante, justificativa, departamento, aprovado por, fornecedor e nome
 * dos produtos. Item sem nome (formato antigo, `name` em vez de `productName`) é ignorado
 * em vez de derrubar a tela (issue 30).
 */
function casaComPesquisa(request: Request, pesquisa: string): boolean {
  const termo = pesquisa.toLowerCase();
  return !pesquisa || (
    request.id.toLowerCase().includes(termo) ||
    request.requestedBy.toLowerCase().includes(termo) ||
    request.reason.toLowerCase().includes(termo) ||
    (!!request.department && request.department.toLowerCase().includes(termo)) ||
    (!!request.approvedBy && request.approvedBy.toLowerCase().includes(termo)) ||
    (!!request.supplierName && request.supplierName.toLowerCase().includes(termo)) ||
    request.items.some(item => (item.productName ?? '').toLowerCase().includes(termo))
  );
}

/**
 * As solicitações que passam pelos filtros e pelo acesso de quem olha, sem o status.
 * Os cards de status contam sobre esta base, para refletirem os demais filtros.
 */
export function filtrarSemStatus(requests: Request[], filtros: FiltrosDaLista, viewer: RequestViewer): Request[] {
  return requests.filter(request => {
    const dia = request.requestDate?.slice(0, 10) ?? '';
    return (filtros.tipo === 'all' || request.type === filtros.tipo)
      && (filtros.departamento === 'all' || request.department === filtros.departamento)
      && (!filtros.dataDe || dia >= filtros.dataDe)
      && (!filtros.dataAte || dia <= filtros.dataAte)
      && casaComPesquisa(request, filtros.pesquisa)
      && canSeeRequest(request, viewer)
      && (!filtros.aguardandoMinhaAprovacao || requestActions(request, viewer).canDecide);
  });
}

/**
 * O status escolhido no menu ('all' = todos) e os cards de status ligados. Os cards têm
 * precedência: com algum ligado, o menu não vale.
 */
export interface FiltroDeStatus {
  menu: string;
  cards: ReadonlySet<string>;
}

export const SEM_FILTRO_DE_STATUS: FiltroDeStatus = { menu: 'all', cards: new Set() };

export function filtrarPorStatus(requests: Request[], { menu, cards }: FiltroDeStatus): Request[] {
  return requests.filter(request =>
    cards.size > 0 ? cards.has(request.status) : (menu === 'all' || request.status === menu),
  );
}

/** Liga ou desliga um card. Com algum card ligado, o menu volta para 'all'. */
export function alternarCardDeStatus(filtro: FiltroDeStatus, status: string): FiltroDeStatus {
  const cards = new Set(filtro.cards);
  if (cards.has(status)) cards.delete(status);
  else cards.add(status);
  return { menu: cards.size > 0 ? 'all' : filtro.menu, cards };
}

/** Escolher no menu desliga os cards; senão, por terem precedência, a escolha não teria efeito. */
export function escolherStatusNoMenu(status: string): FiltroDeStatus {
  return { menu: status, cards: new Set() };
}

export function contarPorStatus(requests: Request[], status: string): number {
  return requests.filter(r => r.status === status).length;
}

/** Quantas solicitações a pessoa vê e pode decidir agora (o número no botão). */
export function quantasAguardamMinhaAprovacao(requests: Request[], viewer: RequestViewer): number {
  return requests.filter(r => canSeeRequest(r, viewer) && requestActions(r, viewer).canDecide).length;
}

/**
 * O botão "Aguardando minha aprovação" aparece para quem decide alguma coisa (quem aprova
 * solicitações ou o aprovador de alguma SC) e sempre que já está ligado (veio pelo link do e-mail).
 */
export function mostraFiltroAguardando(requests: Request[], viewer: RequestViewer, ligado: boolean): boolean {
  return viewer.canApproveRequests || ligado || requests.some(r => isApproverOf(r, viewer.userId));
}
