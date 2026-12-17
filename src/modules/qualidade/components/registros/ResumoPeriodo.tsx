// Resumo do período no Painel de Ocorrências: ano todo ou um mês, pela data do
// fato, com importados e sem canceladas (regras em domain/resumoOcorrencias.ts).

import { AlertTriangle, FileText, Repeat, Users } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Registro } from '../../ocorrenciaRegistros.js';
import { anosDisponiveis, resumoPeriodo, rotuloMes, type Comparacao } from '../../domain/resumoOcorrencias.js';
import { useTheme } from '../../../../hooks/useTheme';
import { BarChartHorizontal } from '../ui/charts/BarChartHorizontal.js';
import { LineChartMultiSerie } from '../ui/charts/LineChartMultiSerie.js';
import { Kpi } from '../ui/Kpi.js';
import { TEXTO_FRACO } from '../ui/tons.js';

const COR_TOTAL = { light: '#2563eb', dark: '#3987e5' };
const COR_GRAVE = { light: '#dc2626', dark: '#f87171' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Mais ocorrências é pior: subir fica em vermelho, cair em verde. */
function Variacao({ atual, base }: { atual: number; base: Comparacao }) {
  const dif = atual - base.total;
  const pct = base.total ? ` (${dif > 0 ? '+' : ''}${Math.round((dif / base.total) * 100)}%)` : '';
  const cor = dif > 0 ? 'text-red-600 dark:text-red-400' : dif < 0 ? 'text-emerald-600 dark:text-emerald-400' : '';
  return (
    <span className="block">
      <span className={`font-semibold ${cor}`}>{dif === 0 ? 'igual' : `${dif > 0 ? '▲' : '▼'} ${Math.abs(dif)}${pct}`}</span> vs {base.rotulo} ({base.total})
    </span>
  );
}

function Cartao({ titulo, descricao, children, className = '' }: { titulo: string; descricao?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`glass-surface rounded-2xl p-5 text-slate-700 dark:text-slate-300 ${className}`}>
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{titulo}</h3>
      {descricao && <p className={TEXTO_FRACO}>{descricao}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Vazio = () => <p className={`text-sm ${TEXTO_FRACO}`}>Nenhuma ocorrência no período.</p>;

export function ResumoPeriodo({ registros, hoje, aoAbrir }: { registros: Registro[]; hoje: string; aoAbrir: (id: string) => void }) {
  const { theme: tema } = useTheme();
  const anoAtual = Number(hoje.slice(0, 4));
  const [ano, setAno] = useState(anoAtual);
  const [mes, setMes] = useState<number | null>(null);
  const anos = useMemo(() => anosDisponiveis(registros, anoAtual), [registros, anoAtual]);
  const r = useMemo(() => resumoPeriodo(registros, ano, mes), [registros, ano, mes]);

  const nomePeriodo = mes ? `${MESES_LONGOS[mes - 1]} de ${ano}` : String(ano);
  const totais = r.meses.reduce((s, m) => ({ total: s.total + m.total, altoCritico: s.altoCritico + m.altoCritico, comMedida: s.comMedida + m.comMedida, envolvidos: s.envolvidos + m.envolvidos }), { total: 0, altoCritico: 0, comMedida: 0, envolvidos: 0 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Resumo de {nomePeriodo}</h2>
          <p className={TEXTO_FRACO}>Pela data do fato, com as ocorrências importadas e sem as canceladas.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="resumo-ano">Ano</label>
          <select
            id="resumo-ano"
            value={ano}
            onChange={(e) => setAno(Number(e.target.value))}
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-800 dark:border-white/10 dark:bg-gray-800 dark:text-slate-100"
          >
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <div role="tablist" aria-label="Mês" className="flex flex-wrap gap-0.5 rounded-xl border border-gray-200 bg-gray-100 p-[3px] dark:border-white/[.07] dark:bg-white/[.04]">
            {[null, ...MESES.map((_, i) => i + 1)].map((m) => {
              const ativo = m === mes;
              const vazio = m !== null && r.meses[m - 1].total === 0;
              return (
                <button
                  key={m ?? 'ano'}
                  type="button"
                  role="tab"
                  aria-selected={ativo}
                  onClick={() => setMes(m)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    ativo
                      ? 'bg-white text-gray-900 shadow-sm dark:bg-white/[.08] dark:text-slate-100'
                      : vazio
                        ? 'text-gray-400 hover:text-gray-700 dark:text-slate-500 dark:hover:text-slate-300'
                        : 'text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-slate-100'
                  }`}
                >
                  {m === null ? 'Ano todo' : MESES[m - 1]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi
          rotulo="Ocorrências"
          valor={r.total}
          icone={FileText}
          cor="azul"
          detalhe={(r.anterior || r.anoAnterior) && (
            <>
              {r.anterior && <Variacao atual={r.total} base={r.anterior} />}
              {r.anoAnterior && <Variacao atual={r.total} base={r.anoAnterior} />}
            </>
          )}
        />
        <Kpi
          rotulo="Risco alto ou crítico"
          valor={r.pctAltoCritico === null ? '—' : `${r.pctAltoCritico}%`}
          icone={AlertTriangle}
          cor="vermelho"
          detalhe="dos registros já classificados"
        />
        <Kpi rotulo="Colaboradores envolvidos" valor={r.envolvidos} icone={Users} cor="roxo" />
        <Kpi rotulo="Reincidentes" valor={r.reincidentes.length} icone={Repeat} cor="laranja" detalhe="2 ou mais ocorrências no período" />
      </div>

      <Cartao titulo={`Mês a mês em ${ano}`} descricao="Total de ocorrências e as de risco alto ou crítico.">
        <LineChartMultiSerie
          tema={tema}
          ariaLabel={`Ocorrências por mês em ${ano}`}
          formatarX={(x) => MESES[Number(x.slice(5, 7)) - 1]}
          series={[
            { id: 'total', nome: 'Ocorrências', cor: COR_TOTAL, pontos: r.meses.map((m) => ({ x: m.mes, y: m.total })) },
            { id: 'grave', nome: 'Alto ou crítico', cor: COR_GRAVE, pontos: r.meses.map((m) => ({ x: m.mes, y: m.altoCritico })) },
          ]}
        />
      </Cartao>

      <div className="grid gap-4 lg:grid-cols-3">
        <Cartao titulo="Por motivo" descricao="Os que mais se repetem.">
          {r.total ? <BarChartHorizontal tema={tema} cor={COR_TOTAL} dados={r.porMotivo} /> : <Vazio />}
        </Cartao>
        <Cartao titulo="Por setor">
          {r.total ? <BarChartHorizontal tema={tema} cor={COR_TOTAL} dados={r.porSetor} /> : <Vazio />}
        </Cartao>
        <Cartao titulo="Por risco" descricao="Maior risco entre os envolvidos.">
          {r.total ? <BarChartHorizontal tema={tema} cor={COR_GRAVE} dados={r.porRisco} /> : <Vazio />}
        </Cartao>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Medidas aplicadas" descricao="Uma por envolvido.">
          {r.porMedida.length ? <BarChartHorizontal tema={tema} cor={COR_TOTAL} dados={r.porMedida} /> : <Vazio />}
        </Cartao>
        <Cartao titulo="Reincidentes" descricao="Colaboradores com 2 ou mais ocorrências no período.">
          {r.reincidentes.length ? (
            <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto dark:divide-white/5">
              {r.reincidentes.map((c) => (
                <li key={c.colaborador_id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-100">{c.nome}</span>
                    <span className="tabular-nums text-orange-600 dark:text-orange-400">{c.registros.length}×</span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {c.registros.map((x) => (
                      <button
                        key={x.id}
                        type="button"
                        onClick={() => aoAbrir(x.id)}
                        title={`Abrir ${x.numero}`}
                        className="rounded-md border border-gray-200 px-1.5 py-0.5 font-mono text-xs text-blue-700 hover:bg-blue-50 dark:border-white/10 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        {x.numero} · {x.data.split('-').reverse().slice(0, 2).join('/')}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`text-sm ${TEXTO_FRACO}`}>Ninguém com mais de uma ocorrência no período.</p>
          )}
        </Cartao>
      </div>

      <Cartao titulo={`Tabela de ${ano}`} descricao="Clique num mês para ver o resumo dele.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Mês</th>
                <th className="px-3 py-2 text-right font-medium">Ocorrências</th>
                <th className="px-3 py-2 text-right font-medium">Alto ou crítico</th>
                <th className="px-3 py-2 text-right font-medium">Envolvidos</th>
                <th className="py-2 pl-3 text-right font-medium">Com medida</th>
              </tr>
            </thead>
            <tbody>
              {r.meses.map((m, i) => (
                <tr
                  key={m.mes}
                  onClick={() => setMes(i + 1)}
                  className={`cursor-pointer border-b border-gray-100 tabular-nums dark:border-white/5 ${
                    mes === i + 1 ? 'bg-blue-500/10' : 'hover:bg-gray-50 dark:hover:bg-white/5'
                  } ${m.total ? '' : 'text-slate-400 dark:text-slate-500'}`}
                >
                  <td className="py-2 pr-3">
                    <button type="button" className="capitalize hover:underline" aria-label={`Ver ${rotuloMes(m.mes)}`} onClick={(e) => { e.stopPropagation(); setMes(i + 1); }}>
                      {MESES_LONGOS[i]}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{m.total}</td>
                  <td className="px-3 py-2 text-right">{m.altoCritico}</td>
                  <td className="px-3 py-2 text-right">{m.envolvidos}</td>
                  <td className="py-2 pl-3 text-right">{m.comMedida}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                <td className="py-2 pr-3">Total</td>
                <td className="px-3 py-2 text-right">{totais.total}</td>
                <td className="px-3 py-2 text-right">{totais.altoCritico}</td>
                <td className="px-3 py-2 text-right">{totais.envolvidos}</td>
                <td className="py-2 pl-3 text-right">{totais.comMedida}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Cartao>
    </div>
  );
}
