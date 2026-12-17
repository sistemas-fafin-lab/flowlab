// Painel lateral do registro: o conteúdo de cada etapa, os documentos do
// Autentique, a linha do tempo e as ações de quem está olhando.

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, CircleDashed, Clock, FileText, Loader2, Paperclip, PenLine, RefreshCw, XCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import {
  abrirAnexo,
  atualizarDoAutentique,
  cancelarRegistro,
  devolverSupervisor,
  diretoriaOpcoes,
  gerarRegistroFinal,
  type Documento,
  type Registro,
} from '../../ocorrenciaRegistros.js';
import {
  assinou,
  CLASSIFICACOES,
  diasAtraso,
  DOCUMENTO_STATUS,
  EVENTO_ROTULO,
  formatarData,
  formatarDataHora,
  hojeSaoPaulo,
  PAPEL_ROTULO,
  registroFinalAtual,
  signatario,
  STATUS_REGISTRO,
  termoDoEnvolvido,
} from '../../domain/ocorrenciaRegistro.js';
import { DrawerLateral } from '../../../../components/ui/DrawerLateral.js';
import { Pilula, TEXTO_FRACO } from '../ui/tons.js';
import {
  abrirNoAutentique,
  BTN_PERIGO,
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

export type PapelLeitor = 'qualidade' | 'diretoria' | 'leitura';

function Secao({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 border-b border-gray-100 px-4 py-4 last:border-0 dark:border-white/10 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{titulo}</h3>
        {extra && <span className={TEXTO_FRACO}>{extra}</span>}
      </div>
      {children}
    </section>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  if (valor === null || valor === undefined || valor === '') return null;
  return (
    <div className="text-sm">
      <div className={TEXTO_FRACO}>{rotulo}</div>
      <div className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">{valor}</div>
    </div>
  );
}

export function ListaAnexos({ anexos }: { anexos: { id: string; nome: string; caminho: string; visivel_colaborador?: boolean }[] }) {
  const [erro, setErro] = useState<string | null>(null);
  if (anexos.length === 0) return null;
  return (
    <div className="space-y-1">
      {anexos.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => abrirAnexo(a.caminho).catch((e) => setErro(mensagemErro(e)))}
          className="flex items-center gap-2 text-sm text-blue-700 hover:underline dark:text-blue-300"
        >
          <Paperclip className="h-4 w-4" aria-hidden />
          {a.nome}
          {a.visivel_colaborador && <span className={TEXTO_FRACO}>· visível ao colaborador</span>}
        </button>
      ))}
      <Erro texto={erro} />
    </div>
  );
}

/** Aviso do topo: o que depende de quem está olhando. */
function nota(r: Registro, papel: PapelLeitor, meuId: string | undefined): { texto: string; atencao: boolean } {
  const final = registroFinalAtual(r);
  const eu = final?.signatarios.find((x) => x.user_profile_id === meuId);
  const recusa = final?.signatarios.find((x) => x.recusado_em);
  if (r.status === 'rascunho' && r.devolucao_motivo && papel === 'qualidade')
    return { texto: `Devolvido pelo supervisor: ${r.devolucao_motivo} Ajuste e reenvie.`, atencao: true };
  if (r.status === 'validacao_final') {
    if (final?.status === 'recusado' && recusa)
      return {
        texto: `${recusa.nome} ${recusa.papel === 'supervisor' ? 'contestou' : 'recusou'} o Registro final${recusa.motivo ? `: ${recusa.motivo}` : '.'} Devolva ao supervisor ou gere de novo.`,
        atencao: papel === 'qualidade',
      };
    if (!final && papel === 'qualidade')
      return { texto: 'O supervisor concluiu a resolução. Gere o Registro final para supervisor, Qualidade e Diretoria assinarem.', atencao: true };
    if (eu && !eu.assinado_em)
      return { texto: 'Falta a sua assinatura no Registro final. Ela é feita no Autentique; a ordem entre os três não importa.', atencao: true };
    if (final) return { texto: 'Registro final em assinatura no Autentique. O registro conclui quando os três assinarem.', atencao: false };
  }
  if (r.status === 'aguardando_resolucao' && r.devolucao_motivo)
    return { texto: `Devolvido ao supervisor: ${r.devolucao_motivo} Aguardando a nova resolução.`, atencao: false };
  if (r.status === 'concluida') return { texto: 'Registro concluído, com os termos e o Registro final assinados.', atencao: false };
  if (r.status === 'cancelada') return { texto: `Cancelado: ${r.cancelamento_motivo ?? ''}`, atencao: false };
  return { texto: 'Nada pendente com você neste registro agora.', atencao: false };
}

