// Revisão de uma ocorrência antiga lida pela IA: o documento à esquerda, os
// campos à direita. Nada vira registro sem a confirmação daqui. Cada envolvido
// precisa estar ligado a um colaborador do RH; a medida da época é associada a
// um degrau da escada (ou "Outra").

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, Link2, Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buscarMotivosOcorrencia } from '../../ocorrencias.js';
import { colaboradoresOpcoes, departamentosOpcoes } from '../../ocorrenciaRegistros.js';
import { listarDegraus, type Degrau } from '../../medidasDisciplinares.js';
import {
  confirmarItem, degrauDaMedida, descartarItem, juntarItens, lerItem, MIME_DOCX, possiveisDuplicatas, urlDoArquivo,
  type DadosConfirmacao, type EnvolvidoConfirmado, type ItemImportacao, type Lote,
} from '../../importacaoOcorrencias.js';
import { CLASSIFICACOES } from '../../domain/ocorrenciaRegistro.js';
import { DrawerLateral } from '../../../../components/ui/DrawerLateral.js';
import { ComboboxBusca } from '../ui/ComboboxBusca.js';
import { TEXTO_FRACO, TOM } from '../ui/tons.js';
import { BTN_PERIGO, BTN_PRIMARIO, BTN_SECUNDARIO, CAMPO, Erro, mensagemErro, ROTULO } from '../registros/ui.js';

interface EnvolvidoForm extends EnvolvidoConfirmado {
  nome_citado: string;
  candidatos: { id: string; nome: string }[];
}

type Form = Omit<DadosConfirmacao, 'envolvidos'> & { envolvidos: EnvolvidoForm[] };

const ativosDe = (degraus: Degrau[], dep: string | null) =>
  degraus.filter((d) => d.ativo && d.departamento_id === dep).sort((a, b) => a.ordem - b.ordem);

function formDoItem(item: ItemImportacao, degraus: Degrau[]): Form {
  const x = item.extraido;
  const dep = x?.departamento_id ?? '';
  const escada = ativosDe(degraus, dep);
  const degrau = degrauDaMedida(x?.medida_epoca ?? null, escada);
  return {
    data_fato: x?.data_fato ?? '',
    unidade: '',
    motivo_id: x?.motivo_id ?? '',
    departamento_id: dep,
    cod_requisicao: x?.requisicoes.join(', ') ?? '',
    registrado_originalmente_por: x?.registrado_originalmente_por ?? '',
    descricao: x?.descricao ?? '',
    providencias_imediatas: x?.providencias_imediatas ?? '',
    analise: x?.analise ?? '',
    impactos: x?.impactos ?? '',
    assinado: item.assinado ?? x?.assinado ?? false,
    envolvidos: (x?.envolvidos ?? []).map((e) => ({
      nome_citado: e.nome,
      candidatos: e.candidatos,
      colaborador_id: e.colaborador_id ?? '',
      classificacao: x?.classificacao ?? '',
      medida_id: degrau?.id ?? '',
      medida_outra: degrau ? '' : x?.medida_epoca ?? '',
      justificativa: x?.justificativa ?? '',
    })),
  };
}

/** O HTML do mammoth vem de um arquivo enviado: tira links que não sejam http(s) e atributos on*. */
function htmlSeguro(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, iframe, object, embed').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const { name, value } of Array.from(el.attributes)) {
      if (name.startsWith('on') || ((name === 'href' || name === 'src') && !/^(https?:|data:image\/|#)/i.test(value.trim()))) el.removeAttribute(name);
    }
  });
  return doc.body.innerHTML;
}

