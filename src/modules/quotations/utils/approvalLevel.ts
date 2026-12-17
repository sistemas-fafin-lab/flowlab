import { APPROVAL_THRESHOLDS, ApprovalLevel } from '../types';

// Nível de alçada exigido pelo valor da cotação.
export const getRequiredApprovalLevel = (amount: number): ApprovalLevel => {
  for (const threshold of APPROVAL_THRESHOLDS) {
    if (amount <= threshold.maxAmount) {
      return threshold.level;
    }
  }
  return 'level_4';
};
