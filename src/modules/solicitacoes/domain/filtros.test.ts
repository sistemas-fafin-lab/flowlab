import { describe, expect, it } from 'vitest';
import type { Request } from '../../../types';
import type { RequestViewer } from './acoes';
import {
  alternarCardDeStatus,
  contarPorStatus,
  escolherStatusNoMenu,
  filtrarPorStatus,
  filtrarSemStatus,
  mostraFiltroAguardando,
  quantasAguardamMinhaAprovacao,
  SEM_FILTROS,
  SEM_FILTRO_DE_STATUS,
  type FiltroDeStatus,
  type FiltrosDaLista,
} from './filtros';

const solicitacao = (r: Partial<Request> = {}): Request => ({
  id: 'REQ1',
  type: 'SM',
  items: [{ id: 'i1', productId: 'p1', productName: 'Luva nitrílica', quantity: 2, category: 'general' }],
  reason: 'Reposição da bancada',
  requestedBy: 'Ana Souza',
  requestDate: '2026-12-10',
  status: 'pending',
  priority: 'standard',
  department: 'Faturamento',
  ...r,
});

const compras: RequestViewer = { userId: 'u-compras', department: 'Estoque', canApproveRequests: true };
const filtros = (f: Partial<FiltrosDaLista>): FiltrosDaLista => ({ ...SEM_FILTROS, ...f });
const ids = (lista: Request[]) => lista.map(r => r.id);

describe('filtrarSemStatus', () => {
  it('a pesquisa acha pelo produto, sem diferenciar maiúsculas', () => {
    const lista = [
      solicitacao({ id: 'REQ1' }),
      solicitacao({ id: 'REQ2', items: [{ id: 'i2', productId: 'p2', productName: 'Papel A4', quantity: 1, category: 'general' }] }),
    ];
    expect(ids(filtrarSemStatus(lista, filtros({ pesquisa: 'LUVA' }), compras))).toEqual(['REQ1']);
  });

  it('a pesquisa também acha pelo id e por quem pediu', () => {
    const lista = [solicitacao({ id: 'REQ681' }), solicitacao({ id: 'REQ2', requestedBy: 'Bruno Lima' })];
    expect(ids(filtrarSemStatus(lista, filtros({ pesquisa: 'req681' }), compras))).toEqual(['REQ681']);
    expect(ids(filtrarSemStatus(lista, filtros({ pesquisa: 'bruno' }), compras))).toEqual(['REQ2']);
  });

  it('um item sem nome não quebra a pesquisa: é ignorado e os outros campos e itens valem (issue 30)', () => {
    const semNome = { id: 'i1', productId: null, productName: null as unknown as string, quantity: 1, category: 'x' };
    const luva = { id: 'i2', productId: 'p1', productName: 'Luva nitrílica', quantity: 2, category: 'general' };
    const lista = [
      solicitacao({ id: 'REQ1', items: [semNome] }),
      solicitacao({ id: 'REQ2', items: [semNome, luva] }),
    ];
    expect(ids(filtrarSemStatus(lista, filtros({ pesquisa: 'luva' }), compras))).toEqual(['REQ2']);
    expect(ids(filtrarSemStatus(lista, filtros({ pesquisa: 'req1' }), compras))).toEqual(['REQ1']);
  });

  it('o período de datas inclui os dois extremos e ignora a hora', () => {
    const lista = [
      solicitacao({ id: 'ANTES', requestDate: '2026-12-04' }),
      solicitacao({ id: 'INICIO', requestDate: '2026-12-05T08:00:00' }),
      solicitacao({ id: 'FIM', requestDate: '2026-12-10' }),
      solicitacao({ id: 'DEPOIS', requestDate: '2026-12-11' }),
    ];
    expect(ids(filtrarSemStatus(lista, filtros({ dataDe: '2026-12-05', dataAte: '2026-12-10' }), compras)))
      .toEqual(['INICIO', 'FIM']);
  });

  it('filtra por tipo e departamento', () => {
    const lista = [
      solicitacao({ id: 'SM-FAT' }),
      solicitacao({ id: 'SC-FAT', type: 'SC' }),
      solicitacao({ id: 'SM-RH', department: 'RH' }),
    ];
    expect(ids(filtrarSemStatus(lista, filtros({ tipo: 'SC' }), compras))).toEqual(['SC-FAT']);
    expect(ids(filtrarSemStatus(lista, filtros({ departamento: 'RH' }), compras))).toEqual(['SM-RH']);
  });

  it('quem não aprova só vê o próprio departamento e as SCs em que é o aprovador', () => {
    const colaborador: RequestViewer = { userId: 'u-ana', department: 'Faturamento', canApproveRequests: false };
    const lista = [
      solicitacao({ id: 'DO-SETOR' }),
      solicitacao({ id: 'DE-OUTRO', department: 'RH' }),
      solicitacao({ id: 'SC-QUE-APROVA', type: 'SC', department: 'RH', approverId: 'u-ana' }),
    ];
    expect(ids(filtrarSemStatus(lista, SEM_FILTROS, colaborador))).toEqual(['DO-SETOR', 'SC-QUE-APROVA']);
  });

  it('"aguardando minha aprovação" deixa só as que a pessoa decide agora', () => {
    const lista = [
      solicitacao({ id: 'SM-PENDENTE' }),
      solicitacao({ id: 'SM-APROVADA', status: 'approved' }),
      solicitacao({ id: 'SC-DE-OUTRO-APROVADOR', type: 'SC', approverId: 'u-outro' }),
    ];
    expect(ids(filtrarSemStatus(lista, filtros({ aguardandoMinhaAprovacao: true }), compras))).toEqual(['SM-PENDENTE']);
  });
});

