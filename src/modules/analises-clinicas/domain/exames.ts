// Regras puras do catálogo de exames ativos (ac_exames), compartilhadas por
// RecoletasPage, CulturasPage e PainelColetasPage.

export interface ExameAtivo {
  id: string;
  nome: string;
  mnemonico: string | null;
  material: string | null;
  is_cultura: boolean;
}

// Normaliza texto para busca acento-insensível e sem caixa.
export const normalizarBusca = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const filtrarExamesDeCultura = <T extends { is_cultura: boolean }>(
  exames: readonly T[],
): T[] => exames.filter((e) => e.is_cultura);

export interface OpcoesFiltroExames {
  excluirIds?: ReadonlySet<string>;
  limite?: number;
}

export const filtrarExamesPorTermo = <
  T extends Pick<ExameAtivo, 'id' | 'nome' | 'mnemonico'>,
>(
  exames: readonly T[],
  busca: string,
  opcoes: OpcoesFiltroExames = {},
): T[] => {
  const q = normalizarBusca(busca);
  if (!q) return [];
  const { excluirIds, limite = 20 } = opcoes;
  return exames
    .filter((e) => !excluirIds?.has(e.id))
    .filter(
      (e) =>
        normalizarBusca(e.nome).includes(q) ||
        (e.mnemonico ? normalizarBusca(e.mnemonico).includes(q) : false),
    )
    .slice(0, limite);
};
