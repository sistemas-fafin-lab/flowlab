// /minhas-ocorrencias: aberta a qualquer usuário logado. Mostra só as seções que
// se aplicam: Do meu setor (supervisor), Para minha ciência (colaborador) e
// Aguardando a Diretoria. Quem vê o quê é decidido no banco (RLS e
// qa_oc_minhas_ciencias); aqui só se separa por papel.

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, FileText, Loader2, PenLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import { hasPermission } from '../../../../utils/permissions';
import {
  abrirAnexo,
  concluirResolucao,
  devolverQualidade,
  enviarCiencia,
  gerarTermo,
  listarRegistros,
  meuColaboradorId,
  minhasCiencias,
  registrarRecusa,
  salvarManifestacao,
  salvarResolucao,
  salvarTratativa,
  type MinhaCiencia,
  type Registro,
} from '../../ocorrenciaRegistros.js';
import {
  ACOES_TOMADAS,
  assinou,
  CLASSIFICACOES,
  diasAtraso,
  formatarData,
  formatarDataHora,
  hojeSaoPaulo,
  pendentesDeCiencia,
  registroFinalAtual,
  signatario,
  STATUS_REGISTRO,
  termoDoEnvolvido,
} from '../../domain/ocorrenciaRegistro.js';
import { ErrorState } from '../ui/ErrorState.js';
import { Skeleton } from '../ui/Skeleton.js';
import { Pilula, TEXTO_FRACO, TOM } from '../ui/tons.js';
import { ListaAnexos, RegistroDetalheDrawer } from './RegistroDetalheDrawer.js';
import {
  abrirNoAutentique,
  BTN_PRIMARIO,
  BTN_SECUNDARIO,
  CAMPO,
  Erro,
  mensagemErro,
  ModalBase,
  ModalTexto,
  ROTULO,
  useMeusLinks,
  useRecarregarAoVoltar,
  useRecarregarRegistros,
} from './ui.js';

function Bloco({ titulo, descricao, children }: { titulo: string; descricao?: string; children: ReactNode }) {
  return (
    <section className="glass-surface space-y-3 rounded-2xl p-4">
      <div>
        <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">{titulo}</h2>
        {descricao && <p className={TEXTO_FRACO}>{descricao}</p>}
      </div>
      {children}
    </section>
  );
}

