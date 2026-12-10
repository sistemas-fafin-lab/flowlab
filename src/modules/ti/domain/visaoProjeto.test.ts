import { describe, expect, it } from 'vitest';
import { montarRegistroVisao } from './visaoProjeto';

describe('montarRegistroVisao', () => {
  it('apara espaços, separa uma linha por item descartando vazias e converte licenças para número', () => {
    const registro = montarRegistroVisao({
      projectId: 'proj-1',
      mission: '  Modernizar o atendimento  ',
      vision: '  Referência regional até 2027  ',
      inScopeText: '  Autenticação \n\n  Dashboard  \r\n   \nAPI REST',
      outOfScopeText: ' Mobile App \n  \n Integração SAP ',
      vps: '  AWS EC2  ',
      os: '  Ubuntu 24.04  ',
      automation: '  Docker + CI/CD  ',
      licenses: '12',
      collaboratorsText: '  Ana Silva \n\n Carlos Mendes  ',
    });

    expect(registro).toEqual({
      project_id: 'proj-1',
      mission: 'Modernizar o atendimento',
      vision: 'Referência regional até 2027',
      in_scope: ['Autenticação', 'Dashboard', 'API REST'],
      out_of_scope: ['Mobile App', 'Integração SAP'],
      infra_details: {
        vps: 'AWS EC2',
        os: 'Ubuntu 24.04',
        automation: 'Docker + CI/CD',
      },
      team_details: {
        licenses_allocated: 12,
        collaborators: ['Ana Silva', 'Carlos Mendes'],
      },
    });
  });

  it('trata listas vazias e licenças inválidas ou ausentes como zero', () => {
    const registro = montarRegistroVisao({
      projectId: 'proj-2',
      mission: 'Missão',
      vision: 'Visão',
      inScopeText: '   \n  ',
      outOfScopeText: '',
      vps: '',
      os: '',
      automation: '',
      licenses: 'abc',
      collaboratorsText: '',
    });

    expect(registro.in_scope).toEqual([]);
    expect(registro.out_of_scope).toEqual([]);
    expect(registro.team_details).toEqual({
      licenses_allocated: 0,
      collaborators: [],
    });
  });

  it('aceita licenças numéricas diretamente', () => {
    const registro = montarRegistroVisao({
      projectId: 'proj-3',
      mission: 'M',
      vision: 'V',
      inScopeText: '',
      outOfScopeText: '',
      vps: '',
      os: '',
      automation: '',
      licenses: 5,
      collaboratorsText: '',
    });

    expect(registro.team_details.licenses_allocated).toBe(5);
  });
});
