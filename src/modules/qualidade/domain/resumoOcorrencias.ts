// Resumo de um período (ano todo ou um mês) dos registros de ocorrência da
// Qualidade, para o Painel. Regras (combinadas com a Qualidade):
// • data base = data do fato (cai para a criação só no rascunho sem data), para
//   que os importados contem no mês em que aconteceram;
// • canceladas ficam fora; as sincronizadas do apLIS nem entram aqui;
// • total, risco, setor e motivo contam registros; medidas e reincidência
//   contam envolvidos.

import type { Registro } from '../ocorrenciaRegistros.js';
import { CLASSIFICACOES } from './ocorrenciaRegistro.js';

export type RegistroResumo = Pick<Registro, 'id' | 'numero' | 'status' | 'classificacao' | 'data_fato' | 'criado_em' | 'motivo_nome'> & {
  departamento: { nome: string } | null;
  envolvidos: Pick<Registro['envolvidos'][number], 'colaborador_id' | 'colaborador_nome' | 'medida_nome'>[];
};

export interface Barra {
  rotulo: string;
  valor: number;
}

export interface Reincidente {
  colaborador_id: string;
  nome: string;
  registros: { id: string; numero: string; data: string }[];
}

export interface Comparacao {
  rotulo: string;
  total: number;
}

export interface MesResumo {
  mes: string; // YYYY-MM
  total: number;
  altoCritico: number;
  comMedida: number; // envolvidos com medida
  envolvidos: number;
}

export interface ResumoPeriodo {
  total: number;
  /** Mês anterior (período = mês) ou ano anterior (período = ano). Null sem dados que cubram o período. */
  anterior: Comparacao | null;
  /** Mesmo mês do ano anterior; só quando o período é um mês. */
  anoAnterior: Comparacao | null;
  /** % de registros com risco alto ou crítico entre os classificados; null sem classificados. */
  pctAltoCritico: number | null;
  porRisco: Barra[];
  porSetor: Barra[];
  porMotivo: Barra[];
  porMedida: Barra[];
  envolvidos: number;
  reincidentes: Reincidente[];
  /** Os 12 meses do ano escolhido, inclusive os vazios. */
  meses: MesResumo[];
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const rotuloMes = (mes: string) => `${MESES_CURTOS[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;

export const dataBase = (r: Pick<Registro, 'data_fato' | 'criado_em'>) => (r.data_fato ?? r.criado_em).slice(0, 10);

/** Anos com registros, mais o atual, do mais recente ao mais antigo. */
export function anosDisponiveis(registros: Pick<Registro, 'data_fato' | 'criado_em' | 'status'>[], anoAtual: number): number[] {
  const anos = new Set([anoAtual]);
  for (const r of registros) if (r.status !== 'cancelada') anos.add(Number(dataBase(r).slice(0, 4)));
  return [...anos].sort((a, b) => b - a);
}

const contar = (chaves: string[]): Barra[] => {
  const m = new Map<string, number>();
  for (const c of chaves) m.set(c, (m.get(c) ?? 0) + 1);
  return [...m].map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
};

const ehAltoCritico = (c: string | null) => c === 'alto' || c === 'critico';

function mesAnterior(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * @param mes `null` = ano todo; senão 1–12.
 * @param top quantos motivos mostrar (o resto vira "Outros").
 */
export function resumoPeriodo(registros: RegistroResumo[], ano: number, mes: number | null, top = 5): ResumoPeriodo {
  const validos = registros.filter((r) => r.status !== 'cancelada');
  const prefixo = mes ? `${ano}-${String(mes).padStart(2, '0')}` : String(ano);
  const doPeriodo = (p: string) => validos.filter((r) => dataBase(r).startsWith(p));
  const sel = doPeriodo(prefixo);

  // Só compara se há registros desde o início do período de comparação (senão o "0" seria falta de dado).
  const maisAntiga = validos.reduce<string | null>((min, r) => (min === null || dataBase(r) < min ? dataBase(r) : min), null);
  const cobre = (p: string) => maisAntiga !== null && maisAntiga.slice(0, p.length) <= p;
  const comparar = (p: string, rotulo: string): Comparacao | null => (cobre(p) ? { rotulo, total: doPeriodo(p).length } : null);

  const anterior = mes ? comparar(mesAnterior(prefixo), rotuloMes(mesAnterior(prefixo))) : comparar(String(ano - 1), String(ano - 1));
  const anoAnterior = mes ? comparar(`${ano - 1}-${prefixo.slice(5)}`, rotuloMes(`${ano - 1}-${prefixo.slice(5)}`)) : null;

  const classificados = sel.filter((r) => r.classificacao);
  const porRisco = [
    ...CLASSIFICACOES.map((c) => ({ rotulo: c.rotulo, valor: sel.filter((r) => r.classificacao === c.valor).length })),
    { rotulo: 'A definir', valor: sel.length - classificados.length },
  ].filter((b) => b.valor > 0);

  const motivos = contar(sel.map((r) => r.motivo_nome ?? 'Sem motivo'));
  const porMotivo = motivos.length > top + 1
    ? [...motivos.slice(0, top), { rotulo: 'Outros', valor: motivos.slice(top).reduce((s, b) => s + b.valor, 0) }]
    : motivos;

  const envolvidos = sel.flatMap((r) => r.envolvidos.map((e) => ({ ...e, r })));
  const porColab = new Map<string, Reincidente>();
  for (const { colaborador_id, colaborador_nome, r } of envolvidos) {
    const atual = porColab.get(colaborador_id) ?? { colaborador_id, nome: colaborador_nome, registros: [] };
    atual.registros.push({ id: r.id, numero: r.numero, data: dataBase(r) });
    porColab.set(colaborador_id, atual);
  }
  const reincidentes = [...porColab.values()]
    .filter((c) => c.registros.length >= 2)
    .map((c) => ({ ...c, registros: c.registros.sort((a, b) => a.data.localeCompare(b.data)) }))
    .sort((a, b) => b.registros.length - a.registros.length || a.nome.localeCompare(b.nome, 'pt-BR'));

  const meses = Array.from({ length: 12 }, (_, i) => {
    const m = `${ano}-${String(i + 1).padStart(2, '0')}`;
    const doMes = doPeriodo(m);
    const env = doMes.flatMap((r) => r.envolvidos);
    return {
      mes: m,
      total: doMes.length,
      altoCritico: doMes.filter((r) => ehAltoCritico(r.classificacao)).length,
      comMedida: env.filter((e) => e.medida_nome).length,
      envolvidos: env.length,
    };
  });

  return {
    total: sel.length,
    anterior,
    anoAnterior,
    pctAltoCritico: classificados.length ? Math.round((sel.filter((r) => ehAltoCritico(r.classificacao)).length / classificados.length) * 100) : null,
    porRisco,
    porSetor: contar(sel.map((r) => r.departamento?.nome ?? 'Sem setor')),
    porMotivo,
    porMedida: contar(envolvidos.map((e) => e.medida_nome ?? 'Sem medida')),
    envolvidos: porColab.size,
    reincidentes,
    meses,
  };
}
