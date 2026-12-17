import { useCallback, useEffect, useState } from 'react';
import { buscarAlcadaDoUsuario, SEM_ALCADA, type AlcadaEfetiva } from '../../usuarios';

export type ApprovalConfig = Pick<AlcadaEfetiva, 'approvalLevel' | 'maxAmount' | 'canApprove'>;

// Alçada do usuário logado para aprovar cotações. O limite efetivo vem da regra de
// Usuários (calcularLimiteEfetivo): sem linha de alçada, não aprova.
export const useMyApprovalLimit = (userId: string | undefined) => {
  const [userApprovalConfig, setUserApprovalConfig] = useState<ApprovalConfig | null>(null);

  const fetchUserApprovalLimit = useCallback(async () => {
    if (!userId) {
      setUserApprovalConfig(null);
      return;
    }

    try {
      const { approvalLevel, maxAmount, canApprove } = await buscarAlcadaDoUsuario(userId);
      setUserApprovalConfig({ approvalLevel, maxAmount, canApprove });
    } catch (err) {
      console.error('Error fetching approval limits:', err);
      setUserApprovalConfig(SEM_ALCADA);
    }
  }, [userId]);

  useEffect(() => {
    fetchUserApprovalLimit();
  }, [fetchUserApprovalLimit]);

  return { userApprovalConfig, refreshApprovalConfig: fetchUserApprovalLimit };
};
