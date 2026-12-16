import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCheck, CheckCircle2, Inbox, Loader2, Lock, RefreshCw, RotateCcw, Settings2, ClipboardCopy } from 'lucide-react';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { useAuth } from '../../../hooks/useAuth';
import { hasPermission } from '../../../utils/permissions';
import { biparGuia, ErroApiGuias, marcarGuia, marcarRecebidas, retentarTarefa, type ResultadoTarefa } from '../hooks/api';
import { useBipador } from '../hooks/useBipador';
import { datasPadrao, useGuias, type FiltroDatas } from '../hooks/useGuias';
import type { Guia } from '../types';
import { formatarDataHora, formatarHora, resumoDias } from '../utils/datas';
import { ehOcorrencia, motivoTransicaoInvalida, ROTULO_STATUS, type EscolhaDestino, type StatusGuia } from '../utils/dominio';
import {
  agruparPorEnvio,
  contarPorAba,
  FILTROS_VAZIOS,
  filtrarPorAba,
  filtrarSemAba,
  nomeClinica,
  nomeConvenio,
  placar,
  placarPorSetor,
  rotuloSetor,
  type Aba,
  type Filtros,
} from '../utils/filtros';
import { montarMensagemTarefa } from '../utils/mensagemTarefa';
import {
  AbasStatus,
  AvisoPendentesAntes,
  BarraFiltros,
  BOTAO_SEC,
  BotaoExportar,
  CabecalhoEnvio,
  CampoBusca,
  CARD,
  CardsSetor,
  Paginacao,
} from './compartilhados';
import ConfigGuiasModal from './ConfigGuiasModal';
import { exportarGuias } from './exportarGuias';
import MotivoDialog from './MotivoDialog';

// ============================================================================
// Faturamento → Recebimento de guias (spec situacao-guias-conferencia; protótipo
// 
// .design-sync/ProtocoloGuias_Fat (2).html). As guias chegam por envio: a Admissão entra sozinha ao
// aprovar; o Atendimento bipa o envio na Situação das guias. Aqui o Faturamento confere setor
// por setor (enviadas × recebidas), bipa (13 dígitos, com ou sem Enter: cada bipe já marca
// Recebido, em fila) ou marca Recebido, Não recebido ou Devolvido. Não recebido/Devolvido pedem
// motivo e abrem a tarefa no apLIS; receber conclui a tarefa. Recebido só é desmarcado pelo
// supervisor do Faturamento (canSupervisionarGuias), também conferido na RPC.
// ============================================================================

const POR_PAGINA = 50;
const COLUNAS = 7;

type Aviso = { tipo: 'ok' | 'erro'; texto: string };

function textoTarefa(t: ResultadoTarefa | null): string {
  if (!t) return '';
  if (t.desfecho === 'CRIADO') return ` ${t.mensagem}`;
  return ` Tarefa no apLIS: ${t.mensagem}`;
}

