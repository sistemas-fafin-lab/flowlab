// Passo 3 do registro: risco, medida disciplinar e justificativa de cada
// envolvido, pré-preenchidos pela IA (openspec qualidade-medidas-disciplinares-ia).
// A IA só sugere: tudo é editável; divergir dela pede justificativa.
// Falha da IA nunca trava o registro: os campos ficam para preenchimento manual.

import { AlertTriangle, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CLASSIFICACOES } from '../../domain/ocorrenciaRegistro.js';
import {
  aplicarSugestao, divergeDaIa, maiorRisco, sugestaoDesatualizada, vazia, type ClassificacaoEnvolvido,
} from '../../domain/classificacaoEnvolvido.js';
import { classificarEnvolvido, type OpcaoColaborador } from '../../ocorrenciaRegistros.js';
import type { Degrau } from '../../medidasDisciplinares.js';
import { TEXTO_FRACO, TOM } from '../ui/tons.js';
import { CAMPO, mensagemErro, ROTULO } from './ui.js';

interface Estado { carregando: boolean; erro?: string; avisos?: string[] }

interface Props {
  envolvidos: ClassificacaoEnvolvido[];
  aoMudar: (envolvidos: ClassificacaoEnvolvido[]) => void;
  colaboradores: OpcaoColaborador[];
  degraus: Degrau[];
  departamentos: { id: string; nome: string }[];
  motivoId: string;
  departamentoId: string;
  descricao: string;
  registroId: string | null;
}

/** A escada do setor do colaborador; sem degraus ativos, a do setor da ocorrência. */
function escadaDe(degraus: Degrau[], depColaborador: string | null, depOcorrencia: string) {
  const ativos = (dep: string | null) => degraus.filter((d) => d.ativo && d.departamento_id === dep).sort((a, b) => a.ordem - b.ordem);
  const doColaborador = ativos(depColaborador);
  if (doColaborador.length) return { degraus: doColaborador, departamento_id: depColaborador };
  return { degraus: ativos(depOcorrencia), departamento_id: depOcorrencia };
}

