import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { supabase } from '../../../lib/supabase';
import { compararSetores, importarGuias, type ComparacaoSetor } from '../hooks/api';
import { ROTULO_SETOR, type SetorGuia } from '../utils/dominio';
import type { FonteExcluida, MotivoSugerido } from '../types';
import { BOTAO_SEC, CAMPO, CARD } from './compartilhados';

// Configuração da Situação de Guias (canGerenciarGuias; RLS de guia_fontes_excluidas e
// guia_motivos_sugeridos): quais fontes pagadoras ficam fora da fila, as sugestões de motivo e o
// reprocessamento manual de um período (guias-importar). "Setores dos usuários" compara o setor
// no apLIS com o cargo no FlowLab (guias-setores-usuarios), que decide o setor das guias.

type Aba = 'fontes' | 'motivos' | 'importar' | 'setores';

const ConfigGuiasModal: React.FC<{ onFechar: () => void }> = ({ onFechar }) => {
  const [aba, setAba] = useState<Aba>('fontes');
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onFechar]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="config-guias-titulo">
      <div className={`${CARD} flex max-h-[90vh] w-full max-w-2xl flex-col p-6`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id="config-guias-titulo" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            Configurar Situação de Guias
          </h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div role="tablist" className="mb-4 flex gap-1 border-b border-gray-200 dark:border-gray-700">
          {(
            [
              ['fontes', 'Fontes excluídas'],
              ['motivos', 'Motivos sugeridos'],
              ['importar', 'Importar período'],
              ['setores', 'Setores dos usuários'],
            ] as const
          ).map(([id, rotulo]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={aba === id}
              onClick={() => setAba(id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${aba === id ? 'border-blue-600 font-semibold text-blue-600' : 'border-transparent text-gray-600 dark:text-gray-400'}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {aba === 'fontes' && <Fontes />}
          {aba === 'motivos' && <Motivos />}
          {aba === 'importar' && <Importar />}
          {aba === 'setores' && <Setores />}
        </div>
      </div>
    </div>
  );
};

const Fontes: React.FC = () => {
  const { user } = useAuth();
  const [fontes, setFontes] = useState<FonteExcluida[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [novoId, setNovoId] = useState('');
  const [novoNome, setNovoNome] = useState('');

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('guia_fontes_excluidas').select('id_fonte_pagadora, nome').order('nome');
    if (error) setErro(error.message);
    else setFontes((data ?? []) as FonteExcluida[]);
  }, []);
  useEffect(() => void carregar(), [carregar]);

  const executar = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    setErro(error ? error.message : null);
    await carregar();
  };

  const adicionar = async () => {
    const id = Number(novoId);
    if (!Number.isInteger(id) || id <= 0 || !novoNome.trim()) {
      setErro('Informe o código da fonte pagadora no apLIS e o nome.');
      return;
    }
    await executar(
      supabase
        .from('guia_fontes_excluidas')
        .upsert({ id_fonte_pagadora: id, nome: novoNome.trim(), updated_at: new Date().toISOString(), updated_by: user?.id ?? null }),
    );
    setNovoId('');
    setNovoNome('');
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Toda fonte pagadora entra na fila, menos as desta lista. Vale para as próximas importações: as guias que já estão na fila ficam, e uma fonte retirada daqui só traz as admissões antigas com o "Importar período".
      </p>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <input className={`${CAMPO} w-28`} inputMode="numeric" placeholder="Código" value={novoId} onChange={(e) => setNovoId(e.target.value)} aria-label="Código da fonte pagadora" />
        <input className={`${CAMPO} flex-1`} placeholder="Nome" value={novoNome} onChange={(e) => setNovoNome(e.target.value)} aria-label="Nome da fonte pagadora" />
        <button type="button" className={BOTAO_SEC} onClick={() => void adicionar()}>
          <Plus className="h-4 w-4" /> Adicionar
        </button>
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {fontes.map((f) => (
          <li key={f.id_fonte_pagadora} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-gray-800 dark:text-gray-200">
              <span className="font-mono text-gray-500">{f.id_fonte_pagadora}</span> · {f.nome}
            </span>
            <button
              type="button"
              aria-label={`Retirar ${f.nome} da lista (passa a entrar na fila)`}
              className="rounded-lg p-1 text-gray-500 hover:bg-red-50 hover:text-red-600"
              onClick={() => void executar(supabase.from('guia_fontes_excluidas').delete().eq('id_fonte_pagadora', f.id_fonte_pagadora))}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const Motivos: React.FC = () => {
  const [motivos, setMotivos] = useState<MotivoSugerido[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState('');

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('guia_motivos_sugeridos').select('id, texto, ordem, ativo').order('ordem');
    if (error) setErro(error.message);
    else setMotivos((data ?? []) as MotivoSugerido[]);
  }, []);
  useEffect(() => void carregar(), [carregar]);

  const executar = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    setErro(error ? error.message : null);
    await carregar();
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-gray-400">Sugestões que aparecem ao marcar Não recebido ou Devolvido. O motivo continua livre.</p>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
      <div className="flex gap-2">
        <input className={`${CAMPO} flex-1`} placeholder="Novo motivo" value={novo} onChange={(e) => setNovo(e.target.value)} aria-label="Novo motivo" />
        <button
          type="button"
          className={BOTAO_SEC}
          onClick={() => {
            if (!novo.trim()) return;
            const ordem = (motivos[motivos.length - 1]?.ordem ?? 0) + 10;
            void executar(supabase.from('guia_motivos_sugeridos').insert({ texto: novo.trim(), ordem })).then(() => setNovo(''));
          }}
        >
          <Plus className="h-4 w-4" /> Adicionar
        </button>
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {motivos.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className={m.ativo ? 'text-gray-800 dark:text-gray-200' : 'text-gray-400 line-through'}>{m.texto}</span>
            <span className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
                <input
                  type="checkbox"
                  className="checkbox-flow"
                  checked={m.ativo}
                  onChange={(e) => void executar(supabase.from('guia_motivos_sugeridos').update({ ativo: e.target.checked, updated_at: new Date().toISOString() }).eq('id', m.id))}
                />
                Ativo
              </label>
              <button
                type="button"
                aria-label={`Excluir ${m.texto}`}
                className="rounded-lg p-1 text-gray-500 hover:bg-red-50 hover:text-red-600"
                onClick={() => void executar(supabase.from('guia_motivos_sugeridos').delete().eq('id', m.id))}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const hojeIso = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const Importar: React.FC = () => {
  const [fonte, setFonte] = useState<'ambas' | 'admissao' | 'aplis'>('ambas');
  const [desde, setDesde] = useState(diasAtras(7));
  const [ate, setAte] = useState(hojeIso());
  const [rodando, setRodando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  const rodar = async () => {
    setRodando(true);
    setResultado(null);
    try {
      // Dias inteiros no relógio de Brasília: 00h do início até 00h do dia seguinte ao fim.
      const resumos = await importarGuias(fonte, `${desde}T00:00:00-03:00`, new Date(Date.parse(`${ate}T00:00:00-03:00`) + 86_400_000).toISOString());
      setResultado(
        resumos
          .map((r) => `${r.fonte === 'admissao' ? 'Sistema de Admissão' : 'Backup do apLIS'}: ${r.status === 'ok' ? `${r.lidas} lidas, ${r.importadas} novas na fila` : r.erro ?? r.status}`)
          .join(' · '),
      );
    } catch (e) {
      setResultado(e instanceof Error ? e.message : 'Não foi possível importar.');
    } finally {
      setRodando(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Relê um período (até 31 dias) e inclui na fila o que falta. Nenhuma guia existente muda de status. Use para a carga inicial ou para recuperar uma falha de leitura.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
          Fonte
          <select className={CAMPO} value={fonte} onChange={(e) => setFonte(e.target.value as typeof fonte)}>
            <option value="ambas">Sistema de Admissão e backup do apLIS</option>
            <option value="admissao">Só o sistema de Admissão</option>
            <option value="aplis">Só o backup do apLIS</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
          De
          <input type="date" className={CAMPO} value={desde} max={ate} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
          Até
          <input type="date" className={CAMPO} value={ate} min={desde} max={hojeIso()} onChange={(e) => setAte(e.target.value)} />
        </label>
        <button type="button" className={BOTAO_SEC} onClick={() => void rodar()} disabled={rodando}>
          {rodando && <Loader2 className="h-4 w-4 animate-spin" />}
          Importar
        </button>
      </div>
      {resultado && <p className="text-sm text-gray-700 dark:text-gray-300" aria-live="polite">{resultado}</p>}
    </div>
  );
};

export default ConfigGuiasModal;

const rotulo = (s: SetorGuia | null) => (s ? ROTULO_SETOR[s] : '—');

/** Setor no apLIS × cargo no FlowLab de quem admite guias; o que vale e onde os dois não batem. */
const Setores: React.FC = () => {
  const [dados, setDados] = useState<{ usuarios: ComparacaoSetor[]; aplisDisponivel: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    compararSetores().then(setDados, (e: unknown) => setErro(e instanceof Error ? e.message : 'Não foi possível carregar.'));
  }, []);
  if (erro) return <p className="text-sm text-red-600">{erro}</p>;
  if (!dados) return <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-gray-400" />;
  const divergentes = dados.usuarios.filter((u) => u.diverge).length;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-gray-600 dark:text-gray-400">
        O setor da guia é o de quem a admitiu: vale o setor no apLIS (2 Admissão, 24 Atendimento); com os dois ou nenhum, o cargo no FlowLab. Guias de quem é do
        Atendimento só entram quando o Atendimento bipa o envio. Ajuste o cadastro onde os dois não batem.
      </p>
      {!dados.aplisDisponivel && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">O backup do apLIS não respondeu: só o cargo do FlowLab aparece.</p>}
      {divergentes > 0 && <p className="font-semibold text-amber-700">{divergentes} {divergentes === 1 ? 'usuário com setores que não batem' : 'usuários com setores que não batem'}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead className="text-gray-500">
            <tr>
              <th className="py-1.5 pr-2">Usuário (FlowLab · cargo)</th>
              <th className="py-1.5 pr-2">apLIS (login · setores)</th>
              <th className="py-1.5 pr-2">Setor das guias</th>
            </tr>
          </thead>
          <tbody>
            {dados.usuarios.map((u) => (
              <tr key={u.login} className={`border-t border-gray-100 dark:border-gray-700 ${u.diverge ? 'bg-amber-50 dark:bg-amber-900/20' : ''}`}>
                <td className="py-1.5 pr-2">
                  {u.nomeFlow ?? <span className="text-gray-400">sem usuário vinculado</span>}
                  {u.cargoFlow && <span className="block text-gray-500">{u.cargoFlow} → {rotulo(u.setorFlow)}</span>}
                </td>
                <td className="py-1.5 pr-2">
                  {u.nomeAplis ?? u.login} <span className="text-gray-500">· {u.login}</span>
                  <span className="block text-gray-500">{u.setoresAplis.length ? u.setoresAplis.join(', ') : 'sem setor'} → {rotulo(u.setorAplis)}</span>
                </td>
                <td className="py-1.5 pr-2 font-semibold">
                  {rotulo(u.setor)}
                  {u.diverge && <span className="block font-normal text-amber-700">não bate</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
