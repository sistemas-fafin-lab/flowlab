// api/_lib/guias/registrarAdmissoes.ts
// Gravação comum às duas fontes da fila (banco do sistema de Admissão e backup do apLIS) e à
// bipagem: deixa de fora as fontes excluídas e entrega à RPC guia_registrar_admissoes, que é
// idempotente por cod_requisicao e nunca muda o status de guia existente (design D3).
//
// Linhas repetidas da mesma requisição vão em ordem de admissão: a primeira cria a guia e as
// seguintes viram `readmissao` no histórico. Sem fonte pagadora, a linha é ignorada (a
// reconciliação pelo backup do apLIS a traz com a fonte).
//
// Cada linha leva o setor: do sistema de Admissão é sempre Admissão; das outras origens, o de
// quem admitiu (setores.ts). A RPC não cria guia nova do Atendimento, que só entra pelo envio bipado.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrigemGuia, SetorGuia } from '../../../src/modules/guias/utils/dominio.js';
import { getSupabaseAdminClient } from '../supabase.js';
import { resolverSetores } from './setores.js';

export interface AdmissaoLida {
  codRequisicao: string;
  idRequisicaoAplis: number | null;
  pacienteNome: string | null;
  idFontePagadora: number | null;
  fontePagadoraNome: string | null;
  idConvenio: number | null;
  convenioNome: string | null;
  /** ISO 8601 com fuso. */
  admitidaEm: string | null;
  admitidaPorLogin: string | null;
  admitidaPorNome: string | null;
  /** Local de Origem no apLIS (o sistema de Admissão não tem). */
  clinicaId?: number | null;
  clinicaNome?: string | null;
}

export interface ResumoRegistro {
  lidas: number;
  importadas: number;
  atualizadas: number;
  readmissoes: number;
  ignoradas: number;
}

interface LinhaRpc {
  cod_requisicao: string;
  id_requisicao_aplis: number | null;
  paciente_nome: string | null;
  id_fonte_pagadora: number | null;
  fonte_pagadora_nome: string | null;
  id_convenio: number | null;
  convenio_nome: string | null;
  admitida_em: string | null;
  admitida_por_login: string | null;
  admitida_por_nome: string | null;
  clinica_id: number | null;
  clinica_nome: string | null;
  setor: SetorGuia | null;
}

export interface DependenciasRegistro {
  fontesExcluidas(): Promise<Set<number>>;
  /** Setor de cada login de quem admitiu; ausente = sem setor. */
  setores?(logins: string[]): Promise<Map<string, SetorGuia | null>>;
  registrar(linhas: LinhaRpc[], origem: OrigemGuia): Promise<Omit<ResumoRegistro, 'lidas'>>;
}

const LOTE = 500;

/**
 * A requisição entra na fila de guias? Toda fonte pagadora entra, menos as excluídas na
 * configuração (guia_fontes_excluidas). Sem fonte não dá para decidir: fica de fora.
 */
export function entraNaFila(idFontePagadora: number | null, excluidas: Set<number>): boolean {
  return idFontePagadora !== null && !excluidas.has(idFontePagadora);
}

