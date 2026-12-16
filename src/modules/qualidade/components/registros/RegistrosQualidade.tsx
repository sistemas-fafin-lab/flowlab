// Abas Painel e Registros de /qualidade/ocorrencias. Painel: indicadores, o que
// pede atenção da Qualidade e quantos há em cada etapa. Registros: a lista. As
// duas abrem o painel lateral de cada registro.

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, FileText, PenLine, Plus, RotateCcw, Users, XCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { OcorrenciaDTO } from '../../types';
import { listarRegistros, type Registro, type StatusRegistro } from '../../ocorrenciaRegistros.js';
import {
  CLASSIFICACOES,
  contagemPainel,
  diasAtraso,
  formatarData,
  hojeSaoPaulo,
  registroFinalAtual,
  signatario,
  STATUS_REGISTRO,
} from '../../domain/ocorrenciaRegistro.js';
import { useTheme } from '../../../../hooks/useTheme';
import { BarChartHorizontal } from '../ui/charts/BarChartHorizontal.js';
import { LineChartMultiSerie } from '../ui/charts/LineChartMultiSerie.js';
import { ErrorState } from '../ui/ErrorState.js';
import { FiltroSegmentado } from '../ui/FiltroSegmentado.js';
import { Kpi } from '../ui/Kpi.js';
import { Skeleton } from '../ui/Skeleton.js';
import { Pilula, TEXTO_FRACO } from '../ui/tons.js';
import { RegistroDetalheDrawer } from './RegistroDetalheDrawer.js';
import { RegistroFormDrawer } from './RegistroFormDrawer.js';
import { BTN_PRIMARIO, BTN_SECUNDARIO } from './ui.js';

type Filtro = 'andamento' | 'concluidas' | 'todas';
type Grafico = 'setor' | 'risco' | 'mes';

const GRAFICOS: { chave: Grafico; rotulo: string; titulo: string }[] = [
  { chave: 'setor', rotulo: 'Por setor', titulo: 'Ocorrências por setor' },
  { chave: 'risco', rotulo: 'Por risco', titulo: 'Ocorrências por risco' },
  { chave: 'mes', rotulo: 'Por mês', titulo: 'Ocorrências nos últimos 6 meses' },
];
const COR_SERIE = { light: '#2563eb', dark: '#3987e5' };

const ETAPAS: { status: StatusRegistro; nome: string }[] = [
  { status: 'com_supervisor', nome: 'Com supervisores' },
  { status: 'com_colaborador', nome: 'Aguardando ciência' },
  { status: 'aguardando_resolucao', nome: 'Aguardando resolução' },
  { status: 'validacao_final', nome: 'Registro final' },
];

const FECHADOS: StatusRegistro[] = ['concluida', 'cancelada'];

