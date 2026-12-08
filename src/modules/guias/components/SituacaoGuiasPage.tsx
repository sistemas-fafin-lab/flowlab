import React, { useMemo, useState } from 'react';
import { AlertCircle, Eye, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { useGuias, useLoginAplis } from '../hooks/useGuias';
import { formatarDataHora, intervaloDoPeriodo, rotuloPeriodo, type Periodo } from '../utils/datas';
import { ROTULO_STATUS } from '../utils/dominio';
import {
  contarPorAba,
  conveniosDaLista,
  filtrarPorAba,
  filtrarSemAba,
  nomeConvenio,
  oQueFazer,
  precisamDeAtencao,
  type Aba,
} from '../utils/filtros';
import { AbasStatus, BadgeStatus, BOTAO_SEC, BotaoExportar, CampoBusca, CARD, Paginacao, SeletorConvenio, SeletorPeriodo } from './compartilhados';
import { exportarGuias } from './exportarGuias';

// ============================================================================
// Operações → Situação das guias (spec situacao-guias-consulta; protótipo
// .design-sync/ProtocoloGuias_Fat.html). Só consulta: a Admissão e o Atendimento veem o que o
// Faturamento conferiu, com os quatro indicadores do período, o painel "Precisam de atenção"
// (Devolvidas e Não recebidas de qualquer data) e o filtro "Só as que eu admiti" (login do
// apLIS vinculado ao usuário do Flow; sem vínculo, o filtro não aparece).
// ============================================================================

const POR_PAGINA = 50;

const tempoDeEspera = (iso: string | null): string => {
  if (!iso) return '';
  const horas = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  if (horas < 1) return 'há menos de 1 h';
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
};

const Kpi: React.FC<{ rotulo: string; valor: number; cor: string }> = ({ rotulo, valor, cor }) => (
  <div className={`${CARD} p-4`}>
    <p className="text-sm text-gray-600 dark:text-gray-400">{rotulo}</p>
    <p className={`mt-1 text-3xl font-bold ${cor}`}>{valor}</p>
  </div>
);

const SituacaoGuiasPage: React.FC = () => {
  const { user } = useAuth();
  const loginAplis = useLoginAplis(user?.id);
  const [periodo, setPeriodo] = useState<Periodo>('7dias');
  const { guias, carregando, erro, avisoLeitura, recarregar } = useGuias(periodo);
  const [aba, setAba] = useState<Aba>('todas');
  const [busca, setBusca] = useState('');
  const [convenio, setConvenio] = useState('');
  const [soMinhas, setSoMinhas] = useState(false);
  const [pagina, setPagina] = useState(1);

  const intervalo = useMemo(() => intervaloDoPeriodo(periodo), [periodo]);
  const soDoLogin = soMinhas && loginAplis ? loginAplis : null;
  const semAba = useMemo(() => filtrarSemAba(guias, { busca, convenio, intervalo, soDoLogin }), [guias, busca, convenio, intervalo, soDoLogin]);
  const kpis = useMemo(() => contarPorAba(filtrarSemAba(guias, { busca: '', convenio: '', intervalo, soDoLogin })), [guias, intervalo, soDoLogin]);
  const contagem = useMemo(() => contarPorAba(semAba), [semAba]);
  const visiveis = useMemo(() => filtrarPorAba(semAba, aba), [semAba, aba]);
  const atencao = useMemo(
    () => precisamDeAtencao(guias).filter((g) => !soDoLogin || (g.admitida_por_login ?? '').toLowerCase() === soDoLogin.toLowerCase()),
    [guias, soDoLogin],
  );
  const convenios = useMemo(() => conveniosDaLista(guias), [guias]);
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(visiveis.length / POR_PAGINA)));
  const linhas = visiveis.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);

  const descricaoFiltros = [
    `Situação: ${aba === 'todas' ? 'Todas' : ROTULO_STATUS[aba]}`,
    `Admitidas em: ${rotuloPeriodo(periodo)} (pendentes de qualquer data)`,
    convenio ? `Convênio: ${convenio}` : '',
    busca ? `Busca: ${busca}` : '',
    soDoLogin ? `Só as admitidas por ${soDoLogin}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Situação das guias</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600 dark:text-gray-400">
            Veja o que o Faturamento já conferiu das requisições admitidas. Esta tela é só para consulta.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            <Eye className="h-3.5 w-3.5" /> Só consulta
          </span>
          <button type="button" className={BOTAO_SEC} onClick={() => void recarregar()} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <BotaoExportar desabilitado={!visiveis.length} onExportar={(f) => exportarGuias(f, 'consulta', visiveis, descricaoFiltros)} />
        </div>
      </header>

      {avisoLeitura && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          <AlertCircle className="h-4 w-4" /> {avisoLeitura}
        </div>
      )}
      {erro && <p className="text-sm text-red-600">{erro}</p>}

      <section aria-label="Indicadores do período" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi rotulo="Aguardando o Faturamento" valor={kpis.aguardando} cor="text-amber-600" />
        <Kpi rotulo="Recebidas" valor={kpis.recebido} cor="text-emerald-600" />
        <Kpi rotulo="Não recebidas" valor={kpis.nao_recebido} cor="text-orange-600" />
        <Kpi rotulo="Devolvidas" valor={kpis.devolvido} cor="text-red-600" />
      </section>

      <section className={`${CARD} p-4`}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Precisam de atenção</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">Devolvidas e não recebidas, com o motivo que o Faturamento deu</p>
        {atencao.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">Nenhuma guia devolvida ou não recebida.</p>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {atencao.map((a) => (
              <li key={a.id} className={`rounded-xl border p-3 ${a.status === 'devolvido' ? 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-900/20' : 'border-orange-200 bg-orange-50/60 dark:border-orange-900 dark:bg-orange-900/20'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100">{a.cod_requisicao}</span>
                  <BadgeStatus status={a.status} />
                </div>
                <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
                  {a.paciente_nome ?? '—'} · {nomeConvenio(a)}
                </p>
                {a.motivo && <p className="mt-2 text-sm font-medium text-gray-900 dark:text-gray-100">{a.motivo}</p>}
                <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{oQueFazer(a.status)}</p>
                <p className="mt-2 text-xs text-gray-500">
                  {a.conferida_por_nome ?? '—'} · Faturamento · {formatarDataHora(a.conferida_em)}
                  {a.admitida_por_nome ? ` · admitida por ${a.admitida_por_nome}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${CARD} p-4`}>
        <h2 className="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Todas as guias</h2>
        <AbasStatus aba={aba} contagem={contagem} onEscolher={(x) => { setAba(x); setPagina(1); }} />
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <CampoBusca rotulo="Buscar requisição ou paciente" placeholder="Nº da requisição ou nome do paciente" valor={busca} onMudar={(v) => { setBusca(v); setPagina(1); }} />
          <SeletorConvenio convenios={convenios} valor={convenio} onMudar={(v) => { setConvenio(v); setPagina(1); }} />
          <SeletorPeriodo rotulo="Admitidas em" periodo={periodo} onMudar={(p) => { setPeriodo(p); setPagina(1); }} />
          {loginAplis && (
            <label className="mb-3 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" className="checkbox-flow" checked={soMinhas} onChange={(e) => { setSoMinhas(e.target.checked); setPagina(1); }} />
              Só as que eu admiti
            </label>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
              <tr>
                <th className="py-2 pr-3">Requisição</th>
                <th className="py-2 pr-3">Paciente</th>
                <th className="py-2 pr-3">Convênio</th>
                <th className="py-2 pr-3">Admitida</th>
                <th className="py-2 pr-3">Status no Faturamento</th>
                <th className="py-2 pr-3">Conferência</th>
                <th className="py-2">Observação</th>
              </tr>
            </thead>
            <tbody>
              {carregando && !guias.length && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-gray-500">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin" />
                  </td>
                </tr>
              )}
              {!carregando && !visiveis.length && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-gray-500">Nenhuma guia nesta situação.</td>
                </tr>
              )}
              {linhas.map((g) => (
                <tr key={g.id} className="border-b border-gray-100 align-top dark:border-gray-700">
                  <td className="py-3 pr-3 font-mono text-gray-900 dark:text-gray-100">{g.cod_requisicao}</td>
                  <td className="py-3 pr-3 text-gray-900 dark:text-gray-100">{g.paciente_nome ?? '—'}</td>
                  <td className="py-3 pr-3 text-gray-700 dark:text-gray-300">{nomeConvenio(g)}</td>
                  <td className="py-3 pr-3 text-gray-700 dark:text-gray-300">
                    {g.admitida_em ? formatarDataHora(g.admitida_em) : '—'}
                    {g.admitida_por_nome && <span className="block text-xs text-gray-500">por {g.admitida_por_nome}</span>}
                  </td>
                  <td className="py-3 pr-3">
                    <BadgeStatus status={g.status} />
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-600 dark:text-gray-400">
                    {g.conferida_em ? (
                      <>
                        {formatarDataHora(g.conferida_em)}
                        <span className="block">{g.conferida_por_nome}</span>
                      </>
                    ) : (
                      <span>aguardando {tempoDeEspera(g.admitida_em ?? g.created_at)}</span>
                    )}
                  </td>
                  <td className="py-3 text-sm text-gray-700 dark:text-gray-300">{g.motivo ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600 dark:text-gray-400">
          <span>
            Mostrando {visiveis.length} de {contagem.todas} guias · {contagem.aguardando} aguardando o Faturamento
          </span>
          <Paginacao pagina={paginaAtual} total={visiveis.length} porPagina={POR_PAGINA} onMudar={setPagina} />
        </div>
      </section>
    </div>
  );
};

export default SituacaoGuiasPage;
