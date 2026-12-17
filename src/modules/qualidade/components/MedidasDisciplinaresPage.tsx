// Medidas Disciplinares por setor (openspec qualidade-medidas-disciplinares-ia):
// a escada progressiva de cada departamento do RH, a janela de reincidência e
// as pastas de POP do Notion que a IA consulta ao classificar. Edição só com
// canManageQualidade.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, BookOpen, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { departamentosOpcoes } from '../ocorrenciaRegistros.js';
import {
  definirPopCriterios, desativarDegrau, JANELA_PADRAO, lerPopCriterios, listarConfigs, listarDegraus, listarPastasPop,
  listarPopsDaPasta, salvarConfig, salvarDegrau, sincronizarPops, type Degrau, type DegrauNovo,
} from '../medidasDisciplinares.js';
import { CLASSIFICACOES, formatarDataHora } from '../domain/ocorrenciaRegistro.js';
import { useCanManageQualidade } from '../hooks/useCanManageQualidade.js';
import { DrawerLateral } from '../../../components/ui/DrawerLateral.js';
import { ErrorState } from './ui/ErrorState.js';
import { Skeleton } from './ui/Skeleton.js';
import { Pilula, TEXTO_FRACO, TOM } from './ui/tons.js';
import { BTN_PERIGO, BTN_PRIMARIO, BTN_SECUNDARIO, CAMPO, Erro, mensagemErro, ROTULO } from './registros/ui.js';

const tomDoRisco = (r: string) => CLASSIFICACOES.find((c) => c.valor === r) ?? CLASSIFICACOES[0];

