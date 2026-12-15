// Banco em memória para os testes do Google (D51 a D55): o bastante do cliente do Supabase para
// select/insert/update com eq, in, is, ilike, order, limit, single e maybeSingle, com as chaves
// únicas que o código usa para não repetir (23505).
type Linha = Record<string, unknown>;
type Op = 'select' | 'insert' | 'update';

export interface OpcoesBanco {
  tabelas?: Record<string, Linha[]>;
  /** Tabela → operações que respondem com erro (ex.: coluna que não existe sem a migration). */
  falhas?: Record<string, Partial<Record<Op, string>>>;
}

const UNICOS: Record<string, string[][]> = {
  it_requests: [['origem', 'id_externo']],
  ti_agente_reunioes: [['google_evento_id']],
  ti_agente_emails: [['gmail_id']],
};

export function criarBanco(o: OpcoesBanco = {}) {
  const tabelas: Record<string, Linha[]> = Object.fromEntries(Object.entries(o.tabelas ?? {}).map(([k, v]) => [k, v]));
  const linhas = (t: string) => (tabelas[t] ??= []);
  let seq = 0;

  const from = (tabela: string) => {
    const filtros: ((l: Linha) => boolean)[] = [];
    let op: Op = 'select';
    let valores: Linha | Linha[] = {};
    let ordem: { campo: string; asc: boolean } | null = null;
    let limite: number | null = null;

    const rodar = (): { data: unknown; error: { message: string; code?: string } | null } => {
      const falha = o.falhas?.[tabela]?.[op];
      if (falha) return { data: null, error: { message: falha } };
      if (op === 'insert') {
        const novas = (Array.isArray(valores) ? valores : [valores]).map((v) => ({
          id: `${tabela}-${++seq}`, ...(tabela === 'it_requests' ? { codigo: `IT-${900 + seq}` } : {}), ...v,
        }));
        for (const n of novas) {
          for (const chave of UNICOS[tabela] ?? []) {
            if (chave.every((c) => n[c] != null) && linhas(tabela).some((l) => chave.every((c) => l[c] === n[c]))) {
              return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } };
            }
          }
        }
        linhas(tabela).push(...novas);
        return { data: novas, error: null };
      }
      let achadas = linhas(tabela).filter((l) => filtros.every((f) => f(l)));
      if (op === 'update') {
        achadas.forEach((l) => Object.assign(l, valores));
        return { data: achadas, error: null };
      }
      if (ordem) {
        const { campo, asc } = ordem;
        achadas = [...achadas].sort((a, b) => String(a[campo] ?? '').localeCompare(String(b[campo] ?? '')) * (asc ? 1 : -1));
      }
      if (limite !== null) achadas = achadas.slice(0, limite);
      return { data: achadas, error: null };
    };

    const q: Record<string, unknown> = {};
    q.select = (..._a: unknown[]) => q;
    q.insert = (v: Linha | Linha[]) => { op = 'insert'; valores = v; return q; };
    q.update = (v: Linha) => { op = 'update'; valores = v; return q; };
    q.eq = (k: string, v: unknown) => { filtros.push((l) => l[k] === v); return q; };
    q.neq = (k: string, v: unknown) => { filtros.push((l) => l[k] !== v); return q; };
    q.in = (k: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[k])); return q; };
    q.is = (k: string, v: unknown) => { filtros.push((l) => (v === null ? l[k] == null : l[k] === v)); return q; };
    q.ilike = (k: string, v: string) => {
      const alvo = v.replace(/\\(.)/g, '$1').toLowerCase();
      filtros.push((l) => String(l[k] ?? '').toLowerCase() === alvo);
      return q;
    };
    q.gte = (k: string, v: string) => { filtros.push((l) => String(l[k] ?? '') >= v); return q; };
    q.order = (campo: string, opcoes?: { ascending?: boolean }) => { ordem = { campo, asc: opcoes?.ascending !== false }; return q; };
    q.limit = (n: number) => { limite = n; return q; };
    q.maybeSingle = async () => {
      const r = rodar();
      if (r.error) return r;
      return { data: (r.data as Linha[])[0] ?? null, error: null };
    };
    q.single = async () => {
      const r = rodar();
      if (r.error) return r;
      const d = (r.data as Linha[])[0];
      return d ? { data: d, error: null } : { data: null, error: { message: 'no rows' } };
    };
    q.then = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(rodar()).then(ok, erro);
    return q;
  };

  return { db: { from } as never, tabelas, linhas };
}
