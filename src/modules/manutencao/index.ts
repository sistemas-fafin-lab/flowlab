// Manutenção: regras puras e chaves do react-query das solicitações de manutenção. O hook
// (src/hooks/useMaintenanceRequest.ts) e a tela (src/components/MaintenanceRequest) seguem
// fora do módulo.

export const chavesManutencao = {
  solicitacoes: ['manutencao', 'solicitacoes'] as const,
};

export {
  mapMaintenanceInventoryItemRow,
  mapMaintenanceRequestRow,
  montarPatchStatusManutencao,
  type DadosDaTrocaDeStatus,
  type LinhaItemDeManutencao,
  type LinhaManutencao,
} from './domain/manutencao';
