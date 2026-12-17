import { describe, expect, it } from 'vitest';
import type { DocumentoCheckin } from '../types';
import {
  agendamentosApoioPendentes,
  filtrarAgendamentosPorNome,
  importavel,
  preSelecionarPedidosMedicos,
} from './apoioImportacao';

const doc = (override: Partial<DocumentoCheckin> = {}): DocumentoCheckin => ({
  id: 'doc-1',
  tipo: 'pedido_medico',
  nomeArquivo: 'pedido.jpg',
  mimeType: 'image/jpeg',
  tamanhoBytes: 1024,
  criadoEm: '2026-12-10T09:00:00.000Z',
  url: 'https://example.com/signed',
  expiraEm: '2026-12-10T09:15:00.000Z',
  ...override,
});

describe('importavel', () => {
  it('aceita imagens e PDFs', () => {
    expect(importavel(doc({ mimeType: 'image/jpeg' }))).toBe(true);
    expect(importavel(doc({ mimeType: 'image/png' }))).toBe(true);
    expect(importavel(doc({ mimeType: 'application/pdf' }))).toBe(true);
  });

  it('recusa outros formatos', () => {
    expect(importavel(doc({ mimeType: 'application/msword' }))).toBe(false);
    expect(importavel(doc({ mimeType: 'text/plain' }))).toBe(false);
  });
});

describe('preSelecionarPedidosMedicos', () => {
  const docs = [
    doc({ id: 'd1', tipo: 'identidade', mimeType: 'image/jpeg' }),
    doc({ id: 'd2', tipo: 'pedido_medico', mimeType: 'image/png' }),
    doc({ id: 'd3', tipo: 'pedido_medico', mimeType: 'text/plain' }),
    doc({ id: 'd4', tipo: 'pedido_medico', mimeType: 'application/pdf' }),
    doc({ id: 'd5', tipo: 'pedido_medico', mimeType: 'image/jpeg' }),
  ];

  it('seleciona apenas pedidos médicos importáveis respeitando o limite de vagas', () => {
    expect(preSelecionarPedidosMedicos(docs, 2)).toEqual(['d2', 'd4']);
    expect(preSelecionarPedidosMedicos(docs, 10)).toEqual(['d2', 'd4', 'd5']);
  });

  it('devolve lista vazia quando não há vagas disponíveis', () => {
    expect(preSelecionarPedidosMedicos(docs, 0)).toEqual([]);
    expect(preSelecionarPedidosMedicos(docs, -1)).toEqual([]);
  });
});

describe('filtrarAgendamentosPorNome', () => {
  const lista = [
    { id: '1', paciente_nome: 'José Antônio' },
    { id: '2', paciente_nome: 'Maria Clara' },
  ];

  it('devolve todos quando a busca está vazia', () => {
    expect(filtrarAgendamentosPorNome(lista, '   ')).toEqual(lista);
  });

  it('filtra ignorando acentos e caixa', () => {
    expect(filtrarAgendamentosPorNome(lista, 'jose antonio').map((a) => a.id)).toEqual(['1']);
    expect(filtrarAgendamentosPorNome(lista, 'CLARA').map((a) => a.id)).toEqual(['2']);
  });
});

describe('agendamentosApoioPendentes', () => {
  it('mantém apenas agendamentos ainda não enfileirados ou com falha/sem documento', () => {
    const lista = [
      { id: '1', apoio_status: null },
      { id: '2', apoio_status: 'pendente' },
      { id: '3', apoio_status: 'sem_documento' },
      { id: '4', apoio_status: 'erro' },
      { id: '5', apoio_status: 'enfileirado' },
      { id: '6', apoio_status: 'ignorado' },
    ];
    expect(agendamentosApoioPendentes(lista).map((a) => a.id)).toEqual(['1', '2', '3', '4']);
  });
});
