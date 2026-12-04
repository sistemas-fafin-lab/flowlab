import React from 'react';
import type { EstadoDestino } from '../utils/acessosUsuario';
import { DetalheSistema, SeloSistema } from './NewUserSeloSistema';

// Cartão "Criar conta no Flow" do modal Novo Usuário (NewUserForm). Só apresentação. Desmarcado (ou travado porque a
// pessoa já tem conta), o modal cria só o apLIS e/ou o LabPoints, sem conta nova no Flow: aí setor e cargo não valem
// e o cartão guarda só o aviso. O que fica dentro (setor, cargo) vem como `children`.

interface Props {
  ativo: boolean;
  onAtivo: (v: boolean) => void;
  /** Resultado da busca "já existe no Flow?"; `bloqueado` trava e desmarca. */
  estado: EstadoDestino | null;
  /** Cadastro em andamento: trava o cartão. */
  travado: boolean;
  children: React.ReactNode;
}

const NewUserFlowSection: React.FC<Props> = ({ ativo, onAtivo, estado, travado, children }) => {
  const bloqueado = Boolean(estado?.bloqueado);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-gray-700 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <label className={`flex items-center gap-2.5 ${bloqueado ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={ativo}
            disabled={travado || bloqueado}
            onChange={(e) => onAtivo(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-sm font-medium text-slate-800 dark:text-gray-100">Criar conta no Flow</span>
        </label>
        <SeloSistema estado={estado} />
      </div>
      <DetalheSistema estado={estado} />

      {ativo && <div className="mt-3 space-y-4">{children}</div>}
    </div>
  );
};

export default NewUserFlowSection;
