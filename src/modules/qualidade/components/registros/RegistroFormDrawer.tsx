// Novo registro / rascunho, em quatro passos: Ocorrência, Setor e envolvidos,
// Classificação e evidências, Revisar e enviar. Salvar grava o rascunho (só a
// Qualidade vê); Enviar fixa o supervisor e começa o prazo.

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, Eye, EyeOff, Loader2, Trash2, Upload, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { OcorrenciaDTO } from '../../types';
import { buscarMotivosOcorrencia } from '../../ocorrencias.js';
import {
  alterarVisibilidadeAnexo,
  colaboradoresOpcoes,
  departamentosOpcoes,
  enviarAnexo,
  enviarSupervisor,
  listarRegistros,
  prazoPrevisto,
  removerAnexo,
  salvarRascunho,
  type DadosRascunho,
  type Registro,
} from '../../ocorrenciaRegistros.js';
import { CLASSIFICACOES, formatarData } from '../../domain/ocorrenciaRegistro.js';
import { maiorRisco, pendencia, vazia, type ClassificacaoEnvolvido } from '../../domain/classificacaoEnvolvido.js';
import { listarDegraus } from '../../medidasDisciplinares.js';
import { ClassificacaoEnvolvidos } from './ClassificacaoEnvolvidos.js';
import { ComboboxBusca } from '../ui/ComboboxBusca.js';
import { DrawerLateral } from '../../../../components/ui/DrawerLateral.js';
import { TEXTO_FRACO, TOM } from '../ui/tons.js';
import { ListaAnexos } from './RegistroDetalheDrawer.js';
import { BTN_PRIMARIO, BTN_SECUNDARIO, CAMPO, Erro, mensagemErro, ROTULO, useRecarregarRegistros } from './ui.js';

const PASSOS = ['Ocorrência', 'Setor e envolvidos', 'Classificação', 'Revisar e enviar'];

function dadosIniciais(registro?: Registro, origem?: OcorrenciaDTO): DadosRascunho {
  return {
    ocorrencia_id: registro?.ocorrencia_id ?? origem?.id ?? null,
    data_fato: registro?.data_fato ?? origem?.dtaOcorrencia?.slice(0, 10) ?? '',
    unidade: registro?.unidade ?? '',
    motivo_id: registro?.motivo_id ?? origem?.motivoId ?? '',
    cod_requisicao: registro?.cod_requisicao ?? origem?.codRequisicao ?? '',
    // Da linha sincronizada só vem o texto já curado pela Qualidade: o texto do apLIS pode trazer dados do paciente.
    descricao: registro?.descricao ?? origem?.resumoCurado ?? '',
    providencias_imediatas: registro?.providencias_imediatas ?? origem?.acaoCurada ?? '',
    impactos: registro?.impactos ?? '',
    departamento_id: registro?.departamento_id ?? '',
    setores_relacionados: registro?.setores_relacionados ?? [],
    classificacao: registro?.classificacao ?? '',
    justificativa_classificacao: registro?.justificativa_classificacao ?? '',
    envolvidos:
      registro?.envolvidos.map((e): ClassificacaoEnvolvido => ({
        colaborador_id: e.colaborador_id,
        classificacao: e.classificacao ?? '',
        medida_id: e.medida_id ?? '',
        justificativa: e.justificativa ?? '',
        ia_sugestao: e.ia_sugestao,
        ia_divergencia_justificativa: e.ia_divergencia_justificativa ?? '',
      })) ?? [],
  };
}