function Linha({ titulo, sub, selo, acao }: { titulo: ReactNode; sub?: ReactNode; selo?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-100 px-3 py-2 dark:border-white/10">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
          {titulo}
          {selo}
        </div>
        {sub && <div className={TEXTO_FRACO}>{sub}</div>}
      </div>
      {acao}
    </div>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return <p className={TEXTO_FRACO}>{children}</p>;
}

// ─── Supervisor · tratar ─────────────────────────────────────────────────────
function ModalTratar({ r, aoFechar }: { r: Registro; aoFechar: () => void }) {
  const recarregar = useRecarregarRegistros();
  const [analise, setAnalise] = useState(r.analise_supervisor ?? '');
  const [conversa, setConversa] = useState(r.conversa_realizada);
  const [orientacao, setOrientacao] = useState(r.orientacao ?? '');
  const [treinamento, setTreinamento] = useState(r.precisa_treinamento);
  const [ocupado, setOcupado] = useState<'salvar' | 'enviar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [devolver, setDevolver] = useState(false);
  const risco = CLASSIFICACOES.find((c) => c.valor === r.classificacao);

  async function executar(tipo: 'salvar' | 'enviar') {
    setOcupado(tipo);
    setErro(null);
    try {
      await salvarTratativa(r.id, { analise, conversa, orientacao, treinamento });
      if (tipo === 'enviar') await enviarCiencia(r.id);
      await recarregar();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setOcupado(null);
    }
  }

  if (devolver)
    return (
      <ModalTexto
        titulo={`Devolver ${r.numero} à Qualidade`}
        explicacao="Use quando o setor está errado ou falta informação para tratar. O prazo para de contar e recomeça no reenvio."
        rotulo="O que falta"
        confirmar="Devolver à Qualidade"
        aoConfirmar={async (texto) => {
          await devolverQualidade(r.id, texto);
          await recarregar();
          aoFechar();
        }}
        aoFechar={() => setDevolver(false)}
      />
    );

  return (
    <ModalBase
      titulo={`Tratar ${r.numero}`}
      largura="max-w-2xl"
      aoFechar={aoFechar}
      rodape={
        <>
          <button type="button" className={`${BTN_SECUNDARIO} mr-auto`} onClick={() => setDevolver(true)}>
            Devolver à Qualidade
          </button>
          <button type="button" className={BTN_SECUNDARIO} disabled={!!ocupado} onClick={() => executar('salvar')}>
            {ocupado === 'salvar' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Salvar
          </button>
          <button
            type="button"
            className={BTN_PRIMARIO}
            disabled={!!ocupado || !analise.trim() || !orientacao.trim()}
            onClick={() => executar('enviar')}
          >
            {ocupado === 'enviar' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Enviar para ciência
          </button>
        </>
      }
    >
      <div className="space-y-2 rounded-xl bg-gray-50 px-3 py-2 text-sm dark:bg-white/5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-slate-800 dark:text-slate-100">{r.motivo_nome}</strong>
          {risco && <Pilula tom={risco.tom}>Risco {risco.rotulo.toLowerCase()}</Pilula>}
          <span className={TEXTO_FRACO}>vence {formatarData(r.prazo_supervisor_em)}</span>
        </div>
        <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">{r.descricao}</p>
        {r.providencias_imediatas && (
          <p className="text-slate-700 dark:text-slate-300">Providências imediatas: {r.providencias_imediatas}</p>
        )}
        <p className={TEXTO_FRACO}>Envolvidos: {r.envolvidos.map((e) => e.colaborador_nome).join(', ')}</p>
        <ListaAnexos anexos={r.anexos} />
      </div>
      <label className={ROTULO}>
        Análise
        <textarea className={CAMPO} rows={3} value={analise} onChange={(e) => setAnalise(e.target.value)} />
      </label>
      <fieldset>
        <legend className={ROTULO}>Conversa com o colaborador</legend>
        <div className="mt-1 flex gap-4 text-sm text-slate-700 dark:text-slate-300">
          <label className="flex items-center gap-2">
            <input type="radio" checked={conversa} onChange={() => setConversa(true)} /> Realizada
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!conversa} onChange={() => setConversa(false)} /> Ainda não
          </label>
        </div>
      </fieldset>
      <label className={ROTULO}>
        Orientação dada
        <textarea className={CAMPO} rows={3} value={orientacao} onChange={(e) => setOrientacao(e.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={treinamento} onChange={(e) => setTreinamento(e.target.checked)} />
        Precisa de treinamento
      </label>
      <Erro texto={erro} />
    </ModalBase>
  );
}


/** Abre o documento no Autentique com o link da conta logada. */
function BotaoAssinar({ registroId, link, rotulo, primario = true }: { registroId: string; link: string; rotulo: string; primario?: boolean }) {
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={primario ? BTN_PRIMARIO : BTN_SECUNDARIO}
        onClick={() => abrirNoAutentique(registroId, () => ({ link })).catch((e) => setErro(mensagemErro(e)))}
      >
        <PenLine className="h-4 w-4" aria-hidden />
        {rotulo}
      </button>
      <Erro texto={erro} />
    </span>
  );
}

// ─── Supervisor · resolução ──────────────────────────────────────────────────
function ModalResolucao({ r, aoFechar }: { r: Registro; aoFechar: () => void }) {
  const recarregar = useRecarregarRegistros();
  const [resolucao, setResolucao] = useState(r.resolucao_supervisor ?? '');
  const [acoes, setAcoes] = useState<string[]>(r.acoes_tomadas);
  const [ocupado, setOcupado] = useState<'salvar' | 'concluir' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const atraso = diasAtraso(r, hojeSaoPaulo());

  async function executar(tipo: 'salvar' | 'concluir') {
    setOcupado(tipo);
    setErro(null);
    try {
      await salvarResolucao(r.id, resolucao, acoes);
      if (tipo === 'concluir') await concluirResolucao(r.id);
      await recarregar();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setOcupado(null);
    }
  }

  return (
    <ModalBase
      titulo={`Registrar resolução de ${r.numero}`}
      largura="max-w-2xl"
      aoFechar={aoFechar}
      rodape={
        <>
          <button type="button" className={BTN_SECUNDARIO} disabled={!!ocupado} onClick={() => executar('salvar')}>
            {ocupado === 'salvar' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Salvar
          </button>
          <button type="button" className={BTN_PRIMARIO} disabled={!!ocupado || !resolucao.trim()} onClick={() => executar('concluir')}>
            {ocupado === 'concluir' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Concluir e enviar à Qualidade
          </button>
        </>
      }
    >
      {r.devolucao_motivo && (
        <p className={`rounded-xl border px-3 py-2 text-sm ${TOM.amber.pilula}`}>
          A Qualidade devolveu: {r.devolucao_motivo} Os termos de ciência continuam valendo.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-700 dark:text-slate-300">
          Prazo: {formatarData(r.prazo_supervisor_em)} (3 dias úteis do envio, inclui a resolução)
        </span>
        {atraso > 0 && <Pilula tom="red">Venceu há {atraso} dia(s)</Pilula>}
      </div>
      <div className="space-y-1 rounded-xl bg-gray-50 px-3 py-2 text-sm dark:bg-white/5">
        <p className={TEXTO_FRACO}>Sua orientação: {r.orientacao}</p>
        {r.envolvidos.map((e) => {
          const t = termoDoEnvolvido(r, e.id);
          return (
            <div key={e.id}>
              <strong>{e.colaborador_nome}</strong>{' '}
              <span className={TEXTO_FRACO}>
                {e.recusa_motivo
                  ? `${e.recusa_origem === 'autentique' ? 'recusou no Autentique' : 'contestação'}: ${e.recusa_motivo}`
                  : `assinou o termo em ${formatarDataHora(t && signatario(t, 'colaborador')?.assinado_em)}`}
              </span>
              {e.manifestacao && <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">“{e.manifestacao}”</p>}
            </div>
          );
        })}
      </div>
      <label className={ROTULO}>
        O que foi feito para resolver
        <textarea className={CAMPO} rows={4} value={resolucao} onChange={(e) => setResolucao(e.target.value)} />
      </label>
      <fieldset>
        <legend className={ROTULO}>Ações tomadas</legend>
        <div className="mt-1 flex flex-wrap gap-4 text-sm text-slate-700 dark:text-slate-300">
          {ACOES_TOMADAS.map((a) => (
            <label key={a} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={acoes.includes(a)}
                onChange={(e) => setAcoes(e.target.checked ? [...acoes, a] : acoes.filter((x) => x !== a))}
              />
              {a}
            </label>
          ))}
        </div>
      </fieldset>
      <p className={TEXTO_FRACO}>
        Ao concluir, a Qualidade gera o Registro final. Você, a Qualidade e a Diretoria o assinam no Autentique.
      </p>
      <Erro texto={erro} />
    </ModalBase>
  );
}

// ─── Colaborador · ciência ───────────────────────────────────────────────────

/** Falta o colaborador agir: sem recusa, sem termo assinado e sem a própria assinatura num termo em andamento. */
const cienciaPendente = (c: MinhaCiencia) =>
  c.status === 'com_colaborador' && !c.recusa_motivo && c.termo?.status !== 'assinado' && !c.termo?.assinado_em;

function ModalCiencia({ c, aoFechar }: { c: MinhaCiencia; aoFechar: () => void }) {
  const recarregar = useRecarregarRegistros();
  const termoAberto = c.termo?.status === 'em_andamento' ? c.termo : null;
  const [passo, setPasso] = useState(termoAberto ? 3 : 1);
  const [manifestacao, setManifestacao] = useState(c.manifestacao ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pdfErro, setPdfErro] = useState<string | null>(null);

  async function continuar() {
    setErro(null);
    if (passo === 2 && !termoAberto && manifestacao.trim() !== (c.manifestacao ?? '')) {
      setOcupado(true);
      try {
        await salvarManifestacao(c.id, manifestacao);
        await recarregar();
      } catch (e) {
        setErro(mensagemErro(e));
        return;
      } finally {
        setOcupado(false);
      }
    }
    setPasso(passo + 1);
  }

  async function assinar() {
    setOcupado(true);
    setErro(null);
    try {
      await abrirNoAutentique(c.id, () => (termoAberto?.link ? { link: termoAberto.link } : gerarTermo(c.id)));
      await recarregar();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setOcupado(false);
    }
  }

  const leitura = (
    <div className="space-y-3 text-sm">
      <div>
        <div className={TEXTO_FRACO}>O que aconteceu · fato em {formatarData(c.data_fato)}</div>
        <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">{c.descricao}</p>
      </div>
      <div>
        <div className={TEXTO_FRACO}>
          Orientação de {c.supervisor_nome} · {formatarDataHora(c.tratado_em)}
        </div>
        <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">{c.orientacao}</p>
      </div>
      {(c.classificacao || c.medida_nome) && (
        <div>
          <div className={TEXTO_FRACO}>Classificação e medida aplicadas a você</div>
          <p className="text-slate-800 dark:text-slate-200">
            Risco {CLASSIFICACOES.find((x) => x.valor === c.classificacao)?.rotulo.toLowerCase() ?? '—'}
            {c.medida_nome ? ` · ${c.medida_nome}` : ' · sem medida disciplinar'}
          </p>
        </div>
      )}
      <ListaAnexos anexos={c.anexos} />
    </div>
  );

  if (!cienciaPendente(c))
    return (
      <ModalBase titulo={`${c.numero} · ${c.motivo_nome ?? ''}`} aoFechar={aoFechar}>
        {leitura}
        <div className="text-sm">
          <div className={TEXTO_FRACO}>Sua manifestação</div>
          <p className="text-slate-800 dark:text-slate-200">{c.manifestacao ?? 'Você não deixou manifestação.'}</p>
        </div>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          {c.recusa_motivo
            ? c.recusa_origem === 'autentique'
              ? `Você recusou o termo no Autentique: ${c.recusa_motivo}`
              : `O supervisor registrou contestação: ${c.recusa_motivo}`
            : c.termo?.status === 'assinado'
              ? `Termo de ciência assinado em ${formatarDataHora(c.termo.assinado_em)}.`
              : c.termo?.assinado_em
                ? `Você assinou o termo em ${formatarDataHora(c.termo.assinado_em)}. Falta a assinatura do supervisor.`
                : 'Aguardando a sua ciência.'}
        </p>
        {c.termo?.caminho_pdf_assinado && (
          <button
            type="button"
            className={BTN_SECUNDARIO}
            onClick={() => abrirAnexo(c.termo!.caminho_pdf_assinado!).catch((e) => setPdfErro(mensagemErro(e)))}
          >
            <FileText className="h-4 w-4" aria-hidden />
            Baixar o termo assinado
          </button>
        )}
        <Erro texto={pdfErro} />
      </ModalBase>
    );

  return (
    <ModalBase
      titulo={`${c.numero} · ${['Ler', 'Manifestar-se', 'Assinar'][passo - 1]}`}
      largura="max-w-2xl"
      aoFechar={aoFechar}
      rodape={
        <>
          {passo > 1 && !termoAberto && (
            <button type="button" className={BTN_SECUNDARIO} disabled={ocupado} onClick={() => setPasso(passo - 1)}>
              Voltar
            </button>
          )}
          {passo < 3 ? (
            <button type="button" className={BTN_PRIMARIO} disabled={ocupado} onClick={continuar}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Continuar
            </button>
          ) : (
            <button type="button" className={BTN_PRIMARIO} disabled={ocupado} onClick={assinar}>
              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenLine className="h-4 w-4" aria-hidden />}
              {termoAberto ? 'Abrir o termo no Autentique' : 'Gerar termo e assinar'}
            </button>
          )}
        </>
      }
    >
      {passo === 1 && leitura}
      {passo === 2 && (
        <>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Se quiser, registre a sua versão ou um esclarecimento. Ela vai no termo, e o seu supervisor e a Qualidade leem. Não é
            obrigatório.
          </p>
          <label className={ROTULO}>
            Sua manifestação (opcional)
            <textarea
              className={CAMPO}
              rows={5}
              maxLength={2000}
              value={manifestacao}
              onChange={(e) => setManifestacao(e.target.value)}
            />
          </label>
          <p className={TEXTO_FRACO}>{manifestacao.length} de 2000 caracteres.</p>
        </>
      )}
      {passo === 3 && (
        <div className="space-y-2 rounded-xl bg-gray-50 px-3 py-2 text-sm text-slate-700 dark:bg-white/5 dark:text-slate-300">
          <div className="font-medium">Termo de ciência</div>
          <p>
            O termo com a ocorrência, a orientação e a sua manifestação vai para o Autentique, que abre numa aba nova (o link também
            chega por e-mail). Assinar mostra que você leu; não significa que concorda. Se não concordar em assinar, você pode recusar
            lá mesmo, com o motivo. Depois de você, o seu supervisor assina.
          </p>
          {termoAberto && <p className={TEXTO_FRACO}>O termo já foi gerado: a manifestação não muda mais.</p>}
        </div>
      )}
      <Erro texto={erro} />
    </ModalBase>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────
export function MinhasOcorrenciasPage() {
  const { userProfile } = useAuth();
  const meuId = userProfile?.id;
  const ehDiretoria = hasPermission(userProfile?.permissions || [], 'canAssinarOcorrenciasDiretoria');
  const recarregar = useRecarregarRegistros();
  useRecarregarAoVoltar();
  const registrosQ = useQuery({ queryKey: ['oc-registros'], queryFn: listarRegistros });
  const cienciasQ = useQuery({ queryKey: ['oc-minhas-ciencias'], queryFn: minhasCiencias });
  const euQ = useQuery({ queryKey: ['oc-meu-colaborador'], queryFn: meuColaboradorId });
  const links = useMeusLinks().data ?? {};

  const [tratar, setTratar] = useState<Registro | null>(null);
  const [resolver, setResolver] = useState<Registro | null>(null);
  const [ciencia, setCiencia] = useState<MinhaCiencia | null>(null);
  const [recusa, setRecusa] = useState<{ r: Registro; colaboradorId: string; nome: string } | null>(null);
  const [detalhe, setDetalhe] = useState<{ id: string; papel: 'diretoria' | 'leitura' } | null>(null);

  if (registrosQ.isLoading || cienciasQ.isLoading || euQ.isLoading) return <Skeleton className="h-64" />;
  if (registrosQ.isError || cienciasQ.isError || euQ.isError)
    return (
      <ErrorState
        titulo="Não foi possível carregar as suas ocorrências"
        aoTentarNovamente={() => {
          registrosQ.refetch();
          cienciasQ.refetch();
          euQ.refetch();
        }}
      />
    );

  const hoje = hojeSaoPaulo();
  const registros = registrosQ.data ?? [];
  const ciencias = cienciasQ.data ?? [];
  const doSetor = euQ.data ? registros.filter((r) => r.supervisor_id === euQ.data && r.status !== 'rascunho') : [];
  const paraTratar = doSetor.filter((r) => r.status === 'com_supervisor');
  const aguardandoCiencia = doSetor.filter((r) => r.status === 'com_colaborador');
  const paraResolver = doSetor.filter((r) => r.status === 'aguardando_resolucao');
  const acompanhando = doSetor.filter((r) => ['validacao_final', 'concluida', 'cancelada'].includes(r.status));
  // Diretoria: os Registros finais em que foi escolhida para assinar.
  const daDiretoria = ehDiretoria
    ? registros.filter((r) => {
        const f = registroFinalAtual(r);
        return f && signatario(f, 'diretoria')?.user_profile_id === meuId;
      })
    : [];
  const diretoriaPendente = daDiretoria.filter((r) => {
    const f = registroFinalAtual(r)!;
    return f.status === 'em_andamento' && !assinou(f, 'diretoria');
  });
  const diretoriaFeitas = daDiretoria.filter((r) => !diretoriaPendente.includes(r));
  const cienciaAFazer = ciencias.filter(cienciaPendente);
  const cienciaHistorico = ciencias.filter((c) => !cienciaAFazer.includes(c));
  const aberto = detalhe && registros.find((r) => r.id === detalhe.id);
  const nada = doSetor.length === 0 && ciencias.length === 0 && daDiretoria.length === 0;
  const linkFinal = (r: Registro) => {
    const f = registroFinalAtual(r);
    return f?.status === 'em_andamento' ? links[f.id] : undefined;
  };

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Minhas ocorrências</h1>
        <p className="text-sm text-gray-600 dark:text-slate-400">
          Ocorrências que dependem de você. As assinaturas são feitas no Autentique, que abre numa aba nova.
        </p>
      </div>

      {nada && (
        <div className="glass-surface rounded-2xl p-8 text-center text-sm text-slate-600 dark:text-slate-400">
          Nada por aqui. Quando uma ocorrência depender de você, ela aparece nesta tela e você recebe um aviso.
        </div>
      )}

      {ciencias.length > 0 && (
        <Bloco titulo="Para minha ciência" descricao="Assinar o termo mostra que você leu o registro. Não significa que concorda, e você pode se manifestar antes.">
          {cienciaAFazer.map((c) => (
            <Linha
              key={c.id}
              titulo={`${c.numero} · ${c.motivo_nome ?? ''}`}
              selo={<Pilula tom="indigo">{c.termo?.status === 'em_andamento' ? 'Termo gerado, falta assinar' : 'Para ler e assinar'}</Pilula>}
              sub={`Liberada por ${c.supervisor_nome}, seu supervisor, em ${formatarDataHora(c.tratado_em)}`}
              acao={
                <button type="button" className={BTN_PRIMARIO} onClick={() => setCiencia(c)}>
                  {c.termo?.status === 'em_andamento' ? 'Assinar o termo' : 'Ler e dar ciência'}
                </button>
              }
            />
          ))}
          {cienciaAFazer.length === 0 && <Vazio>Nada aguardando a sua ciência.</Vazio>}
          {cienciaHistorico.map((c) => (
            <Linha
              key={c.id}
              titulo={`${c.numero} · ${c.motivo_nome ?? ''}`}
              selo={<Pilula tom={STATUS_REGISTRO[c.status].tom}>{STATUS_REGISTRO[c.status].rotulo}</Pilula>}
              sub={
                c.recusa_motivo
                  ? c.recusa_origem === 'autentique'
                    ? 'Você recusou o termo no Autentique'
                    : 'Contestação registrada pelo supervisor'
                  : c.termo?.status === 'assinado'
                    ? `Termo assinado em ${formatarDataHora(c.termo.assinado_em)}`
                    : `Você assinou em ${formatarDataHora(c.termo?.assinado_em)} · falta o supervisor`
              }
              acao={
                <button type="button" className={BTN_SECUNDARIO} onClick={() => setCiencia(c)}>
                  Ver
                </button>
              }
            />
          ))}
        </Bloco>
      )}

      {doSetor.length > 0 && (
        <Bloco titulo="Do meu setor" descricao="Registros que a Qualidade enviou para você tratar.">
          <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">Para tratar</h3>
          {paraTratar.length === 0 && <Vazio>Nenhum registro para tratar.</Vazio>}
          {paraTratar.map((r) => {
            const atraso = diasAtraso(r, hoje);
            return (
              <Linha
                key={r.id}
                titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
                selo={
                  atraso > 0 ? (
                    <Pilula tom="red" icone={AlertTriangle}>
                      Venceu há {atraso} dia(s)
                    </Pilula>
                  ) : (
                    <Pilula tom="blue">Ciência até {formatarData(r.prazo_supervisor_em)}</Pilula>
                  )
                }
                sub={`${r.envolvidos.map((e) => e.colaborador_nome).join(', ')} · enviado pela Qualidade em ${formatarDataHora(r.enviado_supervisor_em)}`}
                acao={
                  <button type="button" className={BTN_PRIMARIO} onClick={() => setTratar(r)}>
                    Tratar
                  </button>
                }
              />
            );
          })}

          {aguardandoCiencia.length > 0 && (
            <h3 className="pt-2 text-sm font-medium text-slate-700 dark:text-slate-300">Aguardando ciência</h3>
          )}
          {aguardandoCiencia.map((r) =>
            pendentesDeCiencia(r).map((e) => {
              const t = termoDoEnvolvido(r, e.id);
              const minhaVez = t?.status === 'em_andamento' && assinou(t, 'colaborador') ? links[t.id] : undefined;
              const atraso = diasAtraso(r, hoje);
              return (
                <Linha
                  key={`${r.id}-${e.id}`}
                  titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
                  selo={
                    atraso > 0 ? (
                      <Pilula tom="red" icone={AlertTriangle}>
                        Venceu há {atraso} dia(s)
                      </Pilula>
                    ) : (
                      <Pilula tom="indigo">{minhaVez ? 'Falta a sua assinatura' : 'Aguardando ciência'}</Pilula>
                    )
                  }
                  sub={
                    minhaVez
                      ? `${e.colaborador_nome} assinou o termo · assine para completar a ciência`
                      : `com ${e.colaborador_nome} desde ${formatarDataHora(r.tratado_em)}${t ? ' · termo gerado' : ''}`
                  }
                  acao={
                    minhaVez ? (
                      <BotaoAssinar registroId={r.id} link={minhaVez} rotulo="Assinar o termo" />
                    ) : (
                      <button
                        type="button"
                        className={BTN_SECUNDARIO}
                        onClick={() => setRecusa({ r, colaboradorId: e.colaborador_id, nome: e.colaborador_nome })}
                      >
                        Registrar contestação
                      </button>
                    )
                  }
                />
              );
            }),
          )}

          <h3 className="pt-2 text-sm font-medium text-slate-700 dark:text-slate-300">Para registrar a resolução</h3>
          {paraResolver.length === 0 && <Vazio>Nenhuma ciência completa esperando a sua resolução.</Vazio>}
          {paraResolver.map((r) => {
            const atraso = diasAtraso(r, hoje);
            return (
              <Linha
                key={r.id}
                titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
                selo={
                  r.devolucao_motivo ? (
                    <Pilula tom="amber">Devolvida pela Qualidade</Pilula>
                  ) : atraso > 0 ? (
                    <Pilula tom="red" icone={AlertTriangle}>
                      Venceu há {atraso} dia(s)
                    </Pilula>
                  ) : (
                    <Pilula tom="emerald">
                      {r.prazo_supervisor_em ? `Resolver até ${formatarData(r.prazo_supervisor_em)}` : 'Ciência completa'}
                    </Pilula>
                  )
                }
                sub={
                  r.devolucao_motivo
                    ? 'A Qualidade pediu ajuste na resolução · os termos continuam valendo'
                    : r.envolvidos.some((e) => e.manifestacao)
                      ? 'Há manifestação do colaborador'
                      : undefined
                }
                acao={
                  <button type="button" className={BTN_PRIMARIO} onClick={() => setResolver(r)}>
                    Registrar resolução
                  </button>
                }
              />
            );
          })}

          {acompanhando.length > 0 && (
            <h3 className="pt-2 text-sm font-medium text-slate-700 dark:text-slate-300">Acompanhando</h3>
          )}
          {acompanhando.map((r) => {
            const f = registroFinalAtual(r);
            const minhaVez = f && !assinou(f, 'supervisor') ? linkFinal(r) : undefined;
            return (
              <Linha
                key={r.id}
                titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
                selo={<Pilula tom={STATUS_REGISTRO[r.status].tom}>{STATUS_REGISTRO[r.status].rotulo}</Pilula>}
                sub={minhaVez ? 'Falta a sua assinatura no Registro final' : undefined}
                acao={
                  <span className="flex gap-2">
                    {minhaVez && <BotaoAssinar registroId={r.id} link={minhaVez} rotulo="Assinar o Registro final" />}
                    <button type="button" className={BTN_SECUNDARIO} onClick={() => setDetalhe({ id: r.id, papel: 'leitura' })}>
                      Ver
                    </button>
                  </span>
                }
              />
            );
          })}
        </Bloco>
      )}

      {ehDiretoria && (
        <Bloco
          titulo="Aguardando a Diretoria"
          descricao="Registros finais em que a Qualidade escolheu você para assinar pela Diretoria administrativa. Supervisor, Qualidade e Diretoria assinam em qualquer ordem."
        >
          {diretoriaPendente.length === 0 && <Vazio>Nada aguardando a sua assinatura.</Vazio>}
          {diretoriaPendente.map((r) => (
            <Linha
              key={r.id}
              titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
              selo={<Pilula tom="amber">Aguarda você</Pilula>}
              sub={`${r.departamento?.nome ?? ''} · ${CLASSIFICACOES.find((c) => c.valor === r.classificacao)?.rotulo ?? ''} · ${
                assinou(registroFinalAtual(r)!, 'qualidade') ? 'a Qualidade já assinou' : 'a Qualidade ainda não assinou'
              }`}
              acao={
                <button type="button" className={BTN_PRIMARIO} onClick={() => setDetalhe({ id: r.id, papel: 'diretoria' })}>
                  Revisar e assinar
                </button>
              }
            />
          ))}
          {diretoriaFeitas.map((r) => {
            const f = registroFinalAtual(r)!;
            return (
              <Linha
                key={r.id}
                titulo={`${r.numero} · ${r.motivo_nome ?? ''}`}
                selo={<Pilula tom={STATUS_REGISTRO[r.status].tom}>{STATUS_REGISTRO[r.status].rotulo}</Pilula>}
                sub={
                  assinou(f, 'diretoria')
                    ? `Você assinou em ${formatarDataHora(signatario(f, 'diretoria')?.assinado_em)}`
                    : 'Registro final recusado no Autentique'
                }
                acao={
                  <button type="button" className={BTN_SECUNDARIO} onClick={() => setDetalhe({ id: r.id, papel: 'diretoria' })}>
                    Ver
                  </button>
                }
              />
            );
          })}
        </Bloco>
      )}

      {tratar && <ModalTratar r={tratar} aoFechar={() => setTratar(null)} />}
      {resolver && <ModalResolucao r={resolver} aoFechar={() => setResolver(null)} />}
      {ciencia && <ModalCiencia c={ciencia} aoFechar={() => setCiencia(null)} />}
      {recusa && (
        <ModalTexto
          titulo={`Registrar contestação em ${recusa.r.numero}`}
          explicacao={`Use quando ${recusa.nome} não vai assinar o termo (recusa ou impedimento). Ninguém assina no lugar do colaborador; um termo ainda não assinado é cancelado no Autentique. O registro segue para a resolução quando todos tiverem ciência ou contestação.`}
          rotulo="Motivo"
          confirmar="Registrar contestação"
          aoConfirmar={async (texto) => {
            await registrarRecusa(recusa.r.id, recusa.colaboradorId, texto);
            await recarregar();
          }}
          aoFechar={() => setRecusa(null)}
        />
      )}
      {aberto && detalhe && <RegistroDetalheDrawer registro={aberto} papel={detalhe.papel} aoFechar={() => setDetalhe(null)} />}
    </div>
  );
}
