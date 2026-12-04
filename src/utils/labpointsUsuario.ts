// src/utils/labpointsUsuario.ts
// Tipos e helpers da criação da conta do LabPoints junto com a do Flow (modal "Novo Usuário").
// Os tipos espelham o que `POST /api/users/create` devolve (api/_lib/labpoints/cliente.ts).

export interface SetorLabpoints {
  slug: string;
  label: string;
}

export type StatusLabpoints =
  | 'criado'
  | 'ja_existe'
  | 'setor_invalido'
  | 'recusado'
  | 'indisponivel'
  | 'incerto'
  | 'nao_configurado';

export interface ResultadoLabpoints {
  status: StatusLabpoints;
  mensagem: string;
}

/** Aviso que o servidor põe quando o Flow foi criado e o LabPoints não; some quando o LabPoints é refeito com sucesso. */
export const AVISO_LABPOINTS_PENDENTE = 'A conta do Flow foi criada, mas a do LabPoints não';

/**
 * O que dá para tentar de novo. Repetir nunca duplica nem sobrescreve: se a conta já existir no
 * LabPoints o servidor recusa com `ja_existe` sem mexer na senha de lá. Só `ja_existe` não tem o
 * que repetir (a conta já está lá; ajuste pelo Admin do LabPoints).
 */
export const podeRepetirLabpoints = (r: ResultadoLabpoints): boolean => r.status !== 'criado' && r.status !== 'ja_existe';

export const TEXTO_CRIADO_NO_LABPOINTS = 'Conta criada também no LabPoints, com a mesma senha temporária.';

/** Quando o LabPoints foi refeito depois (modo `somente_labpoints`): a senha é outra e vai num e-mail separado. */
export const TEXTO_CRIADO_NO_LABPOINTS_DEPOIS = 'Conta criada no LabPoints. Uma nova senha temporária foi enviada por e-mail.';

/** "Área técnica" -> "area_tecnica"; "Copa/Limpeza" -> "copa_limpeza". Mesmo formato dos slugs do LabPoints. */
export function slugSetor(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Sugere o setor do LabPoints a partir do setor escolhido no Flow, só quando casa com um setor que
 * existe lá (pelo slug ou pelo rótulo). Devolve '' quando não casa: a pessoa escolhe. Nunca inventa.
 */
export function sugerirSetorLabpoints(setorFlow: string, setores: SetorLabpoints[]): string {
  const slug = slugSetor(setorFlow);
  if (!slug) return '';
  return setores.find((s) => s.slug === slug || slugSetor(s.label) === slug)?.slug ?? '';
}