const SEGMENTOS: { status: StatusGuia; rotulo: string; ativo: string }[] = [
  { status: 'recebido', rotulo: 'Recebido', ativo: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200' },
  { status: 'nao_recebido', rotulo: 'Não recebido', ativo: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200' },
  { status: 'devolvido', rotulo: 'Devolvido', ativo: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200' },
];

const RecebimentoGuiasPage: React.FC = () => {
  const { userProfile } = useAuth();
  const permissoes = userProfile?.permissions ?? [];
  const podeGerenciar = hasPermission(permissoes, 'canGerenciarGuias');
  const supervisor = hasPermission(permissoes, 'canSupervisionarGuias');
  const [datas, setDatas] = useState<FiltroDatas>(datasPadrao);
  const { guias, carregando, erro, ultimaLeitura, avisoLeitura, pendentesAntes, recarregar, substituir } = useGuias(datas);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  const [aba, setAba] = useState<Aba>('todas');
  const [pagina, setPagina] = useState(1);
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [motivoPara, setMotivoPara] = useState<{ guia: Guia; status: 'nao_recebido' | 'devolvido' } | null>(null);
  const [confirmarIncerta, setConfirmarIncerta] = useState<Guia | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [configAberta, setConfigAberta] = useState(false);
  const campoBusca = useRef<HTMLInputElement>(null);

  // Os últimos avisos ficam visíveis: numa sequência de bipes, um erro no meio não some.
  const avisar = useCallback((a: Aviso) => setAvisos((l) => [a, ...l].slice(0, 4)), []);

  const falhar = (e: unknown) => {
    const msg = e instanceof Error ? e.message : 'Não foi possível concluir a ação.';
    avisar({ tipo: 'erro', texto: msg });
    if (e instanceof ErroApiGuias && e.status === 409) void recarregar();
  };

  const bipador = useBipador(
    async (cod) => {
      try {
        const r = await biparGuia(cod);
        if (r.tipo === 'recebida' || r.tipo === 'ja_recebida') substituir(r.guia);
        const erroTarefa = r.tipo === 'recebida' && r.tarefa && r.tarefa.desfecho !== 'CRIADO';
        avisar({ tipo: (r.tipo === 'recebida' && !erroTarefa) || r.tipo === 'ja_recebida' ? 'ok' : 'erro', texto: r.mensagem });
      } catch (e) {
        falhar(e);
      }
    },
    (digitos) => avisar({ tipo: 'erro', texto: `O leitor mandou ${digitos.length} dígitos (${digitos}): o nº da requisição tem 13. Confira a etiqueta ou digite o número.` }),
  );
  const busca = bipador.valor;

  const semSetor = useMemo(() => filtrarSemAba(guias, { ...filtros, busca: '', setor: 'todos' }), [guias, filtros]);
  const placarSetores = useMemo(() => placarPorSetor(semSetor), [semSetor]);
  const semAba = useMemo(() => filtrarSemAba(guias, { ...filtros, busca }), [guias, filtros, busca]);
  const contagem = useMemo(() => contarPorAba(semAba), [semAba]);
  const visiveis = useMemo(() => agruparPorEnvio(filtrarPorAba(semAba, aba)).flatMap((g) => g.guias), [semAba, aba]);
  const placarDoEnvio = useMemo(() => new Map(agruparPorEnvio(guias).map((g) => [g.chave, { placar: placar(g.guias), guias: g.guias }])), [guias]);
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(visiveis.length / POR_PAGINA)));
  const grupos = useMemo(() => agruparPorEnvio(visiveis.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)), [visiveis, paginaAtual]);
  const todasSelecionadas = visiveis.length > 0 && visiveis.every((g) => selecao.has(g.id));
  const algumasSelecionadas = !todasSelecionadas && visiveis.some((g) => selecao.has(g.id));

  const mudarFiltros = (f: Filtros) => {
    setFiltros(f);
    setPagina(1);
    setSelecao(new Set());
  };

  const mudarStatus = async (g: Guia, novo: StatusGuia, motivo?: string, destino?: EscolhaDestino) => {
    setOcupado(g.id);
    try {
      const r = await marcarGuia(g, novo, motivo, destino);
      substituir(r.guia);
      avisar({ tipo: r.tarefa && r.tarefa.desfecho !== 'CRIADO' ? 'erro' : 'ok', texto: `${g.cod_requisicao}: ${ROTULO_STATUS[novo]}.${textoTarefa(r.tarefa)}` });
    } catch (e) {
      falhar(e);
    } finally {
      setOcupado(null);
    }
  };

  const clicarSegmento = (g: Guia, alvo: StatusGuia) => {
    // Clicar de novo no status ativo desfaz (volta para Aguardando).
    const novo: StatusGuia = g.status === alvo ? 'aguardando' : alvo;
    const invalido = motivoTransicaoInvalida(g.status, novo, g.tarefa_situacao, supervisor);
    if (invalido) {
      avisar({ tipo: 'erro', texto: `${g.cod_requisicao}: ${invalido}` });
      return;
    }
    if (ehOcorrencia(novo)) {
      setMotivoPara({ guia: g, status: novo });
      return;
    }
    void mudarStatus(g, novo);
  };

  const receber = async (ids: string[], rotulo: string) => {
    if (!ids.length) return;
    setOcupado(rotulo);
    try {
      const r = await marcarRecebidas(ids);
      let texto = `${r.marcadas} ${r.marcadas === 1 ? 'guia marcada' : 'guias marcadas'} como Recebido.`;
      if (r.tarefasComFalha) texto += ` ${r.tarefasComFalha} tarefa(s) do apLIS não foram concluídas: tente de novo na linha.`;
      avisar({ tipo: r.tarefasComFalha ? 'erro' : 'ok', texto });
      setSelecao(new Set());
    } catch (e) {
      falhar(e);
    } finally {
      setOcupado(null);
    }
  };

  const tentarDeNovo = async (g: Guia, confirmo = false) => {
    setOcupado(g.id);
    try {
      const r = await retentarTarefa(g.id, confirmo);
      substituir(r.guia);
      avisar({ tipo: r.tarefa.desfecho === 'CRIADO' ? 'ok' : 'erro', texto: `${g.cod_requisicao}: ${r.tarefa.mensagem}` });
    } catch (e) {
      falhar(e);
    } finally {
      setOcupado(null);
    }
  };

  const copiarTexto = async (g: Guia) => {
    if (!ehOcorrencia(g.status)) return;
    const texto = montarMensagemTarefa({
      status: g.status,
      codRequisicao: g.cod_requisicao,
      paciente: g.paciente_nome,
      convenio: nomeConvenio(g),
      motivo: g.motivo ?? '',
      admitidaPor: g.admitida_por_nome,
      admitidaEm: g.admitida_em,
      conferidaPor: g.conferida_por_nome,
      conferidaEm: g.conferida_em,
    });
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(g.id);
    } catch {
      setCopiado(`erro:${g.id}`);
    }
    window.setTimeout(() => setCopiado(null), 2500);
  };

  const alternarTodas = () => {
    setSelecao((s) => {
      const nova = new Set(s);
      for (const g of visiveis) {
        if (todasSelecionadas) nova.delete(g.id);
        else nova.add(g.id);
      }
      return nova;
    });
  };

  const descricaoFiltros = [
    `Situação: ${aba === 'todas' ? 'Todas' : ROTULO_STATUS[aba]}`,
    `Envio: ${resumoDias(datas.envioDe, datas.envioAte)}`,
    datas.confDe || datas.confAte ? `Conferência: ${resumoDias(datas.confDe, datas.confAte)}` : '',
    filtros.setor !== 'todos' ? `Setor: ${rotuloSetor(filtros.setor)}` : '',
    filtros.enviadoPor ? `Enviado por: ${filtros.enviadoPor}` : '',
    filtros.recebidoPor ? `Recebido por: ${filtros.recebidoPor === '__nenhum' ? 'ainda não conferidas' : filtros.recebidoPor}` : '',
    filtros.clinica ? `Clínica: ${filtros.clinica}` : '',
    filtros.convenio ? `Convênio: ${filtros.convenio}` : '',
    busca ? `Busca: ${busca}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Faturamento › Recebimento de guias</p>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-gray-900 dark:text-gray-100">
            <Inbox className="h-7 w-7 text-blue-600" aria-hidden /> Recebimento de guias
          </h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Confira se o que cada setor enviou chegou ao Faturamento.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ultimaLeitura && <span className="text-xs text-gray-500 dark:text-gray-400">Atualizado às {formatarHora(ultimaLeitura)}</span>}
          <button type="button" className={BOTAO_SEC} onClick={() => void recarregar()} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <BotaoExportar desabilitado={!visiveis.length} onExportar={(f) => exportarGuias(f, 'recebimento', visiveis, descricaoFiltros)} />
          {podeGerenciar && (
            <button type="button" className={BOTAO_SEC} onClick={() => setConfigAberta(true)} aria-label="Configurar fontes, motivos e setores">
              <Settings2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {avisoLeitura && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          <AlertCircle className="h-4 w-4" /> {avisoLeitura}
        </div>
      )}

      <AvisoPendentesAntes quantidade={pendentesAntes} onVer={() => setDatas((d) => ({ ...d, envioDe: '', envioAte: '' }))} />

      <section aria-labelledby="lista-titulo" className={`${CARD} overflow-hidden`}>
        <div className="flex flex-col gap-4 px-5 pt-4">
          <h2 id="lista-titulo" className="text-[15px] font-bold text-gray-900 dark:text-gray-100">Guias enviadas ao Faturamento</h2>
          <CardsSetor placar={placarSetores} ativo={filtros.setor} onEscolher={(s) => mudarFiltros({ ...filtros, setor: s })} />
          <BarraFiltros
            filtros={filtros}
            onFiltros={mudarFiltros}
            datas={datas}
            onDatas={(d) => { setDatas(d); setPagina(1); }}
            guias={guias}
            inicio={
              <>
                <CampoBusca
                  ref={campoBusca}
                  bipe
                  rotuloOculto
                  rotulo="Bipe a requisição (marca Recebido na hora) ou busque pelo paciente"
                  placeholder="Bipe a requisição ou busque pelo paciente"
                  valor={busca}
                  ocupado={bipador.naFila > 0}
                  onMudar={(v) => { bipador.mudar(v); setPagina(1); }}
                  onEnter={bipador.enter}
                />
                {bipador.naFila > 1 && <span className="text-xs text-blue-700">{bipador.naFila} bipes na fila…</span>}
              </>
            }
            fim={
              selecao.size > 0 && (
                <div className="ml-auto flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50 py-1 pl-3 pr-1 dark:border-blue-800 dark:bg-blue-900/30">
                  <span className="text-[13px] font-semibold text-blue-800 dark:text-blue-200">
                    {selecao.size} {selecao.size === 1 ? 'selecionada' : 'selecionadas'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void receber(visiveis.filter((g) => selecao.has(g.id)).map((g) => g.id), 'lote')}
                    disabled={ocupado === 'lote'}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {ocupado === 'lote' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
                    Marcar como recebidas
                  </button>
                  <button type="button" onClick={() => setSelecao(new Set())} className="min-h-[36px] px-2 text-[13px] font-semibold text-blue-600">
                    Limpar
                  </button>
                </div>
              )
            }
          />
          <AbasStatus aba={aba} contagem={contagem} onEscolher={(a) => { setAba(a); setPagina(1); }} />
        </div>

        <div role="status" aria-live="polite" className="space-y-1.5 px-5 empty:hidden [&:not(:empty)]:pt-3">
          {avisos.map((a, i) => (
            <p
              key={`${i}-${a.texto}`}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[13px] ${i > 0 ? 'opacity-70' : ''} ${
                a.tipo === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200'
              }`}
            >
              {a.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              {a.texto}
            </p>
          ))}
        </div>

        {erro && <p className="px-5 pt-3 text-sm text-red-600">{erro}</p>}

        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-600 dark:bg-gray-900/40 dark:text-gray-400">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input type="checkbox" className="checkbox-flow" checked={todasSelecionadas} ref={(el) => { if (el) el.indeterminate = algumasSelecionadas; }} onChange={alternarTodas} aria-label="Selecionar todas as guias da lista" />
                </th>
                <th className="py-2.5 pr-3">Requisição</th>
                <th className="py-2.5 pr-3">Paciente</th>
                <th className="py-2.5 pr-3">Convênio</th>
                <th className="py-2.5 pr-3">Clínica</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 pr-3">Observação</th>
              </tr>
            </thead>
            <tbody>
              {carregando && !guias.length && (
                <tr>
                  <td colSpan={COLUNAS} className="py-10 text-center text-gray-500">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin" />
                  </td>
                </tr>
              )}
              {!carregando && !visiveis.length && (
                <tr>
                  <td colSpan={COLUNAS} className="py-10 text-center text-gray-500">Nenhuma guia com esses filtros.</td>
                </tr>
              )}
              {grupos.map((grupo) => {
                const doEnvio = placarDoEnvio.get(grupo.chave);
                const pendentes = (doEnvio?.guias ?? []).filter((g) => g.status === 'aguardando').map((g) => g.id);
                return (
                  <React.Fragment key={grupo.chave}>
                    <CabecalhoEnvio
                      grupo={grupo}
                      placar={doEnvio?.placar ?? placar(grupo.guias)}
                      colunas={COLUNAS}
                      acao={
                        pendentes.length > 0 && (
                          <button
                            type="button"
                            className={`${BOTAO_SEC} min-h-[36px] px-2.5 text-[13px]`}
                            disabled={ocupado === grupo.chave}
                            onClick={() => void receber(pendentes, grupo.chave)}
                          >
                            {ocupado === grupo.chave ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
                            Receber {pendentes.length === 1 ? 'a pendente' : `as ${pendentes.length} pendentes`}
                          </button>
                        )
                      }
                    />
                    {grupo.guias.map((g) => {
                      const travada = g.status === 'recebido' && !supervisor;
                      return (
                        <tr key={g.id} className={`border-t border-gray-100 align-top hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700/40 ${selecao.has(g.id) ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}>
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              className="checkbox-flow mt-0.5"
                              checked={selecao.has(g.id)}
                              onChange={() => setSelecao((s) => { const n = new Set(s); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                              aria-label={`Selecionar ${g.cod_requisicao}`}
                            />
                          </td>
                          <td className="py-2.5 pr-3 font-semibold tabular-nums text-gray-900 dark:text-gray-100">{g.cod_requisicao}</td>
                          <td className="py-2.5 pr-3 text-gray-800 dark:text-gray-100">{g.paciente_nome ?? '—'}</td>
                          <td className="py-2.5 pr-3">
                            <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">{nomeConvenio(g)}</span>
                          </td>
                          <td className="py-2.5 pr-3 text-[13px] text-gray-800 dark:text-gray-200">{g.clinica_nome ? nomeClinica(g) : <span className="text-gray-400">—</span>}</td>
                          <td className="py-2.5 pr-3">
                            <div role="group" aria-label={`Status da requisição ${g.cod_requisicao}`} className="inline-flex gap-0.5 rounded-xl border border-gray-200 bg-white p-0.5 dark:border-gray-600 dark:bg-gray-800">
                              {SEGMENTOS.map((sg) => {
                                const ativo = g.status === sg.status;
                                return (
                                  <button
                                    key={sg.status}
                                    type="button"
                                    aria-pressed={ativo}
                                    disabled={ocupado === g.id || travada}
                                    onClick={() => clicarSegmento(g, sg.status)}
                                    title={travada ? 'Guia recebida: só o supervisor do Faturamento pode desmarcar' : ativo ? 'Clique de novo para desfazer' : undefined}
                                    className={`inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold disabled:cursor-not-allowed ${
                                      ativo ? sg.ativo : 'text-gray-600 hover:bg-gray-100 disabled:hover:bg-transparent dark:text-gray-300 dark:hover:bg-gray-700'
                                    } ${travada && !ativo ? 'opacity-40' : ''}`}
                                  >
                                    {travada && ativo && <Lock className="h-3 w-3" aria-hidden />}
                                    {sg.rotulo}
                                  </button>
                                );
                              })}
                            </div>
                            {g.conferida_em && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{`${g.conferida_por_nome ?? ''} · ${formatarDataHora(g.conferida_em)}`}</p>}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-gray-700 dark:text-gray-300">
                            {g.motivo && <p className="mb-1 text-sm">{g.motivo}</p>}
                            <SituacaoTarefa
                              guia={g}
                              ocupado={ocupado === g.id}
                              copiado={copiado}
                              onTentar={() => void tentarDeNovo(g)}
                              onIncerta={() => setConfirmarIncerta(g)}
                              onCopiar={() => void copiarTexto(g)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50 px-5 py-3 text-[13px] text-gray-600 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-400">
          <span>
            Mostrando {visiveis.length} de {contagem.todas} guias · {contagem.aguardando} aguardando conferência
          </span>
          <Paginacao pagina={paginaAtual} total={visiveis.length} porPagina={POR_PAGINA} onMudar={setPagina} />
        </div>
      </section>

      {motivoPara && (
        <MotivoDialog
          guia={motivoPara.guia}
          status={motivoPara.status}
          onCancelar={() => setMotivoPara(null)}
          onConfirmar={async (motivo, destino) => {
            const { guia, status } = motivoPara;
            setMotivoPara(null);
            await mudarStatus(guia, status, motivo, destino);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={confirmarIncerta !== null}
        title="Tarefa incerta no apLIS"
        message={
          <span>
            O pedido saiu, mas o apLIS não confirmou. Abra a requisição {confirmarIncerta?.cod_requisicao} no apLIS e confira se a tarefa
            já existe. Só tente de novo se ela <strong>não</strong> estiver lá, para não criar duas.
          </span>
        }
        confirmText="Conferi: não existe, criar"
        onCancel={() => setConfirmarIncerta(null)}
        onConfirm={() => {
          const g = confirmarIncerta;
          setConfirmarIncerta(null);
          if (g) void tentarDeNovo(g, true);
        }}
      />

      {configAberta && <ConfigGuiasModal onFechar={() => setConfigAberta(false)} />}
    </div>
  );
};

const SituacaoTarefa: React.FC<{
  guia: Guia;
  ocupado: boolean;
  copiado: string | null;
  onTentar: () => void;
  onIncerta: () => void;
  onCopiar: () => void;
}> = ({ guia: g, ocupado, copiado, onTentar, onIncerta, onCopiar }) => {
  const botao = 'inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2 py-1 font-medium hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700';
  const rotuloCopiar = copiado === g.id ? 'Texto copiado' : copiado === `erro:${g.id}` ? 'Não deu para copiar' : 'Copiar texto';
  const copiar = (
    <button type="button" className={botao} onClick={onCopiar}>
      <ClipboardCopy className="h-3.5 w-3.5" /> {rotuloCopiar}
    </button>
  );

  if (ehOcorrencia(g.status)) {
    if (g.tarefa_situacao === 'criada') return <p className="text-emerald-700 dark:text-emerald-300">Tarefa {g.tarefa_cod_aplis} aberta no apLIS</p>;
    if (g.tarefa_situacao === 'pendente') {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-amber-700 dark:text-amber-300">Tarefa sendo criada no apLIS</span>
          <button type="button" className={botao} onClick={onTentar} disabled={ocupado}>
            <RotateCcw className="h-3.5 w-3.5" /> Tentar de novo
          </button>
          {copiar}
        </div>
      );
    }
    if (g.tarefa_situacao === 'falhou') {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-red-700 dark:text-red-300">Tarefa não criada</span>
          <button type="button" className={botao} onClick={onTentar} disabled={ocupado}>
            <RotateCcw className="h-3.5 w-3.5" /> Tentar de novo
          </button>
          {copiar}
        </div>
      );
    }
    if (g.tarefa_situacao === 'incerta') {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-amber-700 dark:text-amber-300">Abra a tarefa no apLIS e confira</span>
          <button type="button" className={botao} onClick={onIncerta} disabled={ocupado}>
            <RotateCcw className="h-3.5 w-3.5" /> Tentar de novo
          </button>
          {copiar}
        </div>
      );
    }
  }
  if (g.status === 'recebido' && g.tarefa_situacao === 'criada') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-amber-700 dark:text-amber-300">Tarefa {g.tarefa_cod_aplis} ainda aberta no apLIS</span>
        <button type="button" className={botao} onClick={onTentar} disabled={ocupado}>
          <RotateCcw className="h-3.5 w-3.5" /> Concluir de novo
        </button>
      </div>
    );
  }
  if (g.tarefa_situacao === 'concluida') return <p className="text-gray-500">Tarefa {g.tarefa_cod_aplis} concluída no apLIS</p>;
  return null;
};

export default RecebimentoGuiasPage;
