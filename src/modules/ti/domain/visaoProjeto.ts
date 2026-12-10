// Montagem pura do registro de visão estratégica (`it_project_visions`) a partir
// dos campos do formulário do Mapa Mental.

export interface FormularioVisaoProjeto {
  projectId: string;
  mission: string;
  vision: string;
  inScopeText: string;
  outOfScopeText: string;
  vps: string;
  os: string;
  automation: string;
  licenses: number | string;
  collaboratorsText: string;
}

export interface DadosVisaoProjeto {
  project_id: string;
  mission: string;
  vision: string;
  in_scope: string[];
  out_of_scope: string[];
  infra_details: {
    vps: string;
    os: string;
    automation: string;
  };
  team_details: {
    licenses_allocated: number;
    collaborators: string[];
  };
}

function quebrarLinhas(texto: string): string[] {
  return texto
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter(Boolean);
}

/** Converte o formulário do Mapa Mental no payload pronto para insert/update em `it_project_visions`. */
export function montarRegistroVisao(entrada: FormularioVisaoProjeto): DadosVisaoProjeto {
  const licencasNumero = Number(entrada.licenses);

  return {
    project_id: entrada.projectId,
    mission: entrada.mission.trim(),
    vision: entrada.vision.trim(),
    in_scope: quebrarLinhas(entrada.inScopeText),
    out_of_scope: quebrarLinhas(entrada.outOfScopeText),
    infra_details: {
      vps: entrada.vps.trim(),
      os: entrada.os.trim(),
      automation: entrada.automation.trim(),
    },
    team_details: {
      licenses_allocated: Number.isFinite(licencasNumero) ? licencasNumero : 0,
      collaborators: quebrarLinhas(entrada.collaboratorsText),
    },
  };
}