const TIPO_DOCUMENTO = { termo_ciencia: 'Termo de ciência', registro_final: 'Registro final' } as const;

/** Documentos do Autentique: quem assinou, quem falta, PDF assinado. */
export function ListaDocumentos({ registro: r }: { registro: Registro }) {
  const [erro, setErro] = useState<string | null>(null);
  if (r.documentos.length === 0) return <p className={TEXTO_FRACO}>Nenhum documento gerado ainda.</p>;
  const nomeEnvolvido = (d: Documento) => r.envolvidos.find((e) => e.id === d.envolvido_id)?.colaborador_nome;
  return (
    <div className="space-y-3">
      {r.documentos.map((d) => (
        <div key={d.id} className={`space-y-1 text-sm ${d.status === 'cancelado' ? 'opacity-50' : ''}`}>
          <div className="flex flex-wrap items-center gap-2 text-slate-800 dark:text-slate-200">
            <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            {TIPO_DOCUMENTO[d.tipo]}
            {d.tipo === 'termo_ciencia' ? ` · ${nomeEnvolvido(d) ?? ''}` : ` · versão ${d.versao}`}
            <Pilula tom={DOCUMENTO_STATUS[d.status].tom}>{DOCUMENTO_STATUS[d.status].rotulo}</Pilula>
            {d.caminho_pdf_assinado && (
              <button
                type="button"
                className="text-blue-700 hover:underline dark:text-blue-300"
                onClick={() => abrirAnexo(d.caminho_pdf_assinado as string).catch((e) => setErro(mensagemErro(e)))}
              >
                PDF assinado
              </button>
            )}
          </div>
          <ul className="space-y-0.5 pl-6">
            {d.signatarios.map((x) => (
              <li key={x.papel} className="flex items-center gap-2">
                {x.assinado_em ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden />
                ) : x.recusado_em ? (
                  <XCircle className="h-4 w-4 shrink-0 text-red-500" aria-hidden />
                ) : (
                  <CircleDashed className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                )}
                <span className="text-slate-700 dark:text-slate-300">
                  {PAPEL_ROTULO[x.papel]} · {x.nome}
                </span>
                <span className={TEXTO_FRACO}>
                  {x.assinado_em
                    ? `assinou em ${formatarDataHora(x.assinado_em)}`
                    : x.recusado_em
                      ? `${x.papel === 'supervisor' ? 'contestou' : 'recusou'} em ${formatarDataHora(x.recusado_em)}${x.motivo ? `: ${x.motivo}` : ''}`
                      : d.status === 'em_andamento'
                        ? 'falta assinar'
                        : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <Erro texto={erro} />
    </div>
  );
}

/** Qualidade escolhe quem assina pela Diretoria e gera o Registro final. */
function ModalRegistroFinal({ r, aoFechar }: { r: Registro; aoFechar: () => void }) {
  const recarregar = useRecarregarRegistros();
  const [diretoria, setDiretoria] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const opcoesQ = useQuery({ queryKey: ['oc-diretoria-opcoes'], queryFn: diretoriaOpcoes });
  const opcoes = opcoesQ.data;

  async function gerar() {
    setEnviando(true);
    setErro(null);
    try {
      await abrirNoAutentique(r.id, () => gerarRegistroFinal(r.id, diretoria));
      await recarregar();
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setEnviando(false);
    }
  }

  return (
    <ModalBase
      titulo={`Gerar o Registro final de ${r.numero}`}
      aoFechar={aoFechar}
      rodape={
        <>
          <button type="button" className={BTN_SECUNDARIO} onClick={aoFechar}>
            Voltar
          </button>
          <button type="button" className={BTN_PRIMARIO} disabled={!diretoria || enviando} onClick={gerar}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenLine className="h-4 w-4" aria-hidden />}
            Gerar e assinar
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-400">
        O PDF com todas as etapas vai para o Autentique. Supervisor ({r.supervisor_nome}), você e a Diretoria recebem o link por
        e-mail e assinam em qualquer ordem. A sua assinatura abre numa aba nova.
      </p>
      <label className={ROTULO}>
        Quem assina pela Diretoria administrativa
        <select className={CAMPO} value={diretoria} onChange={(e) => setDiretoria(e.target.value)} disabled={!opcoes}>
          <option value="">{opcoes ? 'Escolha' : 'Carregando…'}</option>
          {opcoes?.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nome}
            </option>
          ))}
        </select>
      </label>
      {opcoes?.length === 0 && <Erro texto="Ninguém tem a permissão de assinar pela Diretoria. Peça à TI." />}
      <Erro texto={opcoesQ.error ? mensagemErro(opcoesQ.error) : erro} />
    </ModalBase>
  );
}

export function RegistroDetalheDrawer({
  registro: r,
  papel,
  aoFechar,
  aoEditar,
}: {
  registro: Registro;
  papel: PapelLeitor;
  aoFechar: () => void;
  aoEditar?: () => void;
}) {
  const { userProfile } = useAuth();
  const recarregar = useRecarregarRegistros();
  useRecarregarAoVoltar();
  const links = useMeusLinks().data ?? {};
  const [modal, setModal] = useState<'registro-final' | 'devolver' | 'cancelar' | null>(null);
  const [ocupado, setOcupado] = useState<'assinar' | 'atualizar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const hoje = hojeSaoPaulo();
  const status = STATUS_REGISTRO[r.status];
  const risco = CLASSIFICACOES.find((c) => c.valor === r.classificacao);
  const atraso = diasAtraso(r, hoje);
  const aviso = nota(r, papel, userProfile?.id);
  const ehQ = papel === 'qualidade';
  const final = registroFinalAtual(r);
  const gerarFinal = ehQ && r.status === 'validacao_final' && (!final || final.status === 'recusado');
  const linkFinal =
    r.status === 'validacao_final' && final?.status === 'em_andamento' && !final.signatarios.find((x) => x.user_profile_id === userProfile?.id)?.assinado_em
      ? links[final.id]
      : undefined;
  // Importado nasce concluído; corrige-se cancelando e reimportando.
  const podeCancelar = ehQ && r.status !== 'cancelada' && (r.status !== 'concluida' || r.origem === 'importada');
  const temAberto = r.documentos.some(
    (d) => d.status === 'em_andamento' || d.cancelamento_pendente || (d.status === 'assinado' && !d.caminho_pdf_assinado),
  );

  async function executar(tipo: 'assinar' | 'atualizar') {
    setOcupado(tipo);
    setErro(null);
    try {
      if (tipo === 'assinar') await abrirNoAutentique(r.id, () => ({ link: linkFinal ?? null }));
      else await atualizarDoAutentique(r.id);
      await recarregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(null);
    }
  }

  const rodape = (aoEditar && ehQ && r.status === 'rascunho') || gerarFinal || linkFinal || podeCancelar || temAberto;

  return (
    <DrawerLateral
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {r.numero}
          <Pilula tom={status.tom}>{status.rotulo}</Pilula>
          {risco && <Pilula tom={risco.tom}>Risco {risco.rotulo.toLowerCase()}</Pilula>}
          {atraso > 0 && <Pilula tom="red">{atraso} dia(s) fora do prazo</Pilula>}
        </span>
      }
      subtitulo={[
        r.motivo_nome,
        r.departamento?.nome,
        `fato em ${formatarData(r.data_fato)}`,
        r.supervisor_nome && `supervisor ${r.supervisor_nome}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      aoFechar={aoFechar}
      footer={
        rodape && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/5 sm:px-6">
            {podeCancelar && (
              <button type="button" className={`${BTN_PERIGO} mr-auto`} onClick={() => setModal('cancelar')}>
                Cancelar registro
              </button>
            )}
            {temAberto && (
              <button type="button" className={BTN_SECUNDARIO} disabled={!!ocupado} onClick={() => executar('atualizar')}>
                {ocupado === 'atualizar' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
                Atualizar do Autentique
              </button>
            )}
            {ehQ && r.status === 'validacao_final' && (
              <button type="button" className={BTN_SECUNDARIO} onClick={() => setModal('devolver')}>
                Devolver ao supervisor
              </button>
            )}
            {aoEditar && ehQ && r.status === 'rascunho' && (
              <button type="button" className={BTN_PRIMARIO} onClick={aoEditar}>
                {r.devolucao_motivo ? 'Ajustar e reenviar' : 'Continuar rascunho'}
              </button>
            )}
            {gerarFinal && (
              <button type="button" className={BTN_PRIMARIO} onClick={() => setModal('registro-final')}>
                <FileText className="h-4 w-4" aria-hidden />
                {final ? 'Gerar o Registro final de novo' : 'Gerar Registro final'}
              </button>
            )}
            {linkFinal && (
              <button type="button" className={BTN_PRIMARIO} disabled={!!ocupado} onClick={() => executar('assinar')}>
                <PenLine className="h-4 w-4" aria-hidden />
                Assinar no Autentique
              </button>
            )}
            {erro && (
              <div className="w-full text-right">
                <Erro texto={erro} />
              </div>
            )}
          </div>
        )
      }
    >
      <div className="flex-1 overflow-y-auto">
        <div
          className={`mx-4 mt-4 flex items-start gap-2 rounded-xl px-3 py-2 text-sm sm:mx-6 ${
            aviso.atencao
              ? 'bg-amber-500/10 text-amber-800 dark:text-amber-200'
              : 'bg-blue-500/10 text-blue-800 dark:text-blue-200'
          }`}
        >
          {aviso.atencao ? <PenLine className="mt-0.5 h-4 w-4 shrink-0" /> : <Clock className="mt-0.5 h-4 w-4 shrink-0" />}
          {aviso.texto}
        </div>

        <Secao
          titulo="Ocorrência"
          extra={
            r.origem === 'importada'
              ? `importada por ${r.criado_por_nome ?? '—'} em ${formatarData(r.criado_em)} · registrada originalmente por ${r.registrado_originalmente_por ?? '—'}`
              : `registrada por ${r.criado_por_nome ?? '—'} em ${formatarData(r.criado_em)}`
          }
        >
          <Campo rotulo="Envolvidos" valor={r.envolvidos.map((e) => e.colaborador_nome).join(', ')} />
          {r.envolvidos.some((e) => e.classificacao || e.medida_nome) && (
            <div className="text-sm">
              <div className={TEXTO_FRACO}>Risco e medida por envolvido</div>
              <ul className="mt-1 space-y-1">
                {r.envolvidos.map((e) => (
                  <li key={e.id} className="text-slate-700 dark:text-slate-300">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{e.colaborador_nome}</span>
                    {' · '}risco {CLASSIFICACOES.find((c) => c.valor === e.classificacao)?.rotulo.toLowerCase() ?? '—'}
                    {' · '}{e.medida_nome ?? 'sem medida'}
                    {e.ia_divergencia_justificativa && (
                      <span className={`block text-xs ${TEXTO_FRACO}`}>Divergiu da IA: {e.ia_divergencia_justificativa}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Campo rotulo="Descrição" valor={r.descricao} />
          <Campo rotulo="Providências imediatas" valor={r.providencias_imediatas} />
          <Campo rotulo="Impactos" valor={r.impactos} />
          <Campo rotulo="Unidade" valor={r.unidade} />
          <Campo rotulo="Requisição" valor={r.cod_requisicao} />
          <Campo rotulo="Justificativa da classificação" valor={r.justificativa_classificacao} />
          <ListaAnexos anexos={r.anexos} />
        </Secao>

        {r.tratado_em || r.analise_supervisor ? (
          <Secao
            titulo="Tratativa do supervisor"
            extra={r.prazo_supervisor_em && `prazo ${formatarData(r.prazo_supervisor_em)}`}
          >
            <Campo rotulo="Análise" valor={r.analise_supervisor} />
            <Campo rotulo="Conversa com o colaborador" valor={r.conversa_realizada ? 'Realizada' : 'Ainda não'} />
            <Campo rotulo="Orientação dada" valor={r.orientacao} />
            {r.precisa_treinamento && <Campo rotulo="Treinamento" valor="Precisa de treinamento" />}
          </Secao>
        ) : null}

        {r.tratado_em && (
          <Secao titulo="Ciência dos envolvidos">
            {r.envolvidos.map((e) => {
              const t = termoDoEnvolvido(r, e.id);
              return (
                <div key={e.id} className="text-sm">
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    {e.colaborador_nome}
                    <span className={`ml-2 ${TEXTO_FRACO}`}>
                      {e.recusa_motivo
                        ? `${e.recusa_origem === 'autentique' ? 'recusou no Autentique' : 'contestação registrada pelo supervisor'}: ${e.recusa_motivo}`
                        : t?.status === 'assinado'
                          ? `termo assinado em ${formatarDataHora(signatario(t, 'colaborador')?.assinado_em)}`
                          : t && assinou(t, 'colaborador')
                            ? 'assinou o termo; falta o supervisor'
                            : t
                              ? 'termo gerado; falta assinar'
                              : 'ainda não gerou o termo'}
                    </span>
                  </div>
                  {e.manifestacao && <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">“{e.manifestacao}”</p>}
                </div>
              );
            })}
          </Secao>
        )}

        {r.resolucao_supervisor && (
          <Secao titulo="Resolução do supervisor">
            <Campo rotulo="O que foi feito" valor={r.resolucao_supervisor} />
            <Campo rotulo="Ações tomadas" valor={r.acoes_tomadas.join(', ')} />
          </Secao>
        )}

        <Secao titulo="Documentos no Autentique" extra={`${r.documentos.filter((d) => d.status !== 'cancelado').length} ativo(s)`}>
          <ListaDocumentos registro={r} />
        </Secao>

        <Secao titulo="Linha do tempo" extra={`${r.eventos.length} eventos`}>
          <ol className="space-y-1">
            {r.eventos.map((e) => (
              <li key={e.id} className="text-sm text-slate-700 dark:text-slate-300">
                <span className={TEXTO_FRACO}>{formatarDataHora(e.ocorrido_em)} · </span>
                {EVENTO_ROTULO[e.acao] ?? e.acao}
                {e.autor_nome && <span className={TEXTO_FRACO}> · {e.autor_nome}</span>}
                {e.justificativa && <div className="pl-4 text-slate-500 dark:text-slate-400">“{e.justificativa}”</div>}
              </li>
            ))}
          </ol>
        </Secao>
      </div>

      {modal === 'registro-final' && <ModalRegistroFinal r={r} aoFechar={() => setModal(null)} />}
      {modal === 'devolver' && (
        <ModalTexto
          titulo={`Devolver ${r.numero} ao supervisor`}
          explicacao="O Registro final em assinatura é cancelado no Autentique e a etapa final recomeça. Os termos de ciência continuam valendo."
          rotulo="O que falta na resolução"
          confirmar="Devolver ao supervisor"
          aoConfirmar={async (texto) => {
            await devolverSupervisor(r.id, texto);
            await recarregar();
            aoFechar();
          }}
          aoFechar={() => setModal(null)}
        />
      )}
      {modal === 'cancelar' && (
        <ModalTexto
          titulo={`Cancelar ${r.numero}`}
          explicacao="O registro sai do fluxo e fica no histórico como cancelado; documentos em assinatura são cancelados no Autentique. Nada é excluído."
          rotulo="Motivo do cancelamento"
          confirmar="Cancelar registro"
          perigo
          aoConfirmar={async (texto) => {
            await cancelarRegistro(r.id, texto);
            await recarregar();
            aoFechar();
          }}
          aoFechar={() => setModal(null)}
        />
      )}
    </DrawerLateral>
  );
}
