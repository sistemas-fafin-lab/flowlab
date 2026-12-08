import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCopy, Loader2, RefreshCw, RotateCcw, Settings2 } from 'lucide-react';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { useAuth } from '../../../hooks/useAuth';
import { hasPermission } from '../../../utils/permissions';
import { biparGuia, ErroApiGuias, marcarGuia, marcarRecebidas, retentarTarefa, type ResultadoTarefa } from '../hooks/api';
import { useGuias } from '../hooks/useGuias';
import type { Guia } from '../types';
import { formatarDataHora, formatarHora, intervaloDoPeriodo, rotuloPeriodo, type Periodo } from '../utils/datas';
import { ehOcorrencia, motivoTransicaoInvalida, ROTULO_STATUS, type EscolhaDestino, type StatusGuia } from '../utils/dominio';
import { contarPorAba, conveniosDaLista, ehBipagem, filtrarPorAba, filtrarSemAba, nomeConvenio, type Aba } from '../utils/filtros';
import { montarMensagemTarefa } from '../utils/mensagemTarefa';
import {
  AbasStatus,
  BOTAO_SEC,
  BotaoExportar,
  CampoBusca,
  CARD,
  Paginacao,
  SeletorConvenio,
  SeletorPeriodo,
} from './compartilhados';
import ConfigGuiasModal from './ConfigGuiasModal';
import { exportarGuias } from './exportarGuias';
import MotivoDialog from './MotivoDialog';

// ============================================================================
// Faturamento → Recebimento de guias (spec situacao-guias-conferencia; protótipo
// .design-sync/ProtocoloGuias_Fat.html). A requisição entra sozinha quando a Admissão a
// admite; o Faturamento bipa (Enter com 13 dígitos) ou marca Recebido, Não recebido ou
// Devolvido. Não recebido/Devolvido pedem motivo e confirmação e abrem a tarefa no apLIS;
// receber a guia conclui a tarefa. Pendentes aparecem sempre; o período só limita Recebido.
// ============================================================================

const POR_PAGINA = 50;

type Aviso = { tipo: 'ok' | 'erro'; texto: string } | null;

function textoTarefa(t: ResultadoTarefa | null): string {
  if (!t) return '';
  if (t.desfecho === 'CRIADO') return ` ${t.mensagem}`;
  return ` Tarefa no apLIS: ${t.mensagem}`;
}

const SEGMENTOS: { status: StatusGuia; rotulo: string; ativo: string }[] = [
  { status: 'recebido', rotulo: 'Recebido', ativo: 'bg-emerald-600 text-white border-emerald-600' },
  { status: 'nao_recebido', rotulo: 'Não recebido', ativo: 'bg-orange-500 text-white border-orange-500' },
  { status: 'devolvido', rotulo: 'Devolvido', ativo: 'bg-red-600 text-white border-red-600' },
];