export function ClassificacaoEnvolvidos(p: Props) {
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  // Sempre a lista mais recente: várias respostas da IA chegam em paralelo.
  const atual = useRef(p.envolvidos);
  atual.current = p.envolvidos;
  const pedidos = useRef(new Set<string>());

  const pronto = !!p.motivoId && !!p.departamentoId;
  const nome = (cid: string) => p.colaboradores.find((c) => c.id === cid)?.nome ?? '…';
  const nomeDep = (did: string | null) => p.departamentos.find((d) => d.id === did)?.nome ?? '—';

  const atualizar = (cid: string, f: (e: ClassificacaoEnvolvido) => ClassificacaoEnvolvido) =>
    p.aoMudar(atual.current.map((e) => (e.colaborador_id === cid ? f(e) : e)));

  async function sugerir(cid: string) {
    if (!pronto) return;
    pedidos.current.add(cid);
    setEstados((s) => ({ ...s, [cid]: { carregando: true } }));
    try {
      const { sugestao, avisos } = await classificarEnvolvido({
        colaboradorId: cid, motivoId: p.motivoId, departamentoId: p.departamentoId, descricao: p.descricao, registroId: p.registroId,
      });
      atualizar(cid, (e) => aplicarSugestao(e, { ...sugestao, contexto: { motivo_id: p.motivoId, departamento_id: p.departamentoId } }));
      setEstados((s) => ({ ...s, [cid]: { carregando: false, avisos } }));
    } catch (e) {
      setEstados((s) => ({ ...s, [cid]: { carregando: false, erro: mensagemErro(e) } }));
    }
  }

  // Ao abrir o passo: pede a sugestão de quem ainda não tem (uma vez por envolvido).
  useEffect(() => {
    if (!pronto) return;
    for (const e of p.envolvidos) {
      if (!e.ia_sugestao && !e.classificacao && !pedidos.current.has(e.colaborador_id)) void sugerir(e.colaborador_id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, p.envolvidos.map((e) => e.colaborador_id).join()]);

  if (!p.envolvidos.length) {
    return <p className={`rounded-xl border px-4 py-3 text-sm ${TOM.amber.pilula}`}>Adicione os colaboradores envolvidos no passo 2.</p>;
  }

  const riscoRegistro = CLASSIFICACOES.find((c) => c.valor === maiorRisco(p.envolvidos));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={TEXTO_FRACO}>
          A IA sugere com base no histórico de cada pessoa, nos POPs do setor e na escada de medidas. Confira e ajuste.
        </p>
        <button
          type="button"
          disabled={!pronto}
          onClick={() => p.envolvidos.forEach((e) => void sugerir(e.colaborador_id))}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300"
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          Reclassificar todos
        </button>
      </div>
      {!pronto && (
        <p className={`rounded-xl border px-4 py-3 text-sm ${TOM.amber.pilula}`}>
          Escolha o motivo (passo 1) e o setor (passo 2) para a IA sugerir. Enquanto isso, dá para preencher à mão.
        </p>
      )}

      {p.envolvidos.map((e) => {
        const colab = p.colaboradores.find((c) => c.id === e.colaborador_id);
        const escada = escadaDe(p.degraus, colab?.departamento_id ?? null, p.departamentoId);
        const estado = estados[e.colaborador_id];
        const s = e.ia_sugestao;
        const diverge = divergeDaIa(e);
        const desatualizada = sugestaoDesatualizada(s, p.motivoId, p.departamentoId);
        // Medida gravada de um degrau já desativado continua visível.
        const medidaFora = e.medida_id && !escada.degraus.some((d) => d.id === e.medida_id);

        return (
          <section
            key={e.colaborador_id}
            aria-label={`Classificação de ${nome(e.colaborador_id)}`}
            className="rounded-2xl border border-gray-100 bg-white px-4 py-4 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
          >
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-800 dark:text-slate-100">{nome(e.colaborador_id)}</h3>
                <p className={`text-xs ${TEXTO_FRACO}`}>
                  {nomeDep(colab?.departamento_id ?? null)}
                  {s && ` · ${s.reincidencia.total} ocorrência(s) na janela, ${s.reincidencia.mesmoMotivo} com o mesmo motivo`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {estado?.carregando ? (
                  <span className={`inline-flex items-center gap-1.5 text-xs ${TEXTO_FRACO}`}>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Analisando histórico e POPs…
                  </span>
                ) : s && !diverge && !desatualizada ? (
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${TOM.indigo.pilula}`}>
                    <Sparkles className="h-3 w-3" aria-hidden />
                    Sugerido pela IA
                  </span>
                ) : null}
                <button
                  type="button"
                  disabled={!pronto || estado?.carregando}
                  onClick={() => void sugerir(e.colaborador_id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  {s ? 'Reclassificar' : 'Sugerir'}
                </button>
              </div>
            </header>

            {desatualizada && (
              <p className={`mt-3 rounded-lg border px-3 py-2 text-xs ${TOM.amber.pilula}`}>
                Sugestão desatualizada: o motivo ou o setor mudou depois dela. Reclassifique.
              </p>
            )}
            {estado && !estado.carregando && estado.erro && (
              <p className={`mt-3 flex items-start gap-1.5 rounded-lg border px-3 py-2 text-xs ${TOM.amber.pilula}`}>
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
                <span>
                  Não foi possível sugerir ({estado.erro}). Preencha manualmente ou{' '}
                  <button type="button" className="font-medium underline" onClick={() => void sugerir(e.colaborador_id)}>
                    tente novamente
                  </button>
                  .
                </span>
              </p>
            )}
            {estado && !estado.carregando && !!estado.avisos?.length && (
              <ul className={`mt-3 space-y-0.5 text-xs ${TOM.amber.texto}`}>
                {estado.avisos.map((a) => <li key={a}>• {a}</li>)}
              </ul>
            )}

            <fieldset className="mt-4">
              <legend className={ROTULO}>Risco</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {CLASSIFICACOES.map((c) => (
                  <button
                    key={c.valor}
                    type="button"
                    aria-pressed={e.classificacao === c.valor}
                    onClick={() => atualizar(e.colaborador_id, (x) => ({ ...x, classificacao: c.valor }))}
                    className={`rounded-xl border px-4 py-1.5 text-sm font-medium ${
                      e.classificacao === c.valor
                        ? `${TOM[c.tom].pilula} ${TOM[c.tom].anel}`
                        : 'border-gray-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                    }`}
                  >
                    {c.rotulo}
                    {s?.risco === c.valor && e.classificacao !== c.valor && <span className="ml-1 text-xs opacity-70">(IA)</span>}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-4">
              <legend className={ROTULO}>
                Medida disciplinar
                {escada.degraus.length > 0 && escada.departamento_id !== (colab?.departamento_id ?? null) && (
                  <span className={`ml-2 text-xs font-normal ${TEXTO_FRACO}`}>escada de {nomeDep(escada.departamento_id)}</span>
                )}
              </legend>
              {escada.degraus.length === 0 && !medidaFora ? (
                <p className={`mt-1 text-sm ${TEXTO_FRACO}`}>Setor sem escada de medidas. Cadastre em Riscos → Medidas disciplinares.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup">
                  {[{ id: '', nome: 'Nenhuma', ordem: 0 }, ...escada.degraus].map((d) => {
                    const marcado = (e.medida_id || '') === d.id;
                    return (
                      <button
                        key={d.id || 'nenhuma'}
                        type="button"
                        role="radio"
                        aria-checked={marcado}
                        title={'descricao' in d && d.descricao ? d.descricao : undefined}
                        onClick={() => atualizar(e.colaborador_id, (x) => ({ ...x, medida_id: d.id }))}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm ${
                          marcado ? `${TOM.blue.pilula} ${TOM.blue.anel}` : 'border-gray-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                        }`}
                      >
                        {d.ordem > 0 && <span className="text-xs font-semibold opacity-70">{d.ordem}</span>}
                        {d.nome}
                        {(s?.medida_id ?? '') === d.id && !marcado && s && <span className="text-xs opacity-70">(IA)</span>}
                      </button>
                    );
                  })}
                  {medidaFora && (
                    <span className={`rounded-xl border px-3 py-1.5 text-sm ${TOM.apagado.pilula}`}>Medida desativada (mantida)</span>
                  )}
                </div>
              )}
            </fieldset>

            <label className={`${ROTULO} mt-4`}>
              Justificativa
              <textarea
                className={CAMPO}
                rows={3}
                value={e.justificativa}
                onChange={(ev) => atualizar(e.colaborador_id, (x) => ({ ...x, justificativa: ev.target.value }))}
              />
            </label>

            {diverge && (
              <label className={`${ROTULO} mt-3`}>
                Por que diverge da sugestão da IA?
                <span className={`ml-1 text-xs font-normal ${TEXTO_FRACO}`}>
                  A IA sugeriu {CLASSIFICACOES.find((c) => c.valor === s?.risco)?.rotulo.toLowerCase()}
                  {s?.medida_nome ? ` e ${s.medida_nome.toLowerCase()}` : ' e nenhuma medida'}.
                </span>
                <textarea
                  className={CAMPO}
                  rows={2}
                  required
                  value={e.ia_divergencia_justificativa}
                  onChange={(ev) => atualizar(e.colaborador_id, (x) => ({ ...x, ia_divergencia_justificativa: ev.target.value }))}
                />
              </label>
            )}

            {s && s.pops_usados.length > 0 && (
              <p className={`mt-3 text-xs ${TEXTO_FRACO}`}>POPs considerados: {s.pops_usados.map((pop) => pop.titulo).join(', ')}</p>
            )}
          </section>
        );
      })}

      <p className="text-sm">
        Risco do registro:{' '}
        <strong className="text-slate-800 dark:text-slate-100">{riscoRegistro?.rotulo ?? 'sem classificação'}</strong>
        <span className={TEXTO_FRACO}> (o maior entre os envolvidos)</span>
      </p>
    </div>
  );
}

export { vazia as classificacaoVazia };