/** As que entram na fila, sem repetição exata, em ordem de admissão (sem data por último). */
export function prepararLinhas(
  admissoes: AdmissaoLida[],
  excluidas: Set<number>,
): { linhas: LinhaRpc[]; foraDaFila: number } {
  const vistas = new Set<string>();
  const linhas: LinhaRpc[] = [];
  let foraDaFila = 0;
  for (const a of admissoes) {
    const cod = (a.codRequisicao ?? '').trim();
    if (!/^\d{13}$/.test(cod) || !entraNaFila(a.idFontePagadora, excluidas)) {
      foraDaFila += 1;
      continue;
    }
    const chave = `${cod}|${a.admitidaEm ?? ''}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    linhas.push({
      cod_requisicao: cod,
      id_requisicao_aplis: a.idRequisicaoAplis,
      paciente_nome: a.pacienteNome,
      id_fonte_pagadora: a.idFontePagadora,
      fonte_pagadora_nome: a.fontePagadoraNome,
      id_convenio: a.idConvenio,
      convenio_nome: a.convenioNome,
      admitida_em: a.admitidaEm,
      admitida_por_login: a.admitidaPorLogin ? a.admitidaPorLogin.trim().toLowerCase() : null,
      admitida_por_nome: a.admitidaPorNome,
      clinica_id: a.clinicaId ?? null,
      clinica_nome: a.clinicaNome ?? null,
      setor: null,
    });
  }
  linhas.sort((x, y) => {
    if (x.admitida_em === y.admitida_em) return 0;
    if (x.admitida_em === null) return 1;
    if (y.admitida_em === null) return -1;
    return Date.parse(x.admitida_em) - Date.parse(y.admitida_em);
  });
  return { linhas, foraDaFila };
}

export async function registrarAdmissoes(
  admissoes: AdmissaoLida[],
  origem: OrigemGuia,
  deps: DependenciasRegistro = dependenciasPadrao(),
): Promise<ResumoRegistro> {
  const resumo: ResumoRegistro = { lidas: admissoes.length, importadas: 0, atualizadas: 0, readmissoes: 0, ignoradas: 0 };
  if (!admissoes.length) return resumo;
  const { linhas, foraDaFila } = prepararLinhas(admissoes, await deps.fontesExcluidas());
  resumo.ignoradas += foraDaFila;
  const logins = linhas.map((l) => l.admitida_por_login).filter((l): l is string => Boolean(l));
  // O sistema de Admissão é a ferramenta do setor: o que vem dele é da Admissão, mesmo de quem
  // também está no Atendimento no apLIS.
  if (origem === 'admissao') {
    for (const l of linhas) l.setor = 'admissao';
  } else if (deps.setores && logins.length) {
    const setores = await deps.setores(logins);
    for (const l of linhas) l.setor = l.admitida_por_login ? (setores.get(l.admitida_por_login) ?? null) : null;
  }
  for (let i = 0; i < linhas.length; i += LOTE) {
    const r = await deps.registrar(linhas.slice(i, i + LOTE), origem);
    resumo.importadas += r.importadas;
    resumo.atualizadas += r.atualizadas;
    resumo.readmissoes += r.readmissoes;
    resumo.ignoradas += r.ignoradas;
  }
  return resumo;
}

/** Fontes pagadoras que não entram na fila (guia_fontes_excluidas). */
export async function lerFontesExcluidas(cliente: SupabaseClient = getSupabaseAdminClient()): Promise<Set<number>> {
  const { data, error } = await cliente.from('guia_fontes_excluidas').select('id_fonte_pagadora');
  if (error) throw new Error(`guia_fontes_excluidas: ${error.message}`);
  return new Set((data ?? []).map((l: { id_fonte_pagadora: number }) => Number(l.id_fonte_pagadora)));
}

export function dependenciasPadrao(cliente: SupabaseClient = getSupabaseAdminClient()): DependenciasRegistro {
  return {
    fontesExcluidas: () => lerFontesExcluidas(cliente),
    setores: (logins) => resolverSetores(logins, cliente),
    async registrar(linhas, origem) {
      const { data, error } = await cliente.rpc('guia_registrar_admissoes', { p_linhas: linhas, p_origem: origem });
      if (error) throw new Error(`guia_registrar_admissoes: ${error.message}`);
      const r = (data ?? {}) as { inseridas?: number; atualizadas?: number; readmissoes?: number; ignoradas?: number };
      return {
        importadas: r.inseridas ?? 0,
        atualizadas: r.atualizadas ?? 0,
        readmissoes: r.readmissoes ?? 0,
        ignoradas: r.ignoradas ?? 0,
      };
    },
  };
}
