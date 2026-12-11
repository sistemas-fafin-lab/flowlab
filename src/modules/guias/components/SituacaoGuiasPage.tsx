import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Eye, Info, Loader2, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { hasPermission } from '../../../utils/permissions';
import { enviarGuias, previaEnvio, setorDoMeuEnvio, type PreviaEnvio } from '../hooks/api';
import { useBipador } from '../hooks/useBipador';
import { datasPadrao, useGuias, useLoginAplis, type FiltroDatas } from '../hooks/useGuias';
import { formatarDataHora, resumoDias } from '../utils/datas';
import { ROTULO_SETOR, ROTULO_STATUS, type SetorGuia } from '../utils/dominio';
import {
  agruparPorEnvio,
  contarPorAba,
  FILTROS_VAZIOS,
  filtrarPorAba,
  filtrarSemAba,
  nomeClinica,
  nomeConvenio,
  oQueFazer,
  placar,
  placarPorSetor,
  precisamDeAtencao,
  resumoSetores,
  rotuloSetor,
  type Aba,
  type Filtros,
} from '../utils/filtros';
import {
  AbasStatus,
  AvisoPendentesAntes,
  BadgeStatus,
  BarraFiltros,
  BOTAO_SEC,
  BotaoExportar,
  CabecalhoEnvio,
  CampoBusca,
  CARD,
  CAMPO,
  Paginacao,
} from './compartilhados';
import { exportarGuias } from './exportarGuias';

// ============================================================================
// Operações → Situação das guias (spec situacao-guias-consulta; protótipo
// .design-sync/ProtocoloGuias_Fat (2).html). Dois blocos bem separados:
//   - "Enviar ao Faturamento" (só com canEnviarGuias): quem envia bipa as requisições, confere
//     a lista e clica em Enviar. Nada é gravado antes do Enviar; a lista fica guardada no navegador.
//   - "Consulta" (só leitura): o que todos os setores enviaram e o que o Faturamento conferiu, com
//     os mesmos filtros e a mesma divisão por setor do Recebimento de guias.
// ============================================================================

const POR_PAGINA = 50;
const COLUNAS = 6;

type Aviso = { tipo: 'ok' | 'erro' | 'info'; texto: string };

const COR_AVISO: Record<Aviso['tipo'], string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200',
  erro: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  info: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-200',
};

