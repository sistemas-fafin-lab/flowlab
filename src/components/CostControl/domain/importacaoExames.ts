// Planejamento da importação de exames do Controle de Custos: decide, linha a
// linha, se a planilha cria um exame novo, atualiza um existente (mesmo
// CODIGO + mesmo TUSS) ou é ignorada. Função pura, testada sem React nem
// Supabase (mesmo padrão de importacaoFontesPagadoras.ts).

import type { Exam } from '../../../hooks/useCostControl';
import { parseValorImportacao } from './importacaoFontesPagadoras';

/** Células da planilha, como vieram (mesmas colunas do export). */
export interface LinhaBrutaExame {
  codigo: unknown;
  tuss: unknown;
  nome: unknown;
  local: unknown;
  custoDireto: unknown;
  custoIndireto: unknown;
}

/** Campos que a planilha pode alterar num exame existente. O resto (vínculo
 *  apLIS, uso interno, itens de custo indireto) não vem na planilha. */
export type CamposImportaveisExame = Pick<Exam, 'name' | 'location' | 'direct' | 'indirect'>;

export interface ExameNovo {
  row: number;
  data: Omit<Exam, 'id'>;
}

export interface ExameAtualizado {
  row: number;
  id: string;
  mudancas: Partial<CamposImportaveisExame>;
}

export interface PlanoImportacaoExames {
  novos: ExameNovo[];
  atualizados: ExameAtualizado[];
  semMudanca: { row: number; id: string }[];
  ignorados: { row: number; motivo: string }[];
}

const texto = (v: unknown): string => String(v ?? '').trim();

type CelulaCusto = { tipo: 'vazia' } | { tipo: 'valor'; valor: number } | { tipo: 'invalida' };

/** Célula de custo vazia é "não informado", não 0; texto que não é número
 *  ("n/d") é inválido — parseValorImportacao sozinho o transformaria em 0. */
function lerCusto(v: unknown): CelulaCusto {
  if (typeof v === 'number') return Number.isFinite(v) ? { tipo: 'valor', valor: v } : { tipo: 'invalida' };
  const s = texto(v);
  if (s === '') return { tipo: 'vazia' };
  const pareceNumero = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+([.,]\d+)?$/.test(s.replace(/^R\$\s?/i, ''));
  return pareceNumero ? { tipo: 'valor', valor: parseValorImportacao(s) } : { tipo: 'invalida' };
}

/** Mesmo exame = mesmo código (sem diferenciar maiúsculas) e mesmo TUSS.
 *  Sem código ou sem TUSS não há chave: a linha nunca casa com nada. */
function chaveExame(codigo: string, tuss: string): string | null {
  const c = codigo.trim().toUpperCase();
  const t = tuss.trim();
  return c && t ? `${c}\u0000${t}` : null;
}

/** Diferença de centavo pra baixo é ruído de ponto flutuante, não mudança. */
const mesmoValor = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** `linhas[i]` é a linha i+2 da planilha (a 1 é o cabeçalho). */
export function planejarImportacaoExames(
  linhas: LinhaBrutaExame[],
  exames: Exam[]
): PlanoImportacaoExames {
  const examesPorChave = new Map<string, Exam[]>();
  for (const e of exames) {
    const k = chaveExame(e.code, e.tuss);
    if (k) examesPorChave.set(k, [...(examesPorChave.get(k) ?? []), e]);
  }

  // Chave → linha da planilha onde ela apareceu primeiro.
  const primeiraLinhaDaChave = new Map<string, number>();
  const plano: PlanoImportacaoExames = { novos: [], atualizados: [], semMudanca: [], ignorados: [] };

  linhas.forEach((l, i) => {
    const row = i + 2;
    const codigo = texto(l.codigo);
    const tuss = texto(l.tuss);
    const nome = texto(l.nome);
    const local = texto(l.local);
    const custoDireto = lerCusto(l.custoDireto);
    const custoIndireto = lerCusto(l.custoIndireto);
    if (custoDireto.tipo === 'invalida' || custoIndireto.tipo === 'invalida') {
      const [coluna, valor] =
        custoDireto.tipo === 'invalida' ? ['CUSTO DIRETO', l.custoDireto] : ['CUSTO INDIRETO', l.custoIndireto];
      plano.ignorados.push({ row, motivo: `${coluna} inválido: "${texto(valor)}"` });
      return;
    }
    const direto = custoDireto.tipo === 'valor' ? custoDireto.valor : null;
    const indireto = custoIndireto.tipo === 'valor' ? custoIndireto.valor : null;

    const chave = chaveExame(codigo, tuss);
    if (chave) {
      const primeira = primeiraLinhaDaChave.get(chave);
      if (primeira !== undefined) {
        plano.ignorados.push({
          row,
          motivo: `Código e TUSS repetidos no arquivo (primeira ocorrência na linha ${primeira})`,
        });
        return;
      }
      primeiraLinhaDaChave.set(chave, row);
    }

    const iguais = chave ? examesPorChave.get(chave) ?? [] : [];
    if (iguais.length > 1) {
      plano.ignorados.push({
        row,
        motivo: `Há ${iguais.length} exames no sistema com código ${codigo} e TUSS ${tuss}`,
      });
      return;
    }
    const existente = iguais[0];

    if (existente) {
      const mudancas: Partial<CamposImportaveisExame> = {};
      // Vazio na planilha = manter o que está no sistema.
      if (nome && nome !== existente.name.trim()) mudancas.name = nome;
      if (local && local !== existente.location.trim()) mudancas.location = local;
      if (direto !== null && !mesmoValor(direto, existente.direct)) mudancas.direct = direto;
      if (indireto !== null && !mesmoValor(indireto, existente.indirect)) mudancas.indirect = indireto;
      if (Object.keys(mudancas).length === 0) plano.semMudanca.push({ row, id: existente.id });
      else plano.atualizados.push({ row, id: existente.id, mudancas });
      return;
    }

    if (!nome) {
      plano.ignorados.push({ row, motivo: 'Nome do exame vazio' });
      return;
    }

    plano.novos.push({
      row,
      data: {
        code: codigo,
        tuss,
        name: nome,
        location: local,
        direct: direto ?? 0,
        indirect: indireto ?? 0,
        indirectItems: [],
        aplisIdExameTipo: null,
        aplisIdTeste: null,
        usoInterno: false,
      },
    });
  });

  return plano;
}
