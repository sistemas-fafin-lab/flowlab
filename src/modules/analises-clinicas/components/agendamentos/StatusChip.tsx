import React from 'react';
import type { AcAgendamentoStatus } from '../../types';
import { statusCfg } from './compartilhado';

const StatusChip: React.FC<{ status: AcAgendamentoStatus }> = ({ status }) => {
  const cfg = statusCfg(status);
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${cfg.chip}`}
    >
      <Icon className="w-3.5 h-3.5" />
      {cfg.label}
    </span>
  );
};

export default StatusChip;