describe('filtro de status', () => {
  const lista = [
    solicitacao({ id: 'P', status: 'pending' }),
    solicitacao({ id: 'A', status: 'approved' }),
    solicitacao({ id: 'C', status: 'completed' }),
  ];
  const comCards = (...cards: string[]): FiltroDeStatus => ({ menu: 'all', cards: new Set(cards) });

  it('sem filtro, mostra todas', () => {
    expect(ids(filtrarPorStatus(lista, SEM_FILTRO_DE_STATUS))).toEqual(['P', 'A', 'C']);
  });

  it('o menu filtra por um status', () => {
    expect(ids(filtrarPorStatus(lista, escolherStatusNoMenu('approved')))).toEqual(['A']);
  });

  it('os cards somam status', () => {
    expect(ids(filtrarPorStatus(lista, comCards('pending', 'completed')))).toEqual(['P', 'C']);
  });

  it('ligar um card zera o menu, para os cards valerem', () => {
    const depois = alternarCardDeStatus(escolherStatusNoMenu('approved'), 'pending');
    expect(depois.menu).toBe('all');
    expect([...depois.cards]).toEqual(['pending']);
  });

  it('desligar o último card volta a não filtrar e mantém o menu como estava', () => {
    const depois = alternarCardDeStatus(comCards('pending'), 'pending');
    expect(depois.cards.size).toBe(0);
    expect(ids(filtrarPorStatus(lista, depois))).toEqual(['P', 'A', 'C']);
  });

  it('escolher no menu desliga os cards', () => {
    expect(escolherStatusNoMenu('completed')).toEqual({ menu: 'completed', cards: new Set() });
  });

  it('a contagem por status', () => {
    expect(contarPorStatus(lista, 'approved')).toBe(1);
    expect(contarPorStatus(lista, 'rejected')).toBe(0);
  });
});

describe('aguardando minha aprovação', () => {
  const aprovador: RequestViewer = { userId: 'u-chefe', department: 'RH', canApproveRequests: false };
  const colaborador: RequestViewer = { userId: 'u-ana', department: 'Faturamento', canApproveRequests: false };
  const lista = [
    solicitacao({ id: 'SC-DO-CHEFE', type: 'SC', approverId: 'u-chefe' }),
    solicitacao({ id: 'SC-DO-CHEFE-APROVADA', type: 'SC', approverId: 'u-chefe', status: 'approved' }),
    solicitacao({ id: 'SM' }),
  ];

  it('conta as que a pessoa pode decidir agora', () => {
    expect(quantasAguardamMinhaAprovacao(lista, aprovador)).toBe(1);
    expect(quantasAguardamMinhaAprovacao(lista, compras)).toBe(1);
  });

  it('o botão aparece para quem aprova solicitações e para o aprovador de alguma SC', () => {
    expect(mostraFiltroAguardando(lista, compras, false)).toBe(true);
    expect(mostraFiltroAguardando(lista, aprovador, false)).toBe(true);
  });

  it('o botão não aparece para quem não decide nada, a não ser que tenha vindo ligado pelo link', () => {
    expect(mostraFiltroAguardando(lista, colaborador, false)).toBe(false);
    expect(mostraFiltroAguardando(lista, colaborador, true)).toBe(true);
  });
});