function Chips({ itens, aoRemover }: { itens: { id: string; nome: string; aviso?: string }[]; aoRemover: (id: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {itens.map((i) => (
        <span
          key={i.id}
          title={i.aviso}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
            i.aviso ? TOM.amber.pilula : 'border-gray-200 bg-gray-50 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200'
          }`}
        >
          {i.aviso && <AlertTriangle className="h-3 w-3" aria-hidden />}
          {i.nome}
          <button type="button" aria-label={`Remover ${i.nome}`} onClick={() => aoRemover(i.id)}>
            <X className="h-3 w-3" aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

function Resumo({ titulo, children, aoEditar }: { titulo: string; children: ReactNode; aoEditar: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-gray-100 px-4 py-3 dark:border-white/10">
      <div className="text-sm">
        <div className={TEXTO_FRACO}>{titulo}</div>
        <div className="text-slate-800 dark:text-slate-200">{children}</div>
      </div>
      <button type="button" onClick={aoEditar} className="text-sm text-blue-700 hover:underline dark:text-blue-300">
        Editar
      </button>
    </div>
  );
}

export function RegistroFormDrawer({
  registro,
  origem,
  aoFechar,
}: {
  registro?: Registro;
  origem?: OcorrenciaDTO;
  aoFechar: () => void;
}) {
  const recarregar = useRecarregarRegistros();
  const [id, setId] = useState<string | null>(registro?.id ?? null);
  const [dados, setDados] = useState<DadosRascunho>(() => dadosIniciais(registro, origem));
  const [passo, setPasso] = useState(1);
  const [supervisorEscolhido, setSupervisorEscolhido] = useState('');
  const [visivelNovo, setVisivelNovo] = useState(true);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const { data: motivos } = useQuery({ queryKey: ['ocorrencias-motivos'], queryFn: buscarMotivosOcorrencia });
  const { data: departamentos } = useQuery({ queryKey: ['oc-departamentos'], queryFn: departamentosOpcoes });
  const { data: colaboradores } = useQuery({ queryKey: ['oc-colaboradores'], queryFn: colaboradoresOpcoes });
  const { data: prazo } = useQuery({ queryKey: ['oc-prazo-previsto'], queryFn: prazoPrevisto });
  const { data: registros } = useQuery({ queryKey: ['oc-registros'], queryFn: listarRegistros });
  const { data: degraus } = useQuery({ queryKey: ['qa-medidas'], queryFn: listarDegraus });
  const anexos = registros?.find((r) => r.id === id)?.anexos ?? [];

  const mudar = <K extends keyof DadosRascunho>(campo: K, valor: DadosRascunho[K]) => {
    setDados((d) => ({ ...d, [campo]: valor }));
    setAviso(null);
  };

  const nomeColaborador = (cid: string) => colaboradores?.find((c) => c.id === cid)?.nome ?? '…';
  const idsEnvolvidos = dados.envolvidos.map((e) => e.colaborador_id);
  const departamento = departamentos?.find((d) => d.id === dados.departamento_id);
  // Mesma regra de qa_oc_enviar_supervisor: responsáveis do setor que não são envolvidos.
  const candidatos = (departamento?.responsaveis ?? []).filter((cid) => !idsEnvolvidos.includes(cid));
  const supervisorId = candidatos.length === 1 ? candidatos[0] : supervisorEscolhido;
  const semConta = idsEnvolvidos.filter((cid) => colaboradores?.find((c) => c.id === cid)?.tem_conta === false);
  const motivoNome = motivos?.find((m) => m.id === dados.motivo_id)?.nome;
  const risco = CLASSIFICACOES.find((c) => c.valor === maiorRisco(dados.envolvidos));
  const pendentes = dados.envolvidos
    .map((e) => ({ nome: nomeColaborador(e.colaborador_id), falta: pendencia(e) }))
    .filter((x): x is { nome: string; falta: string } => !!x.falta);

  const opcoesEnvolvidos = useMemo(
    () => (colaboradores ?? []).filter((c) => !dados.envolvidos.some((e) => e.colaborador_id === c.id)),
    [colaboradores, dados.envolvidos],
  );

  async function executar(rotulo: string, acao: () => Promise<void>) {
    setOcupado(rotulo);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(null);
    }
  }

  async function salvar(): Promise<string> {
    const novoId = await salvarRascunho(id, dados);
    setId(novoId);
    await recarregar();
    return novoId;
  }

  const enviarArquivos = (arquivos: FileList | null) =>
    executar('anexo', async () => {
      if (!arquivos?.length) return;
      const rid = id ?? (await salvar());
      for (const arquivo of Array.from(arquivos)) {
        if (arquivo.size > 10 * 1024 * 1024) throw new Error(`${arquivo.name} passa de 10 MB.`);
        await enviarAnexo(rid, arquivo, visivelNovo);
      }
      await recarregar();
    });

  return (
    <DrawerLateral
      titulo={registro ? `${registro.numero} · rascunho` : 'Novo registro de ocorrência'}
      subtitulo={origem ? `A partir da ocorrência do apLIS nº ${origem.numCod ?? '—'}` : 'Cadastro pela Qualidade'}
      largura="larga"
      aoFechar={aoFechar}
      footer={
        <div className="space-y-2 border-t border-gray-100 bg-gray-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/5 sm:px-6">
          <Erro texto={erro} />
          {aviso && <p className="text-sm text-emerald-700 dark:text-emerald-300">{aviso}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              className={`${BTN_SECUNDARIO} mr-auto`}
              disabled={!!ocupado}
              onClick={() =>
                executar('salvar', async () => {
                  await salvar();
                  setAviso('Rascunho salvo. Só a Qualidade vê até o envio.');
                })
              }
            >
              {ocupado === 'salvar' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar rascunho
            </button>
            {passo > 1 && (
              <button type="button" className={BTN_SECUNDARIO} onClick={() => setPasso(passo - 1)}>
                Voltar
              </button>
            )}
            {passo < 4 ? (
              <button type="button" className={BTN_PRIMARIO} onClick={() => setPasso(passo + 1)}>
                Continuar
              </button>
            ) : (
              <button
                type="button"
                className={BTN_PRIMARIO}
                disabled={!!ocupado || !supervisorId || pendentes.length > 0}
                onClick={() =>
                  executar('enviar', async () => {
                    const rid = await salvar();
                    await enviarSupervisor(rid, candidatos.length > 1 ? supervisorEscolhido : null);
                    await recarregar();
                    aoFechar();
                  })
                }
              >
                {ocupado === 'enviar' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Enviar ao supervisor
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <ol className="mb-6 flex items-center gap-2" aria-label="Passos">
          {PASSOS.map((nome, i) => {
            const n = i + 1;
            const atual = n === passo;
            const feito = n < passo;
            const ultimo = n === PASSOS.length;
            return (
              <li key={nome} className={`flex min-w-0 items-center gap-2 ${ultimo ? 'flex-none' : 'flex-1'}`}>
                <button
                  type="button"
                  onClick={() => setPasso(n)}
                  aria-current={atual ? 'step' : undefined}
                  aria-label={`Passo ${n}: ${nome}${feito ? ' (feito)' : ''}`}
                  className="flex items-center gap-2 whitespace-nowrap rounded-full py-1 pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  <span
                    className={`flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px] font-bold ${
                      atual
                        ? 'bg-blue-600 text-white'
                        : feito
                          ? 'bg-emerald-500 text-white'
                          : 'border border-gray-300 bg-white text-gray-500 dark:border-white/15 dark:bg-transparent dark:text-slate-400'
                    }`}
                  >
                    {feito ? <Check className="h-4 w-4" aria-hidden /> : n}
                  </span>
                  <span
                    className={`text-sm ${atual ? 'font-semibold text-slate-900 dark:text-white' : 'hidden font-medium text-slate-600 sm:inline dark:text-slate-400'}`}
                  >
                    {nome}
                  </span>
                </button>
                {!ultimo && (
                  <span aria-hidden className={`h-0.5 min-w-3 flex-1 rounded ${feito ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-white/10'}`} />
                )}
              </li>
            );
          })}
        </ol>

        {registro?.devolucao_motivo && (
          <p className={`mb-4 rounded-xl border px-3 py-2 text-sm ${TOM.amber.pilula}`}>
            Devolvido pelo supervisor: {registro.devolucao_motivo}
          </p>
        )}

        {passo === 1 && (
          <div className="space-y-4">
            <p className={TEXTO_FRACO}>Escreva o fato como aconteceu. Os dados do paciente não são copiados para o registro.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={ROTULO}>
                Data do fato
                <input type="date" className={CAMPO} value={dados.data_fato} onChange={(e) => mudar('data_fato', e.target.value)} />
              </label>
              <label className={ROTULO}>
                Unidade
                <input className={CAMPO} value={dados.unidade} onChange={(e) => mudar('unidade', e.target.value)} />
              </label>
            </div>
            <label className={ROTULO}>
              Motivo
              <select className={CAMPO} value={dados.motivo_id} onChange={(e) => mudar('motivo_id', e.target.value)}>
                <option value="">Selecione</option>
                {motivos?.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className={ROTULO}>
              Descrição detalhada
              <textarea className={CAMPO} rows={5} value={dados.descricao} onChange={(e) => mudar('descricao', e.target.value)} />
            </label>
            <label className={ROTULO}>
              Providências imediatas
              <textarea
                className={CAMPO}
                rows={3}
                value={dados.providencias_imediatas}
                onChange={(e) => mudar('providencias_imediatas', e.target.value)}
              />
            </label>
            <label className={ROTULO}>
              Impactos (opcional)
              <textarea className={CAMPO} rows={2} value={dados.impactos} onChange={(e) => mudar('impactos', e.target.value)} />
            </label>
            <label className={ROTULO}>
              Requisição (opcional)
              <input className={CAMPO} value={dados.cod_requisicao} onChange={(e) => mudar('cod_requisicao', e.target.value)} />
            </label>
          </div>
        )}

        {passo === 2 && (
          <div className="space-y-4">
            <p className={TEXTO_FRACO}>O supervisor vem dos responsáveis do departamento cadastrados pelo RH.</p>
            <label className={ROTULO}>
              Setor onde aconteceu
              <select
                className={CAMPO}
                value={dados.departamento_id}
                onChange={(e) => {
                  mudar('departamento_id', e.target.value);
                  setSupervisorEscolhido('');
                }}
              >
                <option value="">Selecione</option>
                {departamentos?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nome}
                  </option>
                ))}
              </select>
            </label>

            {departamento && (
              <div className="rounded-xl border border-gray-100 px-4 py-3 text-sm dark:border-white/10">
                <div className={TEXTO_FRACO}>Supervisor que recebe</div>
                {candidatos.length === 0 && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {departamento.nome} não tem responsável no RH além dos envolvidos. Peça ao RH para cadastrar antes do envio.
                  </p>
                )}
                {candidatos.length === 1 && (
                  <p className="text-slate-800 dark:text-slate-200">
                    {nomeColaborador(candidatos[0])} · responde por {departamento.nome}
                  </p>
                )}
                {candidatos.length > 1 && (
                  <select
                    className={CAMPO}
                    aria-label="Supervisor que recebe"
                    value={supervisorEscolhido}
                    onChange={(e) => setSupervisorEscolhido(e.target.value)}
                  >
                    <option value="">{departamento.nome} tem mais de um responsável: escolha</option>
                    {candidatos.map((cid) => (
                      <option key={cid} value={cid}>
                        {nomeColaborador(cid)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div>
              <span className={ROTULO}>Colaboradores envolvidos</span>
              <ComboboxBusca
                itens={opcoesEnvolvidos}
                valor=""
                onMudar={(cid) => cid && mudar('envolvidos', [...dados.envolvidos, vazia(cid)])}
                placeholder="Buscar colaborador"
                ariaLabel="Adicionar colaborador envolvido"
              />
              <Chips
                itens={idsEnvolvidos.map((cid) => ({
                  id: cid,
                  nome: nomeColaborador(cid),
                  aviso: semConta.includes(cid) ? 'Sem conta no FlowLab: não consegue assinar. Peça à TI.' : undefined,
                }))}
                aoRemover={(cid) => mudar('envolvidos', dados.envolvidos.filter((x) => x.colaborador_id !== cid))}
              />
              {semConta.length > 0 && (
                <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                  {semConta.map(nomeColaborador).join(', ')} sem conta no FlowLab. A TI precisa criar a conta antes do envio.
                </p>
              )}
            </div>

            <div>
              <span className={ROTULO}>Setores relacionados (opcional)</span>
              <ComboboxBusca
                itens={departamentos?.filter((d) => d.id !== dados.departamento_id && !dados.setores_relacionados.includes(d.id))}
                valor=""
                onMudar={(did) => did && mudar('setores_relacionados', [...dados.setores_relacionados, did])}
                placeholder="Adicionar setor"
                ariaLabel="Adicionar setor relacionado"
              />
              <Chips
                itens={dados.setores_relacionados.map((did) => ({
                  id: did,
                  nome: departamentos?.find((d) => d.id === did)?.nome ?? '…',
                }))}
                aoRemover={(did) => mudar('setores_relacionados', dados.setores_relacionados.filter((x) => x !== did))}
              />
            </div>
          </div>
        )}

        {passo === 3 && (
          <div className="space-y-4">
            <ClassificacaoEnvolvidos
              envolvidos={dados.envolvidos}
              aoMudar={(envolvidos) => mudar('envolvidos', envolvidos)}
              colaboradores={colaboradores ?? []}
              degraus={degraus ?? []}
              departamentos={departamentos ?? []}
              motivoId={dados.motivo_id}
              departamentoId={dados.departamento_id}
              descricao={dados.descricao}
              registroId={id}
            />

            <div>
              <span className={ROTULO}>Evidências (opcional)</span>
              <label className="mt-1 flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-gray-300 px-4 py-5 text-sm text-slate-600 hover:bg-gray-50 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/5">
                {ocupado === 'anexo' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />}
                Selecione arquivos · PDF ou imagem, até 10 MB
                <input
                  type="file"
                  multiple
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={!!ocupado}
                  onChange={(e) => {
                    enviarArquivos(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={visivelNovo} onChange={(e) => setVisivelNovo(e.target.checked)} />
                Novos arquivos visíveis ao colaborador
              </label>
              <ul className="mt-2 space-y-1">
                {anexos.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-sm">
                    <div className="flex-1">
                      <ListaAnexos anexos={[a]} />
                    </div>
                    <button
                      type="button"
                      className="flex items-center gap-1 text-xs text-slate-600 hover:underline dark:text-slate-300"
                      onClick={() =>
                        executar('anexo', async () => {
                          await alterarVisibilidadeAnexo(a.id, !a.visivel_colaborador);
                          await recarregar();
                        })
                      }
                    >
                      {a.visivel_colaborador ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
                      {a.visivel_colaborador ? 'Ocultar do colaborador' : 'Mostrar ao colaborador'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover ${a.nome}`}
                      className="text-red-600 dark:text-red-400"
                      onClick={() =>
                        executar('anexo', async () => {
                          await removerAnexo(a.id);
                          await recarregar();
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {passo === 4 && (
          <div className="space-y-3">
            <p className={TEXTO_FRACO}>Depois do envio, só uma devolução do supervisor reabre a edição.</p>
            <Resumo titulo="Ocorrência" aoEditar={() => setPasso(1)}>
              {motivoNome ?? 'Sem motivo'} · fato em {formatarData(dados.data_fato)}
            </Resumo>
            <Resumo titulo="Setor e envolvidos" aoEditar={() => setPasso(2)}>
              {departamento?.nome ?? 'Sem setor'} · {idsEnvolvidos.map(nomeColaborador).join(', ') || 'sem envolvidos'}
            </Resumo>
            <Resumo titulo="Classificação" aoEditar={() => setPasso(3)}>
              {risco ? `Risco ${risco.rotulo.toLowerCase()}` : 'Sem classificação'}
              {dados.envolvidos.some((e) => e.medida_id) &&
                ` · medidas: ${dados.envolvidos
                  .filter((e) => e.medida_id)
                  .map((e) => `${nomeColaborador(e.colaborador_id)} (${degraus?.find((d) => d.id === e.medida_id)?.nome ?? '—'})`)
                  .join(', ')}`}{' '}
              · {anexos.length} evidência(s),{' '}
              {anexos.filter((a) => a.visivel_colaborador).length} visível(is) ao colaborador
            </Resumo>
            {pendentes.length > 0 && (
              <p className={`rounded-xl border px-4 py-3 text-sm ${TOM.amber.pilula}`}>
                Antes de enviar, na Classificação: {pendentes.map((x) => `${x.nome} (${x.falta})`).join('; ')}.
              </p>
            )}
            {supervisorId ? (
              <p className={`rounded-xl border px-4 py-3 text-sm ${TOM.blue.pilula}`}>
                <strong>{nomeColaborador(supervisorId)}</strong> recebe agora e tem até <strong>{formatarData(prazo)}</strong> para
                tratar. O aviso sai pela central de notificações do FlowLab, sem dados da ocorrência.
              </p>
            ) : (
              <p className={`rounded-xl border px-4 py-3 text-sm ${TOM.amber.pilula}`}>
                {departamento && candidatos.length === 0
                  ? `${departamento.nome} não tem responsável no RH além dos envolvidos. Peça ao RH para cadastrar; enquanto isso, salve como rascunho.`
                  : 'Escolha o setor e, se houver mais de um responsável, quem recebe.'}
              </p>
            )}
          </div>
        )}
      </div>
    </DrawerLateral>
  );
}