function Documento({ item }: { item: ItemImportacao }) {
  const [url, setUrl] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setHtml(null);
    urlDoArquivo(item.caminho)
      .then(async (u) => {
        if (item.mime !== MIME_DOCX) { if (vivo) setUrl(u); return; }
        // DOCX não abre no navegador: vira HTML só para leitura (arquivo interno, enviado pela Qualidade).
        const [{ default: mammoth }, resp] = await Promise.all([import('mammoth'), fetch(u)]);
        const { value } = await mammoth.convertToHtml({ arrayBuffer: await resp.arrayBuffer() });
        if (vivo) setHtml(htmlSeguro(value));
      })
      .catch((e) => vivo && setErro(mensagemErro(e)));
    return () => { vivo = false; };
  }, [item.caminho, item.mime]);

  if (erro) return <Erro texto={erro} />;
  if (html) {
    return (
      <div
        className="h-full space-y-2 overflow-y-auto rounded-xl border border-gray-100 bg-white p-4 text-sm text-slate-700 dark:border-white/10 dark:bg-gray-900 dark:text-slate-300 [&_h1]:font-semibold [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-slate-800 dark:[&_strong]:text-slate-100 [&_table]:w-full [&_td]:border [&_td]:border-gray-200 [&_td]:p-1.5 dark:[&_td]:border-white/10"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  if (!url) return <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden /></div>;
  return item.mime === 'application/pdf'
    ? <iframe title={item.nome} src={url} className="h-full min-h-[60vh] w-full rounded-xl border border-gray-100 dark:border-white/10" />
    : <img src={url} alt={item.nome} className="w-full rounded-xl border border-gray-100 dark:border-white/10" />;
}

export function RevisaoImportacaoDrawer({
  lote, itemId: itemInicial, canManage, aoFechar, aoMudar,
}: {
  lote: Lote;
  itemId: string;
  canManage: boolean;
  aoFechar: () => void;
  aoMudar: () => Promise<unknown> | void;
}) {
  const [itemId, setItemId] = useState(itemInicial);
  const item = lote.itens.find((i) => i.id === itemId);
  const { data: motivos } = useQuery({ queryKey: ['ocorrencias-motivos'], queryFn: buscarMotivosOcorrencia });
  const { data: departamentos } = useQuery({ queryKey: ['oc-departamentos'], queryFn: departamentosOpcoes });
  const { data: colaboradores } = useQuery({ queryKey: ['oc-colaboradores'], queryFn: colaboradoresOpcoes });
  const { data: degraus } = useQuery({ queryKey: ['qa-medidas'], queryFn: listarDegraus });

  const [form, setForm] = useState<Form | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aceitaDuplicata, setAceitaDuplicata] = useState(false);

  useEffect(() => {
    if (item && degraus) {
      setForm(formDoItem(item, degraus));
      setAceitaDuplicata(false);
      setErro(null);
    }
    // Só ao trocar de item: edições não podem ser apagadas por um refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, !!degraus, item?.status]);

  const idsColab = form?.envolvidos.map((e) => e.colaborador_id).filter(Boolean) ?? [];
  const { data: duplicatas } = useQuery({
    queryKey: ['qa-imp-duplicatas', form?.data_fato, form?.cod_requisicao, idsColab.join(), form?.motivo_id],
    queryFn: () => possiveisDuplicatas({ data: form!.data_fato, requisicoes: form!.cod_requisicao, colaboradores: idsColab, motivo: form!.motivo_id || null }),
    enabled: !!form?.data_fato,
  });

  const complementares = lote.itens.filter((i) => i.item_principal_id === itemId && i.status !== 'descartado');
  // Sem cadeia: quem já é principal de outro não vira complementar.
  const paraJuntar = lote.itens.filter((i) => i.id !== itemId && !i.item_principal_id && i.status === 'lido' && !lote.itens.some((x) => x.item_principal_id === i.id));
  const proximo = lote.itens.find((i) => i.id !== itemId && i.status === 'lido' && !i.item_principal_id);

  // Colaboradores do RH (ativos) mais os candidatos da IA (podem ser desligados).
  const opcoesColab = useMemo(() => {
    const mapa = new Map((colaboradores ?? []).map((c) => [c.id, { id: c.id, nome: c.nome, departamento_id: c.departamento_id }]));
    for (const e of form?.envolvidos ?? []) for (const c of e.candidatos) if (!mapa.has(c.id)) mapa.set(c.id, { id: c.id, nome: `${c.nome} (desligado)`, departamento_id: null });
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [colaboradores, form?.envolvidos]);

  if (!item || !form) {
    return (
      <DrawerLateral titulo="Revisão" largura="larga" aoFechar={aoFechar}>
        <div className="flex flex-1 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /></div>
      </DrawerLateral>
    );
  }

  const mudar = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => f && { ...f, [k]: v });
  const mudarEnv = (i: number, patch: Partial<EnvolvidoForm>) =>
    setForm((f) => f && { ...f, envolvidos: f.envolvidos.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const escadaDe = (colaboradorId: string) => {
    const dep = opcoesColab.find((c) => c.id === colaboradorId)?.departamento_id ?? null;
    const propria = ativosDe(degraus ?? [], dep);
    return propria.length ? propria : ativosDe(degraus ?? [], form.departamento_id);
  };

  const semColab = form.envolvidos.filter((e) => !e.colaborador_id);
  const faltando = [
    !form.data_fato && 'data do fato', !form.motivo_id && 'motivo', !form.descricao.trim() && 'descrição', !form.departamento_id && 'setor',
    !form.envolvidos.length && 'ao menos um envolvido', form.envolvidos.some((e) => !e.classificacao) && 'classificação de cada envolvido',
  ].filter(Boolean) as string[];
  const temDuplicata = (duplicatas?.length ?? 0) > 0 && !aceitaDuplicata;
  const podeConfirmar = canManage && item.status === 'lido' && !semColab.length && !faltando.length && !temDuplicata;

  async function executar(rotulo: string, acao: () => Promise<void>) {
    setOcupado(rotulo);
    setErro(null);
    try { await acao(); } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(null); }
  }

  const irParaProximoOuFechar = async () => {
    await aoMudar();
    if (proximo) setItemId(proximo.id);
    else aoFechar();
  };

  return (
    <DrawerLateral
      titulo={item.extraido?.titulo ?? item.nome}
      subtitulo={`${item.nome} · ${lote.itens.filter((i) => i.status === 'lido' && !i.item_principal_id).length} na fila de revisão`}
      largura="larga"
      aoFechar={aoFechar}
      footer={
        canManage && (
          <div className="space-y-2 border-t border-gray-100 bg-gray-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/5 sm:px-6">
            <Erro texto={erro} />
            {item.status === 'lido' && (semColab.length > 0 || faltando.length > 0) && (
              <p className={`text-sm ${TOM.amber.texto}`}>
                {semColab.length > 0 && `Ligue ao RH: ${semColab.map((e) => e.nome_citado).join(', ')}. `}
                {faltando.length > 0 && `Falta: ${faltando.join(', ')}.`}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className={`${BTN_PERIGO} mr-auto`}
                disabled={!!ocupado || item.status === 'confirmado'}
                onClick={() => executar('descartar', async () => { await descartarItem(item.id); await irParaProximoOuFechar(); })}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                Descartar
              </button>
              {(item.status === 'erro' || item.status === 'pendente') && (
                <button type="button" className={BTN_SECUNDARIO} disabled={!!ocupado} onClick={() => executar('ler', async () => { await lerItem(item.id); await aoMudar(); })}>
                  {ocupado === 'ler' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                  Ler de novo
                </button>
              )}
              {item.status === 'lido' && (
                <button
                  type="button"
                  className={BTN_PRIMARIO}
                  disabled={!!ocupado || !podeConfirmar}
                  onClick={() =>
                    executar('confirmar', async () => {
                      const { envolvidos, ...resto } = form;
                      await confirmarItem(item.id, {
                        ...resto,
                        envolvidos: envolvidos.map(({ colaborador_id, classificacao, medida_id, medida_outra, justificativa }) => ({
                          colaborador_id, classificacao, medida_id, medida_outra: medida_id ? '' : medida_outra, justificativa,
                        })),
                      });
                      await irParaProximoOuFechar();
                    })
                  }
                >
                  {ocupado === 'confirmar' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                  Confirmar e criar registro
                </button>
              )}
            </div>
          </div>
        )
      }
    >
      <div className="grid flex-1 gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:grid-cols-2">
        <div className="lg:sticky lg:top-0 lg:h-[calc(100vh-14rem)]">
          <Documento item={item} />
        </div>

        <div className="space-y-4">
          {item.status === 'erro' && (
            <p className={`rounded-xl border px-3 py-2 text-sm ${TOM.red.pilula}`}>{item.erro ?? 'A IA não conseguiu ler este arquivo.'}</p>
          )}
          {temDuplicata && (
            <div className={`rounded-xl border px-3 py-2 text-sm ${TOM.amber.pilula}`}>
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
                Possível duplicata de {duplicatas!.map((d) => `${d.numero}${d.origem === 'importada' ? ' (importada)' : ''}`).join(', ')}.
              </p>
              <button type="button" className="mt-1 font-medium underline" onClick={() => setAceitaDuplicata(true)}>
                Não é a mesma: confirmar mesmo assim
              </button>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.assinado} onChange={(e) => mudar('assinado', e.target.checked)} />
            Documento assinado
            <span className={TEXTO_FRACO}>
              (anexa como “{form.assinado ? 'Ocorrência assinada antiga' : 'Ocorrência antiga (sem assinatura)'}”)
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={ROTULO}>
              Data do fato
              <input type="date" className={CAMPO} value={form.data_fato} onChange={(e) => mudar('data_fato', e.target.value)} />
            </label>
            <label className={ROTULO}>
              Registrado originalmente por
              <input className={CAMPO} value={form.registrado_originalmente_por} onChange={(e) => mudar('registrado_originalmente_por', e.target.value)} />
            </label>
            <label className={ROTULO}>
              Motivo
              <select className={CAMPO} value={form.motivo_id} onChange={(e) => mudar('motivo_id', e.target.value)}>
                <option value="">Selecione</option>
                {motivos?.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </select>
            </label>
            <label className={ROTULO}>
              Setor onde aconteceu
              <select className={CAMPO} value={form.departamento_id} onChange={(e) => mudar('departamento_id', e.target.value)}>
                <option value="">Selecione</option>
                {departamentos?.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
              </select>
            </label>
          </div>
          <label className={ROTULO}>
            Requisições
            <input className={CAMPO} value={form.cod_requisicao} onChange={(e) => mudar('cod_requisicao', e.target.value)} />
          </label>
          {([
            ['descricao', 'Descrição', 6], ['providencias_imediatas', 'Providências imediatas', 2],
            ['analise', 'Análise (origem do erro)', 3], ['impactos', 'Impactos', 3],
          ] as const).map(([campo, rotulo, linhas]) => (
            <label key={campo} className={ROTULO}>
              {rotulo}
              <textarea className={CAMPO} rows={linhas} value={form[campo]} onChange={(e) => mudar(campo, e.target.value)} />
            </label>
          ))}

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">Envolvidos</legend>
            {form.envolvidos.map((e, i) => {
              const escada = escadaDe(e.colaborador_id);
              return (
                <div key={`${e.nome_citado}-${i}`} className="rounded-xl border border-gray-100 p-3 dark:border-white/10">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm">
                      No documento: <strong className="text-slate-800 dark:text-slate-100">{e.nome_citado}</strong>
                    </p>
                    <button
                      type="button"
                      aria-label={`Remover ${e.nome_citado}`}
                      className="text-slate-500 hover:text-red-600 dark:text-slate-400"
                      onClick={() => setForm((f) => f && { ...f, envolvidos: f.envolvidos.filter((_, j) => j !== i) })}
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  <div className="mt-2">
                    <span className={ROTULO}>Colaborador no RH</span>
                    <ComboboxBusca
                      itens={opcoesColab}
                      valor={e.colaborador_id}
                      onMudar={(cid) => mudarEnv(i, { colaborador_id: cid ?? '', medida_id: '' })}
                      placeholder={e.candidatos.length ? 'Escolha (a IA sugeriu os mais parecidos)' : 'Colaborador não encontrado no RH: escolha ou remova'}
                      ariaLabel={`Colaborador para ${e.nome_citado}`}
                    />
                    {!e.colaborador_id && e.candidatos.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {e.candidatos.map((c) => (
                          <button key={c.id} type="button" onClick={() => mudarEnv(i, { colaborador_id: c.id })} className={`rounded-full border px-2 py-0.5 text-xs ${TOM.blue.pilula}`}>
                            {c.nome}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Risco">
                    {CLASSIFICACOES.map((c) => (
                      <button
                        key={c.valor}
                        type="button"
                        role="radio"
                        aria-checked={e.classificacao === c.valor}
                        onClick={() => mudarEnv(i, { classificacao: c.valor })}
                        className={`rounded-lg border px-3 py-1 text-xs font-medium ${
                          e.classificacao === c.valor ? `${TOM[c.tom].pilula} ${TOM[c.tom].anel}` : 'border-gray-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                        }`}
                      >
                        {c.rotulo}
                      </button>
                    ))}
                  </div>
                  <label className={`${ROTULO} mt-2`}>
                    Medida aplicada na época
                    <select className={CAMPO} value={e.medida_id || (e.medida_outra ? '__outra' : '')} onChange={(ev) => mudarEnv(i, { medida_id: ev.target.value === '__outra' ? '' : ev.target.value, medida_outra: ev.target.value === '__outra' ? e.medida_outra || ' ' : '' })}>
                      <option value="">Nenhuma</option>
                      {escada.map((d) => <option key={d.id} value={d.id}>{d.ordem}. {d.nome}</option>)}
                      <option value="__outra">Outra (texto livre)</option>
                    </select>
                  </label>
                  {!e.medida_id && e.medida_outra && (
                    <input className={CAMPO} aria-label="Medida (texto livre)" value={e.medida_outra.trimStart()} onChange={(ev) => mudarEnv(i, { medida_outra: ev.target.value })} />
                  )}
                  <label className={`${ROTULO} mt-2`}>
                    Justificativa
                    <textarea className={CAMPO} rows={2} value={e.justificativa} onChange={(ev) => mudarEnv(i, { justificativa: ev.target.value })} />
                  </label>
                </div>
              );
            })}
            <ComboboxBusca
              itens={opcoesColab.filter((c) => !form.envolvidos.some((e) => e.colaborador_id === c.id))}
              valor=""
              onMudar={(cid) => {
                const c = opcoesColab.find((x) => x.id === cid);
                if (c) setForm((f) => f && { ...f, envolvidos: [...f.envolvidos, { nome_citado: c.nome, candidatos: [], colaborador_id: c.id, classificacao: '', medida_id: '', medida_outra: '', justificativa: '' }] });
              }}
              placeholder="Adicionar envolvido"
              ariaLabel="Adicionar envolvido"
            />
          </fieldset>

          {canManage && item.status === 'lido' && (
            <div className="rounded-xl border border-gray-100 p-3 text-sm dark:border-white/10">
              <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                <Link2 className="h-4 w-4" aria-hidden />
                Outras versões desta ocorrência
              </p>
              <p className={`text-xs ${TEXTO_FRACO}`}>Junte o DOCX e o escaneado da mesma ocorrência: este fica como principal e o outro, como anexo.</p>
              {complementares.map((c) => (
                <div key={c.id} className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate">{c.nome}</span>
                  <button type="button" className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => executar('juntar', async () => { await juntarItens(itemId, null, c.id); await aoMudar(); })}>
                    Separar
                  </button>
                </div>
              ))}
              {paraJuntar.length > 0 && (
                <select
                  className={CAMPO}
                  value=""
                  aria-label="Juntar com outro arquivo"
                  onChange={(e) => e.target.value && executar('juntar', async () => { await juntarItens(itemId, e.target.value); await aoMudar(); })}
                >
                  <option value="">Juntar com…</option>
                  {paraJuntar.map((p) => <option key={p.id} value={p.id}>{p.extraido?.titulo ?? p.nome} ({p.nome})</option>)}
                </select>
              )}
            </div>
          )}
        </div>
      </div>
    </DrawerLateral>
  );
}
