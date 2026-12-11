import { describe, expect, it } from 'vitest';
import {
  mapMaintenanceInventoryItemRow,
  mapMaintenanceRequestRow,
  montarPatchStatusManutencao,
  type LinhaManutencao,
} from './manutencao';

const AGORA = '2026-12-11T10:00:00.000Z';

const linha: LinhaManutencao = {
  id: 'm1',
  codigo: 'MNT-001',
  requester_id: 'u1',
  requester_name: 'Ana',
  requester_email: 'ana@exemplo.com',
  department: 'Recepção',
  local_ocorrencia: 'Sala 2',
  descricao: 'Lâmpada queimada',
  impacto_operacional: 'Baixo',
  data_identificacao: '2026-12-10T00:00:00.000Z',
  prioridade: 'common',
  status: 'in_progress',
  images: ['https://x/1.png'],
  assigned_to: 'Bruno',
  assigned_at: '2026-12-10T12:00:00.000Z',
  completed_at: null,
  completion_notes: null,
  cancelled_at: null,
  cancellation_reason: null,
  created_at: '2026-12-10T09:00:00.000Z',
  updated_at: '2026-12-10T12:00:00.000Z',
};

describe('mapMaintenanceRequestRow', () => {
  it('converte a linha de maintenance_requests', () => {
    expect(mapMaintenanceRequestRow(linha)).toEqual({
      id: 'm1',
      codigo: 'MNT-001',
      requesterId: 'u1',
      requesterName: 'Ana',
      requesterEmail: 'ana@exemplo.com',
      department: 'Recepção',
      localOcorrencia: 'Sala 2',
      descricao: 'Lâmpada queimada',
      impactoOperacional: 'Baixo',
      dataIdentificacao: '2026-12-10T00:00:00.000Z',
      prioridade: 'common',
      status: 'in_progress',
      images: ['https://x/1.png'],
      assignedTo: 'Bruno',
      assignedAt: '2026-12-10T12:00:00.000Z',
      completedAt: null,
      completionNotes: null,
      cancelledAt: null,
      cancellationReason: null,
      createdAt: '2026-12-10T09:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
    });
  });

  it('sem imagens devolve lista vazia', () => {
    expect(mapMaintenanceRequestRow({ ...linha, images: null }).images).toEqual([]);
  });
});

describe('mapMaintenanceInventoryItemRow', () => {
  it('converte a linha de maintenance_inventory_items', () => {
    expect(
      mapMaintenanceInventoryItemRow({
        id: 'i1',
        maintenance_request_id: 'm1',
        product_id: 'p1',
        product_name: 'Lâmpada',
        movement_id: 'mov1',
        quantity: 2,
        created_at: '2026-12-10T13:00:00.000Z',
      }),
    ).toEqual({
      id: 'i1',
      maintenanceRequestId: 'm1',
      productId: 'p1',
      productName: 'Lâmpada',
      movementId: 'mov1',
      quantity: 2,
      createdAt: '2026-12-10T13:00:00.000Z',
    });
  });
});

describe('montarPatchStatusManutencao', () => {
  it('em andamento com responsável grava quem assumiu e quando', () => {
    expect(montarPatchStatusManutencao('in_progress', { assignedTo: 'Bruno' }, AGORA)).toEqual({
      status: 'in_progress',
      assigned_to: 'Bruno',
      assigned_at: AGORA,
    });
  });

  it('em andamento sem responsável grava só o status', () => {
    expect(montarPatchStatusManutencao('in_progress', undefined, AGORA)).toEqual({ status: 'in_progress' });
  });

  it('concluída grava quando e as notas, se houver', () => {
    expect(montarPatchStatusManutencao('completed', { completionNotes: 'Trocada' }, AGORA)).toEqual({
      status: 'completed',
      completed_at: AGORA,
      completion_notes: 'Trocada',
    });
    expect(montarPatchStatusManutencao('completed', {}, AGORA)).toEqual({ status: 'completed', completed_at: AGORA });
  });

  it('cancelada grava quando e o motivo, se houver', () => {
    expect(montarPatchStatusManutencao('cancelled', { cancellationReason: 'Duplicada' }, AGORA)).toEqual({
      status: 'cancelled',
      cancelled_at: AGORA,
      cancellation_reason: 'Duplicada',
    });
    expect(montarPatchStatusManutencao('cancelled', undefined, AGORA)).toEqual({ status: 'cancelled', cancelled_at: AGORA });
  });

  it('dados de outro status são ignorados', () => {
    expect(
      montarPatchStatusManutencao('pending', { assignedTo: 'Bruno', completionNotes: 'x', cancellationReason: 'y' }, AGORA),
    ).toEqual({ status: 'pending' });
  });
});