export function RegistrosQualidade({
  visao,
  canManage,
  seletor,
  origem,
  aoConsumirOrigem,
}: {
  visao: 'painel' | 'registros';
  canManage: boolean;
  seletor: ReactNode;
  /** Linha sincronizada do apLIS de onde abrir um registro novo. */
  origem: OcorrenciaDTO | null;
  aoConsumirOrigem: () => void;
}) {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['oc-registros'], queryFn: listarRegistros });
  const [filtro, setFiltro] = useState<Filtro>('andamento');
  const [grafico, setGrafico] = useState<Grafico>('setor');
  const { theme: tema } = useTheme();
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [form, setForm] = useState<{ registro?: Registro } | null>(null);

  const hoje = hojeSaoPaulo();
  const registros = data ?? [];
  const aberto = registros.find((r) => r.id === abertoId);
  const visiveis = registros.filter((r) =>
    filtro === 'todas' ? true : filtro === 'concluidas' ? FECHADOS.includes(r.status) : !FECHADOS.includes(r.status),
  );

  const mes = hoje.slice(0, 7);
  const nomeMes = new Date(`${hoje}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  const abertos = registros.filter((r) => !FECHADOS.includes(r.status));
  const porEtapa = ETAPAS.map((e) => ({ ...e, n: registros.filter((r) => r.status === e.status).length }));
  const maiorEtapa = Math.max(1, ...porEtapa.map((e) => e.n));
  const contagem = contagemPainel(registros, hoje);

  const atencao: { r: Registro; texto: string; icone: typeof Clock; acao: string; urgente?: boolean }[] = [];
  for (const r of registros) {
    if (r.status === 'rascunho' && r.devolucao_motivo)
      atencao.push({ r, texto: `Devolvido pelo supervisor: ${r.devolucao_motivo}`, icone: RotateCcw, acao: 'Abrir' });
    if (r.status === 'validacao_final') {
      const final = registroFinalAtual(r);
      if (!final) atencao.push({ r, texto: 'Resolução concluída. Gere o Registro final.', icone: FileText, acao: 'Gerar' });
      else if (final.status === 'recusado')
        atencao.push({
          r,
          texto: signatario(final, 'supervisor')?.recusado_em ? 'Registro final contestado pelo supervisor.' : 'Registro final recusado no Autentique.',
          icone: XCircle,
          acao: 'Ver',
        });
      else if (final.status === 'em_andamento' && !signatario(final, 'qualidade')?.assinado_em)
        atencao.push({ r, texto: 'Registro final aguardando a assinatura da Qualidade.', icone: PenLine, acao: 'Assinar' });
    }
    const atraso = diasAtraso(r, hoje);
    if (atraso > 0)
      atencao.push({
        r,
        texto: `${r.departamento?.nome ?? 'Setor'} · prazo de 3 dias úteis venceu há ${atraso} dia(s)`,
        icone: Clock,
        acao: 'Ver',
        urgente: true,
      });
  }

  return (
    <div className="animate-fade-in space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Ocorrências</h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">Registros da Qualidade e o andamento de cada etapa.</p>
        </div>
        {canManage && (
          <button type="button" className={BTN_PRIMARIO} onClick={() => setForm({})}>
            <Plus className="h-4 w-4" aria-hidden />
            Novo registro
          </button>
        )}
      </div>

      {seletor}

      {isLoading && <Skeleton className="h-64" />}
      {isError && <ErrorState titulo="Não foi possível carregar os registros" aoTentarNovamente={() => refetch()} />}

      {data && visao === 'painel' && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi rotulo="Em andamento" valor={abertos.length} icone={FileText} cor="azul" />
            <Kpi rotulo="Com supervisores" valor={porEtapa[0].n} icone={Users} cor="roxo" />
            <Kpi rotulo="Fora do prazo" valor={registros.filter((r) => diasAtraso(r, hoje) > 0).length} icone={AlertTriangle} cor="laranja" />
            <Kpi
              rotulo={`Concluídas em ${nomeMes}`}
              valor={registros.filter((r) => r.status === 'concluida' && r.concluido_em?.slice(0, 7) === mes).length}
              icone={CheckCircle2}
              cor="verde"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <section className="glass-surface rounded-2xl p-5 lg:col-span-3">
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Pede sua atenção</h2>
              <p className={TEXTO_FRACO}>O que depende da Qualidade ou passou do prazo.</p>
              <ul className="mt-4 divide-y divide-gray-100 dark:divide-white/5">
                {atencao.length === 0 && <li className={TEXTO_FRACO}>Nada pendente.</li>}
                {atencao.map(({ r, texto, icone: Icone, acao, urgente }) => (
                  <li key={`${r.id}-${acao}`} className="flex items-center gap-3 py-3 text-sm first:pt-0 last:pb-0">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        urgente ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300' : 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
                      }`}
                    >
                      <Icone className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">{r.numero}</span>
                      <span className="text-slate-800 dark:text-slate-200">{texto}</span>
                    </span>
                    <button type="button" className={BTN_SECUNDARIO} onClick={() => setAbertoId(r.id)}>
                      {acao}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="glass-surface rounded-2xl p-5 lg:col-span-2">
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Em andamento por etapa</h2>
              <p className={TEXTO_FRACO}>Registros abertos hoje, por onde estão parados.</p>
              <ul className="mt-4 space-y-3">
                {porEtapa.map((e) => (
                  <li key={e.status} className="flex items-center gap-3 text-sm" title={`${e.n} registro(s) em ${e.nome.toLowerCase()}`}>
                    <span className="w-40 text-slate-700 dark:text-slate-300">{e.nome}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-r bg-gray-100 dark:bg-white/10" aria-hidden>
                      <span className="block h-full rounded-r bg-blue-600" style={{ width: `${(e.n / maiorEtapa) * 100}%` }} />
                    </span>
                    <span className="w-6 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">{e.n}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="glass-surface rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {GRAFICOS.find((g) => g.chave === grafico)?.titulo}
                </h2>
                <p className={TEXTO_FRACO}>Todos os registros, menos os cancelados. A lista completa está em Registros.</p>
              </div>
              <div role="tablist" aria-label="Gráfico" className="flex gap-0.5 rounded-xl border border-gray-200 bg-gray-100 p-[3px] dark:border-white/[.07] dark:bg-white/[.04]">
                {GRAFICOS.map((g) => (
                  <button
                    key={g.chave}
                    type="button"
                    role="tab"
                    aria-selected={g.chave === grafico}
                    onClick={() => setGrafico(g.chave)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                      g.chave === grafico
                        ? 'bg-white text-gray-900 shadow-sm dark:bg-white/[.08] dark:text-slate-100'
                        : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {g.rotulo}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              {grafico === 'setor' && <BarChartHorizontal tema={tema} cor={COR_SERIE} dados={contagem.porSetor} />}
              {grafico === 'risco' && <BarChartHorizontal tema={tema} cor={COR_SERIE} dados={contagem.porRisco} />}
              {grafico === 'mes' && (
                <LineChartMultiSerie
                  tema={tema}
                  ariaLabel="Ocorrências por mês nos últimos 6 meses"
                  series={[{ id: 'ocorrencias', nome: 'Ocorrências', cor: COR_SERIE, pontos: contagem.porMes.map((m) => ({ x: m.mes, y: m.valor })) }]}
                />
              )}
            </div>
          </section>
        </>
      )}

      {data && visao === 'registros' && (
        <>

          <section className="glass-surface overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 dark:border-white/10">
              <FiltroSegmentado<Filtro>
                rotuloAcessivel="Filtrar registros"
                valor={filtro}
                onMudar={setFiltro}
                opcoes={[
                  { chave: 'andamento', rotulo: 'Em andamento', quantidade: registros.filter((r) => !FECHADOS.includes(r.status)).length, tom: 'blue' },
                  { chave: 'concluidas', rotulo: 'Concluídas e canceladas', quantidade: registros.filter((r) => FECHADOS.includes(r.status)).length, tom: 'emerald' },
                  { chave: 'todas', rotulo: 'Todas', quantidade: registros.length },
                ]}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2">Nº</th>
                    <th className="px-4 py-2">Fato</th>
                    <th className="px-4 py-2">Setor</th>
                    <th className="px-4 py-2">Motivo</th>
                    <th className="px-4 py-2">Risco</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Nenhum registro aqui.
                      </td>
                    </tr>
                  )}
                  {visiveis.map((r) => {
                    const risco = CLASSIFICACOES.find((c) => c.valor === r.classificacao);
                    const atraso = diasAtraso(r, hoje);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => setAbertoId(r.id)}
                        className="cursor-pointer border-t border-gray-100 text-slate-700 hover:bg-gray-50 dark:border-white/5 dark:text-slate-300 dark:hover:bg-white/5"
                      >
                        <td className="px-4 py-2 font-medium text-slate-800 dark:text-slate-100">
                          <button type="button" className="hover:underline" aria-label={`Abrir ${r.numero}`}>
                            {r.numero}
                          </button>
                        </td>
                        <td className="px-4 py-2 tabular-nums">{formatarData(r.data_fato)}</td>
                        <td className="px-4 py-2">{r.departamento?.nome ?? '—'}</td>
                        <td className="px-4 py-2">{r.motivo_nome ?? '—'}</td>
                        <td className="px-4 py-2">{risco ? <Pilula tom={risco.tom}>{risco.rotulo}</Pilula> : '—'}</td>
                        <td className="px-4 py-2">
                          <span className="flex flex-wrap gap-1">
                            <Pilula tom={STATUS_REGISTRO[r.status].tom}>{STATUS_REGISTRO[r.status].rotulo}</Pilula>
                            {atraso > 0 && <Pilula tom="red">Fora do prazo</Pilula>}
                            {r.status === 'rascunho' && r.devolucao_motivo && <Pilula tom="amber">Devolvido</Pilula>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {aberto && !form && (
        <RegistroDetalheDrawer
          registro={aberto}
          papel={canManage ? 'qualidade' : 'leitura'}
          aoFechar={() => setAbertoId(null)}
          aoEditar={() => setForm({ registro: aberto })}
        />
      )}
      {(form || origem) && (
        <RegistroFormDrawer
          registro={form?.registro}
          origem={form ? undefined : (origem ?? undefined)}
          aoFechar={() => {
            setForm(null);
            setAbertoId(null);
            aoConsumirOrigem();
          }}
        />
      )}
    </div>
  );
}
