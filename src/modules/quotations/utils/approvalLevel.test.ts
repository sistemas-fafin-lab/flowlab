import { describe, expect, it } from 'vitest';
import { getRequiredApprovalLevel } from './approvalLevel';

describe('getRequiredApprovalLevel', () => {
  it('cada limite de nível ainda pertence ao próprio nível', () => {
    expect(getRequiredApprovalLevel(0)).toBe('level_1');
    expect(getRequiredApprovalLevel(5000)).toBe('level_1');
    expect(getRequiredApprovalLevel(25000)).toBe('level_2');
    expect(getRequiredApprovalLevel(100000)).toBe('level_3');
  });

  it('um centavo acima do limite já pede o nível seguinte', () => {
    expect(getRequiredApprovalLevel(5000.01)).toBe('level_2');
    expect(getRequiredApprovalLevel(25000.01)).toBe('level_3');
    expect(getRequiredApprovalLevel(100000.01)).toBe('level_4');
  });
});