const Avisos: React.FC<{ avisos: Aviso[] }> = ({ avisos }) => (
  <div role="status" aria-live="polite" className="space-y-1.5">
    {avisos.map((a, i) => (
      <p key={`${i}-${a.texto}`} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[13px] ${i > 0 ? 'opacity-70' : ''} ${COR_AVISO[a.tipo]}`}>
        {a.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : a.tipo === 'info' ? <Info className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
        {a.texto}
      </p>
    ))}
  </div>
);

/** Bloco "Enviar ao Faturamento": bipe → prévia → lista deste envio → Enviar. */
const EnvioAtendimento: React.FC<{ userId: string }> = ({ userId }) => {
  const chave = `flowlab:guias-envio:${userId}`;
  const [rascunho, setRascunho] = useState<PreviaEnvio[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(chave) ?? '[]') as PreviaEnvio[];
    } catch {
      return [];
    }
  });
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [setor, setSetor] = useState<SetorGuia | null>(null);
  const avisar = useCallback((a: Aviso) => setAvisos((l) => [a, ...l].slice(0, 4)), []);

  useEffect(() => {
    localStorage.setItem(chave, JSON.stringify(rascunho));
  }, [chave, rascunho]);

  useEffect(() => {
    setorDoMeuEnvio().then(setSetor, () => undefined);
  }, []);

  const bipador = useBipador(
    async (cod) => {
      const linha = rascunho.findIndex((r) => r.cod === cod);
      if (linha >= 0) {
        avisar({ tipo: 'erro', texto: `A requisição ${cod} já está neste envio, na linha ${linha + 1}.` });
        return;
      }
      try {
        const { resultado: r, setor: doEnvio } = await previaEnvio(cod);
        setSetor(doEnvio);
        if ('mensagem' in r) {
          avisar({ tipo: 'erro', texto: r.mensagem });
          return;
        }
        setRascunho((l) => (l.some((x) => x.cod === cod) ? l : [...l, r.previa]));
        const p = r.previa;
        avisar({ tipo: 'ok', texto: `${[cod, p.paciente, p.clinica].filter(Boolean).join(' · ')} entrou neste envio${p.reenvio ? ' como reenvio' : ''}.` });
      } catch (e) {
        avisar({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Não foi possível conferir a requisição.' });
      }
    },
    (digitos) => avisar({ tipo: 'erro', texto: `O leitor mandou ${digitos.length} dígitos (${digitos}): o nº da requisição tem 13. Confira a etiqueta ou digite o número.` }),
  );

  const enviar = async () => {
    if (!rascunho.length) return;
    setEnviando(true);
    try {
      const r = await enviarGuias(rascunho.map((x) => x.cod));
      setSetor(r.setor);
      const total = r.enviadas + r.reenviadas;
      let texto = `Envio de ${total} ${total === 1 ? 'guia registrado' : 'guias registrado'} como ${ROTULO_SETOR[r.setor]}${r.reenviadas ? ` (${r.reenviadas} reenvio${r.reenviadas === 1 ? '' : 's'})` : ''}. Elas já aparecem na Consulta como Aguardando.`;
      if (r.recusadas.length) texto += ` Não entraram: ${r.recusadas.map((x) => `${x.cod} (${x.motivo})`).join('; ')}`;
      avisar({ tipo: r.recusadas.length ? 'erro' : 'ok', texto });
      setRascunho([]);
    } catch (e) {
      avisar({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Não foi possível enviar.' });
    } finally {
      setEnviando(false);
    }
  };

  const n = rascunho.length;
  return (
    <section aria-labelledby="envio-titulo" className={`${CARD} flex flex-col gap-4 border-2 border-blue-200 p-5 dark:border-blue-800`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Send className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 id="envio-titulo" className="text-lg font-bold text-gray-900 dark:text-gray-100">Enviar ao Faturamento</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Setor de origem: {setor ? ROTULO_SETOR[setor] : '…'} · Destino: Faturamento
            </p>
          </div>
        </div>
        <span className="rounded-full bg-blue-600 px-3 py-1 text-xs font-bold text-white">Só o que você bipa aqui é enviado</span>
      </div>

      <div className="flex flex-col gap-2">
        <CampoBusca bipe rotulo="Bipar requisição para enviar" placeholder="Bipe ou digite o número da requisição" valor={bipador.valor} ocupado={bipador.naFila > 0} onMudar={bipador.mudar} onEnter={bipador.enter} />
        <p className="text-xs text-gray-500">Paciente, convênio e clínica vêm do apLIS. O que o sistema de Admissão confirma como enviado já vai sozinho: não precisa bipar.</p>
        <Avisos avisos={avisos} />
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
          Neste envio <span className="font-normal text-gray-500">· ainda não enviado</span>
        </h3>
        <span className="text-xs text-gray-600 dark:text-gray-400">
          {n} {n === 1 ? 'guia bipada' : 'guias bipadas'}
        </span>
      </div>
      {n === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500 dark:border-gray-600">Nenhuma guia bipada. Bipe a primeira requisição do próximo envio.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-600 dark:bg-gray-900/40 dark:text-gray-400">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="py-2 pr-3">Requisição</th>
                <th className="py-2 pr-3">Paciente</th>
                <th className="py-2 pr-3">Convênio</th>
                <th className="py-2 pr-3">Clínica</th>
                <th className="py-2 pr-3">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody className="text-gray-900 dark:text-gray-100">
              {rascunho.map((r, i) => (
                <tr key={r.cod} className="border-t border-gray-100 dark:border-gray-700">
                  <td className="px-3 py-2 text-gray-500">{i + 1}</td>
                  <td className="py-2 pr-3 font-semibold tabular-nums">{r.cod}</td>
                  <td className="py-2 pr-3">
                    {r.paciente ?? '—'}
                    {r.reenvio && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Reenvio</span>}
                  </td>
                  <td className="py-2 pr-3 text-gray-700 dark:text-gray-300">{r.convenio ?? '—'}</td>
                  <td className="py-2 pr-3 text-gray-700 dark:text-gray-300">{r.clinica ?? '—'}</td>
                  <td className="py-2 pr-3 text-right">
                    <button
                      type="button"
                      aria-label={`Tirar ${r.cod} deste envio`}
                      onClick={() => {
                        setRascunho((l) => l.filter((x) => x.cod !== r.cod));
                        avisar({ tipo: 'info', texto: `${r.cod}${r.paciente ? ` · ${r.paciente}` : ''} saiu deste envio.` });
                      }}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-gray-600 dark:text-gray-400">Nada sai daqui até você clicar em Enviar. Depois, as guias aparecem na Consulta como Aguardando.</span>
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={!n || enviando}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {n ? `Enviar ${n} ${n === 1 ? 'guia' : 'guias'} ao Faturamento` : 'Enviar ao Faturamento'}
        </button>
      </div>
    </section>
  );
};

const SituacaoGuiasPage: React.FC = () => {
  const { user, userProfile } = useAuth();
  const podeEnviar = hasPermission(userProfile?.permissions ?? [], 'canEnviarGuias');
  const podeConsultar = ['canViewSituacaoGuias', 'canConferirGuias', 'canGerenciarGuias'].some((p) => hasPermission(userProfile?.permissions ?? [], p));
  const loginAplis = useLoginAplis(user?.id);
  const [datas, setDatas] = useState<FiltroDatas>(datasPadrao);
  const { guias, carregando, erro, avisoLeitura, pendentesAntes, recarregar } = useGuias(datas);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  const [aba, setAba] = useState<Aba>('todas');
  const [soMinhas, setSoMinhas] = useState(false);
  const [pagina, setPagina] = useState(1);

  const soDoLogin = soMinhas && loginAplis ? loginAplis : null;
  const comLogin = { ...filtros, soDoLogin };
  const semSetor = useMemo(() => filtrarSemAba(guias, { ...comLogin, busca: '', setor: 'todos' }), [guias, filtros, soDoLogin]); // eslint-disable-line react-hooks/exhaustive-deps
  const placarSetores = useMemo(() => placarPorSetor(semSetor), [semSetor]);
  const semAba = useMemo(() => filtrarSemAba(guias, comLogin), [guias, filtros, soDoLogin]); // eslint-disable-line react-hooks/exhaustive-deps
  const contagem = useMemo(() => contarPorAba(semAba), [semAba]);
  const visiveis = useMemo(() => agruparPorEnvio(filtrarPorAba(semAba, aba)).flatMap((g) => g.guias), [semAba, aba]);
  const placarDoEnvio = useMemo(() => new Map(agruparPorEnvio(guias).map((g) => [g.chave, placar(g.guias)])), [guias]);
  const atencao = useMemo(
    () =>
      precisamDeAtencao(guias).filter(
        (g) => (!soDoLogin || (g.admitida_por_login ?? '').toLowerCase() === soDoLogin.toLowerCase()) && (!podeEnviar || soDoLogin || g.setor === 'atendimento'),
      ),
    [guias, soDoLogin, podeEnviar],
  );
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(visiveis.length / POR_PAGINA)));
  const grupos = useMemo(() => agruparPorEnvio(visiveis.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)), [visiveis, paginaAtual]);

  const mudarFiltros = (f: Filtros) => {
    setFiltros(f);
    setPagina(1);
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
    filtros.busca ? `Busca: ${filtros.busca}` : '',
    soDoLogin ? `Só as admitidas por ${soDoLogin}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Situação das guias</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600 dark:text-gray-400">
            {podeEnviar
              ? 'Em cima você bipa e envia guias ao Faturamento. Embaixo você só consulta o que o Faturamento já conferiu.'
              : 'Veja o que foi enviado ao Faturamento e o que ele já conferiu.'}
          </p>
        </div>
      </header>

      {podeEnviar && user && <EnvioAtendimento userId={user.id} />}

      {podeConsultar && (
        <section aria-labelledby="consulta-titulo" className="flex flex-col gap-4 rounded-3xl border border-gray-200 bg-gray-50/60 p-4 dark:border-gray-700 dark:bg-gray-900/30">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                <Eye className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <h2 id="consulta-titulo" className="text-lg font-bold text-gray-900 dark:text-gray-100">Consulta</h2>
                <p className="text-sm text-gray-600 dark:text-gray-400">O que os setores enviaram e o que o Faturamento já conferiu.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-200 px-3 py-1 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                <Eye className="h-3.5 w-3.5" /> Só consulta · nada aqui é enviado
              </span>
              <button type="button" className={BOTAO_SEC} onClick={() => void recarregar()} disabled={carregando}>
                <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
              <BotaoExportar desabilitado={!visiveis.length} onExportar={(f) => exportarGuias(f, 'consulta', visiveis, descricaoFiltros)} />
            </div>
          </div>

          {avisoLeitura && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              <AlertCircle className="h-4 w-4" /> {avisoLeitura}
            </div>
          )}
          {erro && <p className="text-sm text-red-600">{erro}</p>}

          {atencao.length > 0 && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div className="flex flex-col gap-1">
                <p className="font-semibold">
                  {atencao.length} {atencao.length === 1 ? 'guia precisa' : 'guias precisam'} de atenção
                </p>
                {atencao.map((a) => (
                  <p key={a.id}>
                    <span className="font-mono font-semibold">{a.cod_requisicao}</span> · {a.paciente_nome ?? '—'} · {a.status === 'devolvido' ? 'devolvida' : 'não recebida'}
                    {a.motivo ? `: ${a.motivo}` : ''}. {oQueFazer(a.status, podeEnviar && a.setor === 'atendimento')}
                  </p>
                ))}
              </div>
            </div>
          )}

          <BarraFiltros
            filtros={filtros}
            onFiltros={mudarFiltros}
            datas={datas}
            onDatas={(d) => { setDatas(d); setPagina(1); }}
            guias={guias}
            inicio={
              <>
                <CampoBusca rotuloOculto rotulo="Buscar requisição ou paciente na consulta" placeholder="Buscar requisição ou paciente" valor={filtros.busca} onMudar={(v) => mudarFiltros({ ...filtros, busca: v })} />
                <select aria-label="Setor" className={`${CAMPO} font-medium`} value={filtros.setor} onChange={(e) => mudarFiltros({ ...filtros, setor: e.target.value as Filtros['setor'] })}>
                  <option value="todos">Todos os setores</option>
                  <option value="admissao">{ROTULO_SETOR.admissao}</option>
                  <option value="atendimento">{ROTULO_SETOR.atendimento}</option>
                  {placarSetores.sem.enviadas > 0 && <option value="sem">{ROTULO_SETOR.sem}</option>}
                </select>
              </>
            }
            extra={
              loginAplis && (
                <label className="col-span-full flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" className="checkbox-flow" checked={soMinhas} onChange={(e) => { setSoMinhas(e.target.checked); setPagina(1); }} />
                  Só as que eu admiti
                </label>
              )
            }
          />
          <AvisoPendentesAntes quantidade={pendentesAntes} onVer={() => setDatas((d) => ({ ...d, envioDe: '', envioAte: '' }))} />

          <section className={`${CARD} overflow-hidden`}>
            <h3 className="sr-only">Guias enviadas e situação no Faturamento</h3>
            <div className="flex flex-wrap items-end justify-between gap-x-4 px-4">
              <AbasStatus aba={aba} contagem={contagem} onEscolher={(x) => { setAba(x); setPagina(1); }} />
              <span className="pb-3 text-xs text-gray-600 dark:text-gray-400">{resumoSetores(placarSetores)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="bg-gray-50 text-xs font-semibold text-gray-600 dark:bg-gray-900/40 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2.5">Requisição</th>
                    <th className="py-2.5 pr-3">Paciente</th>
                    <th className="py-2.5 pr-3">Convênio</th>
                    <th className="py-2.5 pr-3">Clínica</th>
                    <th className="py-2.5 pr-3">Status no Faturamento</th>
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
                  {grupos.map((grupo) => (
                    <React.Fragment key={grupo.chave}>
                      <CabecalhoEnvio grupo={grupo} placar={placarDoEnvio.get(grupo.chave) ?? placar(grupo.guias)} colunas={COLUNAS} />
                      {grupo.guias.map((g) => (
                        <tr key={g.id} className="border-t border-gray-100 align-top dark:border-gray-700">
                          <td className="px-3 py-2.5 font-semibold tabular-nums text-gray-900 dark:text-gray-100">{g.cod_requisicao}</td>
                          <td className="py-2.5 pr-3 text-gray-900 dark:text-gray-100">{g.paciente_nome ?? '—'}</td>
                          <td className="py-2.5 pr-3 text-gray-700 dark:text-gray-300">{nomeConvenio(g)}</td>
                          <td className="py-2.5 pr-3 text-gray-700 dark:text-gray-300">{g.clinica_nome ? nomeClinica(g) : '—'}</td>
                          <td className="py-2.5 pr-3">
                            <BadgeStatus status={g.status} />
                            {g.conferida_em && <p className="mt-1 text-xs text-gray-500">{`${g.conferida_por_nome ?? ''} · ${formatarDataHora(g.conferida_em)}`}</p>}
                          </td>
                          <td className="py-2.5 pr-3 text-sm text-gray-700 dark:text-gray-300">{g.motivo ?? '—'}</td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50 px-5 py-3 text-[13px] text-gray-600 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-400">
              <span>
                Mostrando {visiveis.length} de {contagem.todas} guias · {contagem.aguardando} aguardando o Faturamento
              </span>
              <Paginacao pagina={paginaAtual} total={visiveis.length} porPagina={POR_PAGINA} onMudar={setPagina} />
            </div>
          </section>
        </section>
      )}
    </div>
  );
};

export default SituacaoGuiasPage;