const RecebimentoGuiasPage: React.FC = () => {
  const { userProfile } = useAuth();
  const podeGerenciar = hasPermission(userProfile?.permissions ?? [], 'canGerenciarGuias');
  const [periodo, setPeriodo] = useState<Periodo>('7dias');
  const { guias, carregando, erro, ultimaLeitura, avisoLeitura, recarregar, substituir } = useGuias(periodo);
  const [aba, setAba] = useState<Aba>('aguardando');
  const [busca, setBusca] = useState('');
  const [convenio, setConvenio] = useState('');
  const [pagina, setPagina] = useState(1);
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<Aviso>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [motivoPara, setMotivoPara] = useState<{ guia: Guia; status: 'nao_recebido' | 'devolvido' } | null>(null);
  const [confirmarIncerta, setConfirmarIncerta] = useState<Guia | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [configAberta, setConfigAberta] = useState(false);
  const campoBusca = useRef<HTMLInputElement>(null);

  const intervalo = useMemo(() => intervaloDoPeriodo(periodo), [periodo]);
  const semAba = useMemo(
    () => filtrarSemAba(guias, { busca: ehBipagem(busca) ? '' : busca, convenio, intervalo, soDoLogin: null }),
    [guias, busca, convenio, intervalo],
  );
  const contagem = useMemo(() => contarPorAba(semAba), [semAba]);
  const visiveis = useMemo(() => filtrarPorAba(semAba, aba), [semAba, aba]);
  const convenios = useMemo(() => conveniosDaLista(guias), [guias]);
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(visiveis.length / POR_PAGINA)));
  const linhas = visiveis.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);
  const todasSelecionadas = visiveis.length > 0 && visiveis.every((g) => selecao.has(g.id));
  const algumasSelecionadas = !todasSelecionadas && visiveis.some((g) => selecao.has(g.id));

  const falhar = (e: unknown) => {
    const msg = e instanceof Error ? e.message : 'Não foi possível concluir a ação.';
    setAviso({ tipo: 'erro', texto: msg });
    if (e instanceof ErroApiGuias && e.status === 409) void recarregar();
  };

  const bipar = async () => {
    const cod = busca.trim();
    if (!ehBipagem(cod)) return;
    setOcupado('bipagem');
    try {
      const r = await biparGuia(cod);
      if (r.tipo === 'recebida' || r.tipo === 'ja_recebida') substituir(r.guia);
      const erroTarefa = r.tipo === 'recebida' && r.tarefa && r.tarefa.desfecho !== 'CRIADO';
      setAviso({ tipo: r.tipo === 'recebida' && !erroTarefa ? 'ok' : r.tipo === 'ja_recebida' ? 'ok' : 'erro', texto: r.mensagem });
      setBusca('');
    } catch (e) {
      falhar(e);
    } finally {
      setOcupado(null);
      campoBusca.current?.focus();
    }
  };

  const mudarStatus = async (g: Guia, novo: StatusGuia, motivo?: string, destino?: EscolhaDestino) => {
    setOcupado(g.id);
    try {
      const r = await marcarGuia(g, novo, motivo, destino);
      substituir(r.guia);
      setAviso({ tipo: r.tarefa && r.tarefa.desfecho !== 'CRIADO' ? 'erro' : 'ok', texto: `${g.cod_requisicao}: ${ROTULO_STATUS[novo]}.${textoTarefa(r.tarefa)}` });
    } catch (e) {
      falhar(e);
    } finally {
      setOcupado(null);
    }
  };

  const clicarSegmento = (g: Guia, alvo: StatusGuia) => {
    // Clicar de novo no status ativo desfaz (volta para Aguardando).
    const novo: StatusGuia = g.status === alvo ? 'aguardando' : alvo;
    const invalido = motivoTransicaoInvalida(g.status, novo, g.tarefa_situacao);
    if (invalido) {
      setAviso({ tipo: 'erro', texto: `${g.cod_requisicao}: ${invalido}` });
      return;
    }
    if (ehOcorrencia(novo)) {
      setMotivoPara({ guia: g, status: novo });
      return;
    }
    void mudarStatus(g, novo);
  };

  const receberSelecionadas = async () => {
    const ids = visiveis.filter((g) => selecao.has(g.id)).map((g) => g.id);
    if (!ids.length) return;
    setOcupado('lote');
    try {
      const r = await marcarRecebidas(ids);
      let texto = `${r.marcadas} ${r.marcadas === 1 ? 'guia marcada' : 'guias marcadas'} como Recebido.`;
      if (r.tarefasComFalha) texto += ` ${r.tarefasComFalha} tarefa(s) do apLIS não foram concluídas: tente de novo na linha.`;
      setAviso({ tipo: r.tarefasComFalha ? 'erro' : 'ok', texto });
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
      setAviso({ tipo: r.tarefa.desfecho === 'CRIADO' ? 'ok' : 'erro', texto: `${g.cod_requisicao}: ${r.tarefa.mensagem}` });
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
    `Envio: ${rotuloPeriodo(periodo)} (pendentes de qualquer data)`,
    convenio ? `Convênio: ${convenio}` : '',
    busca && !ehBipagem(busca) ? `Busca: ${busca}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500 dark:text-gray-400">Faturamento · Recebimento de guias</p>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Recebimento de guias</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600 dark:text-gray-400">
            A requisição entra aqui sozinha quando a Admissão aprova o cadastro. Marque cada uma como Recebido, Não recebido ou Devolvido.
          </p>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Vindas do sistema de admissão{ultimaLeitura ? ` · atualizado às ${formatarHora(ultimaLeitura)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO_SEC} onClick={() => void recarregar()} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <BotaoExportar desabilitado={!visiveis.length} onExportar={(f) => exportarGuias(f, 'recebimento', visiveis, descricaoFiltros)} />
          {podeGerenciar && (
            <button type="button" className={BOTAO_SEC} onClick={() => setConfigAberta(true)} aria-label="Configurar fontes e motivos">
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

      <section className={`${CARD} p-4`}>
        <h2 className="sr-only">Guias enviadas</h2>
        <AbasStatus aba={aba} contagem={contagem} onEscolher={(a) => { setAba(a); setPagina(1); }} />

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <CampoBusca
            ref={campoBusca}
            rotulo="Bipe a requisição ou busque pelo paciente"
            placeholder="Nº da requisição ou nome do paciente"
            valor={busca}
            onMudar={(v) => { setBusca(v); setAviso(null); setPagina(1); }}
            onEnter={() => void bipar()}
          />
          <SeletorConvenio convenios={convenios} valor={convenio} onMudar={(v) => { setConvenio(v); setPagina(1); }} />
          <SeletorPeriodo rotulo="Envio" periodo={periodo} onMudar={(p) => { setPeriodo(p); setPagina(1); }} />
          {ocupado === 'bipagem' && <Loader2 className="mb-3 h-5 w-5 animate-spin text-blue-600" aria-label="Bipando" />}
        </div>

        <div aria-live="polite" className="mt-3 min-h-[1.5rem]">
          {aviso && (
            <p className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${aviso.tipo === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-200'}`}>
              {aviso.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              {aviso.texto}
            </p>
          )}
        </div>

        {selecao.size > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:bg-blue-900/30 dark:text-blue-100">
            <span>{selecao.size} {selecao.size === 1 ? 'selecionada' : 'selecionadas'}</span>
            <button type="button" onClick={() => void receberSelecionadas()} disabled={ocupado === 'lote'} className="inline-flex min-h-[36px] items-center gap-2 rounded-lg bg-emerald-600 px-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
              {ocupado === 'lote' && <Loader2 className="h-4 w-4 animate-spin" />}
              Marcar como recebidas
            </button>
            <button type="button" onClick={() => setSelecao(new Set())} className="underline">
              Limpar
            </button>
          </div>
        )}

        {erro && <p className="mt-4 text-sm text-red-600">{erro}</p>}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
              <tr>
                <th className="w-10 py-2 pr-2">
                  <input type="checkbox" className="checkbox-flow" checked={todasSelecionadas} ref={(el) => { if (el) el.indeterminate = algumasSelecionadas; }} onChange={alternarTodas} aria-label="Selecionar todas as guias da lista" />
                </th>
                <th className="py-2 pr-3">Requisição</th>
                <th className="py-2 pr-3">Nome do paciente</th>
                <th className="py-2 pr-3">Data de envio</th>
                <th className="py-2 pr-3">Convênio</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Conferência</th>
                <th className="py-2">Observação</th>
              </tr>
            </thead>
            <tbody>
              {carregando && !guias.length && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-gray-500">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin" />
                  </td>
                </tr>
              )}
              {!carregando && !visiveis.length && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-gray-500">Nenhuma guia nesta situação.</td>
                </tr>
              )}
              {linhas.map((g) => (
                <tr key={g.id} className="border-b border-gray-100 align-top hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700/40">
                  <td className="py-3 pr-2">
                    <input
                      type="checkbox"
                      className="checkbox-flow mt-0.5"
                      checked={selecao.has(g.id)}
                      onChange={() => setSelecao((s) => { const n = new Set(s); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                      aria-label={`Selecionar ${g.cod_requisicao}`}
                    />
                  </td>
                  <td className="py-3 pr-3 font-mono text-gray-900 dark:text-gray-100">{g.cod_requisicao}</td>
                  <td className="py-3 pr-3 text-gray-900 dark:text-gray-100">{g.paciente_nome ?? '—'}</td>
                  <td className="py-3 pr-3 text-gray-700 dark:text-gray-300">
                    {g.admitida_em ? formatarDataHora(g.admitida_em) : <span className="text-gray-400">Incluída na bipagem</span>}
                    {g.admitida_por_nome && <span className="block text-xs text-gray-500">admitida por {g.admitida_por_nome}</span>}
                  </td>
                  <td className="py-3 pr-3 text-gray-700 dark:text-gray-300">{nomeConvenio(g)}</td>
                  <td className="py-3 pr-3">
                    <div role="group" aria-label={`Status de ${g.cod_requisicao}`} className="inline-flex overflow-hidden rounded-lg border border-gray-300 dark:border-gray-600">
                      {SEGMENTOS.map((s) => {
                        const ativo = g.status === s.status;
                        return (
                          <button
                            key={s.status}
                            type="button"
                            aria-pressed={ativo}
                            disabled={ocupado === g.id}
                            onClick={() => clicarSegmento(g, s.status)}
                            title={ativo ? 'Clique de novo para desfazer' : undefined}
                            className={`min-h-[36px] border-l px-2.5 text-xs font-semibold first:border-l-0 ${
                              ativo ? s.ativo : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                            }`}
                          >
                            {s.rotulo}
                          </button>
                        );
                      })}
                    </div>
                    {g.status === 'aguardando' && <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">Aguardando</span>}
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-600 dark:text-gray-400">
                    {g.conferida_em ? (
                      <>
                        {formatarDataHora(g.conferida_em)}
                        <span className="block">{g.conferida_por_nome}</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3 text-xs text-gray-700 dark:text-gray-300">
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
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600 dark:text-gray-400">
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