/** A escada: cada degrau sobe um passo à direita; a faixa à esquerda tem a cor do risco mínimo. */
function Escada({ degraus, canManage, aoEditar }: { degraus: Degrau[]; canManage: boolean; aoEditar: (d: Degrau) => void }) {
  return (
    <ol className="space-y-1.5" aria-label="Escada de medidas, da mais leve à mais grave">
      {degraus.map((d, i) => {
        const risco = tomDoRisco(d.risco_minimo);
        return (
          <li key={d.id} style={{ marginLeft: `min(${i * 2.25}rem, ${i * 8}%)` }}>
            <div className={`flex items-start gap-3 rounded-r-xl rounded-l-md border border-gray-100 bg-white py-2.5 pl-3 pr-2 text-slate-700 dark:border-white/10 dark:bg-gray-800 dark:text-slate-300 ${TOM[risco.tom].faixa}`}>
              <span className="w-6 flex-none pt-0.5 text-right text-lg font-bold tabular-nums text-slate-400 dark:text-slate-500">{d.ordem}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-800 dark:text-slate-100">{d.nome}</p>
                <p className={`text-xs ${TEXTO_FRACO}`}>
                  {d.reincidencias_a_partir === 0 ? 'Já na primeira ocorrência' : `A partir de ${d.reincidencias_a_partir} reincidência(s)`}, risco{' '}
                  <span className={TOM[risco.tom].texto}>{risco.rotulo.toLowerCase()}</span> ou maior
                </p>
                {d.descricao && <p className="mt-1 text-sm">{d.descricao}</p>}
              </div>
              {canManage && (
                <button
                  type="button"
                  aria-label={`Editar ${d.nome}`}
                  onClick={() => aoEditar(d)}
                  className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-slate-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-white/5"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function DrawerDegrau({
  inicial, departamentoNome, ordensUsadas, aoFechar, aoSalvar,
}: {
  inicial: DegrauNovo;
  departamentoNome: string;
  ordensUsadas: number[];
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const [d, setD] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ordemRepetida = ordensUsadas.includes(d.ordem);
  const valido = d.nome.trim() && d.ordem > 0 && d.reincidencias_a_partir >= 0 && !ordemRepetida;

  async function executar(acao: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try { await acao(); aoSalvar(); } catch (e) { setErro(mensagemErro(e)); setOcupado(false); }
  }

  return (
    <DrawerLateral
      titulo={inicial.id ? 'Editar degrau' : 'Novo degrau'}
      subtitulo={departamentoNome}
      aoFechar={aoFechar}
      footer={
        <div className="space-y-2 border-t border-gray-100 bg-gray-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/5 sm:px-6">
          <Erro texto={erro} />
          <div className="flex flex-wrap justify-end gap-2">
            {inicial.id && (
              <button type="button" className={`${BTN_PERIGO} mr-auto`} disabled={ocupado} onClick={() => executar(() => desativarDegrau(inicial.id!))}>
                <Trash2 className="h-4 w-4" aria-hidden />
                Remover da escada
              </button>
            )}
            <button type="button" className={BTN_SECUNDARIO} disabled={ocupado} onClick={aoFechar}>Cancelar</button>
            <button type="button" className={BTN_PRIMARIO} disabled={ocupado || !valido} onClick={() => executar(() => salvarDegrau({ ...d, nome: d.nome.trim(), descricao: d.descricao?.trim() || null }))}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar degrau
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 px-4 py-4 sm:px-6">
        <label className={ROTULO}>
          Nome da medida
          <input className={CAMPO} value={d.nome} placeholder="Ex.: Advertência escrita" onChange={(e) => setD({ ...d, nome: e.target.value })} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={ROTULO}>
            Ordem na escada
            <input type="number" min={1} className={CAMPO} value={d.ordem} onChange={(e) => setD({ ...d, ordem: Number(e.target.value) })} />
            {ordemRepetida && <span className={`text-xs ${TOM.amber.texto}`}>Já existe um degrau nessa ordem.</span>}
          </label>
          <label className={ROTULO}>
            Reincidências a partir de
            <input type="number" min={0} className={CAMPO} value={d.reincidencias_a_partir} onChange={(e) => setD({ ...d, reincidencias_a_partir: Number(e.target.value) })} />
          </label>
        </div>
        <div>
          <span className={ROTULO}>Risco mínimo</span>
          <div className="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Risco mínimo">
            {CLASSIFICACOES.map((c) => (
              <button
                key={c.valor}
                type="button"
                role="radio"
                aria-checked={d.risco_minimo === c.valor}
                onClick={() => setD({ ...d, risco_minimo: c.valor })}
                className={`rounded-lg border px-3 py-1 text-xs font-medium ${
                  d.risco_minimo === c.valor ? `${TOM[c.tom].pilula} ${TOM[c.tom].anel}` : 'border-gray-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                }`}
              >
                {c.rotulo}
              </button>
            ))}
          </div>
        </div>
        <label className={ROTULO}>
          Quando aplicar
          <textarea className={CAMPO} rows={3} value={d.descricao ?? ''} onChange={(e) => setD({ ...d, descricao: e.target.value })} />
        </label>
        <p className={`text-xs ${TEXTO_FRACO}`}>
          A IA conta as reincidências nos últimos meses da janela do setor: o mesmo motivo vale 1 e cada 2 de outros motivos valem 1.
        </p>
      </div>
    </DrawerLateral>
  );
}

function DrawerFontes({
  departamentoId, departamentoNome, aoFechar, aoSalvar,
}: { departamentoId: string; departamentoNome: string; aoFechar: () => void; aoSalvar: () => void }) {
  const queryClient = useQueryClient();
  const { data: configs } = useQuery({ queryKey: ['qa-medidas-config'], queryFn: listarConfigs });
  const { data: pastas } = useQuery({ queryKey: ['qa-pops-pastas'], queryFn: listarPastasPop });
  const { data: criterios } = useQuery({ queryKey: ['qa-pop-criterios'], queryFn: lerPopCriterios });
  const atual = configs?.find((c) => c.departamento_id === departamentoId);
  const [janela, setJanela] = useState(JANELA_PADRAO);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [pastaCriterios, setPastaCriterios] = useState('');
  const [popCriterios, setPopCriterios] = useState('');
  const [sync, setSync] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!configs) return;
    setJanela(atual?.janela_meses ?? JANELA_PADRAO);
    setSelecionadas(atual?.pastas_pop ?? []);
  }, [configs, atual]);
  useEffect(() => {
    setPastaCriterios(criterios?.pasta_id ?? '');
    setPopCriterios(criterios?.notion_page_id ?? '');
  }, [criterios]);

  const { data: popsDaPasta } = useQuery({
    queryKey: ['qa-pops-da-pasta', pastaCriterios],
    queryFn: () => listarPopsDaPasta(pastaCriterios),
    enabled: !!pastaCriterios,
  });

  async function sincronizar() {
    setErro(null);
    setSync('Lendo o Notion…');
    try {
      const r = await sincronizarPops((p) => setSync(`${p.total - p.pendentes} de ${p.total} POPs copiados…`));
      setSync(`${r.total} POPs em dia${r.desativados ? `, ${r.desativados} removidos do Notion` : ''}.`);
      void queryClient.invalidateQueries({ queryKey: ['qa-pops-pastas'] });
    } catch (e) {
      setErro(mensagemErro(e));
      setSync(null);
    }
  }

  async function salvar() {
    setOcupado(true);
    setErro(null);
    try {
      await salvarConfig({ departamento_id: departamentoId, janela_meses: janela, pastas_pop: selecionadas });
      if ((popCriterios || null) !== (criterios?.notion_page_id ?? null)) await definirPopCriterios(popCriterios || null);
      aoSalvar();
    } catch (e) {
      setErro(mensagemErro(e));
      setOcupado(false);
    }
  }

  return (
    <DrawerLateral
      titulo="Reincidência e POPs"
      subtitulo={departamentoNome}
      aoFechar={aoFechar}
      footer={
        <div className="space-y-2 border-t border-gray-100 bg-gray-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/5 sm:px-6">
          <Erro texto={erro} />
          <div className="flex justify-end gap-2">
            <button type="button" className={BTN_SECUNDARIO} disabled={ocupado} onClick={aoFechar}>Cancelar</button>
            <button type="button" className={BTN_PRIMARIO} disabled={ocupado || janela < 1} onClick={() => void salvar()}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 px-4 py-4 sm:px-6">
        <label className={ROTULO}>
          Janela de reincidência (meses)
          <input type="number" min={1} max={120} className={`${CAMPO} max-w-[8rem]`} value={janela} onChange={(e) => setJanela(Number(e.target.value))} />
          <span className={`text-xs ${TEXTO_FRACO}`}>Ocorrências mais antigas que isso não contam como reincidência.</span>
        </label>

        <fieldset>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">Pastas de POP do setor</legend>
            <button type="button" className={BTN_SECUNDARIO} disabled={!!sync && !sync.includes('em dia')} onClick={() => void sincronizar()}>
              <RefreshCw className={`h-4 w-4 ${sync && !sync.includes('em dia') ? 'animate-spin' : ''}`} aria-hidden />
              Sincronizar POPs
            </button>
          </div>
          {sync && <p className={`mt-1 text-xs ${TEXTO_FRACO}`} aria-live="polite">{sync}</p>}
          {pastas && !pastas.length && (
            <p className={`mt-2 text-sm ${TEXTO_FRACO}`}>Nenhum POP copiado do Notion ainda. Clique em Sincronizar POPs.</p>
          )}
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">
            {pastas?.map((p) => (
              <li key={p.pasta_id}>
                <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-white/5">
                  <input
                    type="checkbox"
                    checked={selecionadas.includes(p.pasta_id)}
                    onChange={(e) => setSelecionadas((s) => (e.target.checked ? [...s, p.pasta_id] : s.filter((x) => x !== p.pasta_id)))}
                  />
                  <span className="flex-1 text-slate-800 dark:text-slate-100">{p.pasta}</span>
                  <span className={`text-xs ${TEXTO_FRACO}`}>
                    {p.total} POP(s){p.sincronizado_em && ` · ${formatarDataHora(p.sincronizado_em)}`}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <fieldset className="space-y-2 rounded-xl border border-gray-100 p-3 dark:border-white/10">
          <legend className="px-1 text-sm font-semibold text-slate-800 dark:text-slate-100">POP de critérios de risco</legend>
          <p className={`text-xs ${TEXTO_FRACO}`}>Vale para todos os setores: a IA sempre lê este POP antes de classificar.</p>
          <select className={CAMPO} aria-label="Pasta do POP de critérios" value={pastaCriterios} onChange={(e) => { setPastaCriterios(e.target.value); setPopCriterios(''); }}>
            <option value="">Nenhum</option>
            {pastas?.map((p) => <option key={p.pasta_id} value={p.pasta_id}>{p.pasta}</option>)}
          </select>
          {pastaCriterios && (
            <select className={CAMPO} aria-label="POP de critérios" value={popCriterios} onChange={(e) => setPopCriterios(e.target.value)}>
              <option value="">Selecione o POP</option>
              {popsDaPasta?.map((p) => <option key={p.notion_page_id} value={p.notion_page_id}>{p.titulo}</option>)}
            </select>
          )}
        </fieldset>
      </div>
    </DrawerLateral>
  );
}

export function MedidasDisciplinares() {
  const canManage = useCanManageQualidade();
  const queryClient = useQueryClient();
  const departamentos = useQuery({ queryKey: ['oc-departamentos'], queryFn: departamentosOpcoes });
  const degraus = useQuery({ queryKey: ['qa-medidas'], queryFn: listarDegraus });
  const configs = useQuery({ queryKey: ['qa-medidas-config'], queryFn: listarConfigs });
  const pastas = useQuery({ queryKey: ['qa-pops-pastas'], queryFn: listarPastasPop });
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [editando, setEditando] = useState<DegrauNovo | null>(null);
  const [fontes, setFontes] = useState(false);

  const escadas = useMemo(() => {
    const m = new Map<string, Degrau[]>();
    for (const d of degraus.data ?? []) if (d.ativo) m.set(d.departamento_id, [...(m.get(d.departamento_id) ?? []), d]);
    for (const l of m.values()) l.sort((a, b) => a.ordem - b.ordem);
    return m;
  }, [degraus.data]);

  const depId = selecionado ?? departamentos.data?.[0]?.id ?? null;
  const dep = departamentos.data?.find((d) => d.id === depId);
  const escada = (depId && escadas.get(depId)) || [];
  const config = configs.data?.find((c) => c.departamento_id === depId);
  const pastasDoDep = (pastas.data ?? []).filter((p) => config?.pastas_pop.includes(p.pasta_id));

  const recarregar = () => {
    setEditando(null);
    setFontes(false);
    void queryClient.invalidateQueries({ queryKey: ['qa-medidas'] });
    void queryClient.invalidateQueries({ queryKey: ['qa-medidas-config'] });
    void queryClient.invalidateQueries({ queryKey: ['qa-pop-criterios'] });
  };

  const erro = departamentos.isError || degraus.isError || configs.isError;
  const carregando = departamentos.isLoading || degraus.isLoading || configs.isLoading;

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <Link to="/qualidade/riscos" className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline dark:text-blue-400">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Riscos
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">Medidas Disciplinares</h1>
        <p className="text-sm text-gray-600 dark:text-slate-400">
          A escada de cada setor, da medida mais leve à mais grave. A IA sugere o degrau ao classificar uma ocorrência; quem decide é a Qualidade.
        </p>
      </div>

      {carregando && <Skeleton className="h-80" />}
      {erro && <ErrorState titulo="Não foi possível carregar as medidas" aoTentarNovamente={() => { void departamentos.refetch(); void degraus.refetch(); void configs.refetch(); }} />}

      {!carregando && !erro && departamentos.data && (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Setores" className="glass-surface h-fit overflow-hidden rounded-2xl text-slate-700 dark:text-slate-300">
            <ul className="max-h-[70vh] overflow-y-auto py-1">
              {departamentos.data.map((d) => {
                const n = escadas.get(d.id)?.length ?? 0;
                const ativo = d.id === depId;
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      aria-current={ativo || undefined}
                      onClick={() => setSelecionado(d.id)}
                      className={`flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm ${
                        ativo ? 'bg-blue-500/10 font-semibold text-blue-700 dark:text-blue-300' : 'hover:bg-gray-50 dark:hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{d.nome}</span>
                      {n ? <span className={`text-xs tabular-nums ${TEXTO_FRACO}`}>{n}</span> : <AlertTriangle className="h-3.5 w-3.5 flex-none text-amber-500" aria-label="Sem escada" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {dep && (
            <section className="glass-surface space-y-5 rounded-2xl p-5 text-slate-700 dark:text-slate-300">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">{dep.nome}</h2>
                  <p className={`text-sm ${TEXTO_FRACO}`}>Reincidência contada nos últimos {config?.janela_meses ?? JANELA_PADRAO} meses</p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    className={BTN_PRIMARIO}
                    onClick={() => {
                      const ultimo = escada[escada.length - 1];
                      setEditando({
                        departamento_id: dep.id, nome: '', ordem: (ultimo?.ordem ?? 0) + 1, descricao: null,
                        reincidencias_a_partir: ultimo ? ultimo.reincidencias_a_partir + 1 : 0,
                        risco_minimo: ultimo?.risco_minimo ?? 'baixo',
                      });
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                    Adicionar degrau
                  </button>
                )}
              </header>

              {escada.length ? (
                <Escada degraus={escada} canManage={canManage} aoEditar={(d) => setEditando(d)} />
              ) : (
                <p className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${TOM.amber.pilula}`}>
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
                  Sem escada: a IA não sugerirá medida para colaboradores deste setor. {canManage && 'Adicione o primeiro degrau.'}
                </p>
              )}

              <div className="border-t border-gray-100 pt-4 dark:border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    <BookOpen className="h-4 w-4" aria-hidden />
                    POPs que a IA consulta
                  </h3>
                  {canManage && (
                    <button type="button" className={BTN_SECUNDARIO} onClick={() => setFontes(true)}>
                      Configurar
                    </button>
                  )}
                </div>
                {pastasDoDep.length ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {pastasDoDep.map((p) => (
                      <Pilula key={p.pasta_id} tom="indigo">
                        {p.pasta} · {p.total}
                      </Pilula>
                    ))}
                  </div>
                ) : (
                  <p className={`mt-1 text-sm ${TEXTO_FRACO}`}>Nenhuma pasta ligada. A IA usa só o histórico e o POP de critérios.</p>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {editando && dep && (
        <DrawerDegrau
          inicial={editando}
          departamentoNome={dep.nome}
          ordensUsadas={escada.filter((d) => d.id !== editando.id).map((d) => d.ordem)}
          aoFechar={() => setEditando(null)}
          aoSalvar={recarregar}
        />
      )}
      {fontes && dep && <DrawerFontes departamentoId={dep.id} departamentoNome={dep.nome} aoFechar={() => setFontes(false)} aoSalvar={recarregar} />}
    </div>
  );
}
