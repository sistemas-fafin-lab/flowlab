import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { ArrowLeft, Check, FileText, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import Select from '../Select';
import { useModelosResposta, type ModeloParaSalvar } from '../../hooks/useModelosResposta';
import {
  CAMPOS_AUTOMATICOS,
  MODELO_NOME_MAX,
  MODELO_TEXTO_MAX,
  camposAutomaticos,
  extrairCampos,
  modelosDoChamado,
  preencher,
  rotuloDoCampo,
  validarModelo,
  type ChamadoParaModelo,
  type ModeloResposta,
  type TipoChamado,
} from '../../utils/itModelosResposta';

// Modelos de resposta da TI: botão que abre uma janela para escolher um modelo, preencher só os
// campos que mudam de um chamado para o outro e levar o texto pronto para a mensagem ou para a
// resolução. Os mesmos modelos se criam, editam e excluem ali mesmo. Só aparece para a TI.

const ROTULO_TIPO: Record<TipoChamado, string> = {
  suporte: 'Suporte',
  desenvolvimento: 'Desenvolvimento',
  consultoria: 'Consultoria',
  novo_colaborador: 'Novo colaborador',
};

const OPCOES_TIPO = [
  { value: '', label: 'Todos os chamados' },
  ...(Object.entries(ROTULO_TIPO) as [TipoChamado, string][]).map(([value, label]) => ({ value, label })),
];

const campoClass =
  'w-full bg-slate-50/60 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-violet-500/10 focus:border-violet-500 transition-all disabled:opacity-60';
const rotuloClass = 'block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1';
const botaoPrimarioClass =
  'inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 shadow-lg shadow-violet-500/25 disabled:opacity-50 disabled:cursor-not-allowed transition-all';
const botaoSecundarioClass =
  'px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-all';

// ── Botão ───────────────────────────────────────────────────────────────────

interface ModelosRespostaProps {
  chamado: ChamadoParaModelo;
  /** Recebe o texto já preenchido; quem chama decide se troca ou acrescenta ao campo. */
  onUsar: (texto: string) => void;
  /** 'icone' cabe ao lado do clipe da conversa; 'texto' vai em cima de um campo. */
  variante?: 'icone' | 'texto';
  disabled?: boolean;
}

const ModelosResposta: React.FC<ModelosRespostaProps> = ({ chamado, onUsar, variante = 'texto', disabled }) => {
  const [aberto, setAberto] = useState(false);
  const { modelos, carregando, erro, salvar, excluir } = useModelosResposta(aberto);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        disabled={disabled}
        title="Modelos de resposta"
        aria-label="Modelos de resposta"
        className={
          variante === 'icone'
            ? 'p-2 rounded-xl text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex-shrink-0'
            : 'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-900/50 disabled:opacity-50 transition-colors'
        }
      >
        <FileText className={variante === 'icone' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
        {variante === 'texto' && 'Modelos'}
      </button>
      {aberto && (
        <DialogoModelos
          chamado={chamado}
          modelos={modelos}
          carregando={carregando}
          erro={erro}
          onSalvar={salvar}
          onExcluir={excluir}
          onUsar={(texto) => {
            onUsar(texto);
            setAberto(false);
          }}
          onFechar={() => setAberto(false)}
        />
      )}
    </>
  );
};

export default ModelosResposta;

// ── Janela ──────────────────────────────────────────────────────────────────

type Tela = { vai: 'lista' } | { vai: 'usar'; modelo: ModeloResposta } | { vai: 'editar'; modelo: ModeloResposta | null };

export interface DialogoModelosProps {
  chamado: ChamadoParaModelo;
  modelos: ModeloResposta[];
  carregando: boolean;
  erro: string | null;
  onSalvar: (m: ModeloParaSalvar) => Promise<string | null>;
  onExcluir: (id: string) => Promise<string | null>;
  onUsar: (texto: string) => void;
  onFechar: () => void;
}

export const DialogoModelos: React.FC<DialogoModelosProps> = ({
  chamado,
  modelos,
  carregando,
  erro,
  onSalvar,
  onExcluir,
  onUsar,
  onFechar,
}) => {
  const [tela, setTela] = useState<Tela>({ vai: 'lista' });
  const emLista = tela.vai === 'lista';

  // Esc volta para a lista (ou fecha, se já está nela). Em captura e sem deixar passar: o chamado e
  // a janela de resolução, por baixo, também fecham com Esc e não podem ir junto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (emLista) onFechar();
      else setTela({ vai: 'lista' });
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [emLista, onFechar]);

  const titulo = tela.vai === 'lista' ? 'Modelos de resposta' : tela.vai === 'usar' ? tela.modelo.nome : tela.modelo ? 'Editar modelo' : 'Novo modelo';

  return ReactDOM.createPortal(
    <div
      onClick={(e) => {
        e.stopPropagation();
        onFechar();
      }}
      style={{ zIndex: 500 }}
      className="fixed inset-0 bg-slate-900/30 dark:bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modelos-resposta-titulo"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl max-h-[88vh] flex flex-col bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/60 dark:border-slate-700/60 rounded-3xl shadow-2xl shadow-black/20 animate-scale-in"
      >
        <div className="flex items-center gap-2 px-5 pt-5 pb-3">
          {!emLista && (
            <button
              type="button"
              onClick={() => setTela({ vai: 'lista' })}
              aria-label="Voltar para a lista de modelos"
              className="p-1.5 -ml-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h3 id="modelos-resposta-titulo" className="flex-1 min-w-0 truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            {titulo}
          </h3>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {tela.vai === 'lista' && (
          <ListaModelos
            chamado={chamado}
            modelos={modelos}
            carregando={carregando}
            erro={erro}
            onExcluir={onExcluir}
            onEscolher={(modelo) => setTela({ vai: 'usar', modelo })}
            onEditar={(modelo) => setTela({ vai: 'editar', modelo })}
            onNovo={() => setTela({ vai: 'editar', modelo: null })}
          />
        )}
        {tela.vai === 'usar' && (
          <UsarModelo key={tela.modelo.id} chamado={chamado} modelo={tela.modelo} onUsar={onUsar} onVoltar={() => setTela({ vai: 'lista' })} />
        )}
        {tela.vai === 'editar' && (
          <EditarModelo
            key={tela.modelo?.id ?? 'novo'}
            modelo={tela.modelo}
            onSalvar={onSalvar}
            onVoltar={() => setTela({ vai: 'lista' })}
          />
        )}
      </div>
    </div>,
    document.body,
  );
};

// ── Lista ───────────────────────────────────────────────────────────────────

const ListaModelos: React.FC<{
  chamado: ChamadoParaModelo;
  modelos: ModeloResposta[];
  carregando: boolean;
  erro: string | null;
  onExcluir: (id: string) => Promise<string | null>;
  onEscolher: (m: ModeloResposta) => void;
  onEditar: (m: ModeloResposta) => void;
  onNovo: () => void;
}> = ({ chamado, modelos, carregando, erro, onExcluir, onEscolher, onEditar, onNovo }) => {
  const visiveis = useMemo(() => modelosDoChamado(modelos, chamado.request_type), [modelos, chamado.request_type]);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  const excluir = async (id: string) => {
    setExcluindo(true);
    setFalha(await onExcluir(id));
    setExcluindo(false);
    setConfirmando(null);
  };

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 pb-2">
        {carregando && modelos.length === 0 && (
          <p className="flex items-center gap-2 px-2 py-6 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Carregando modelos…
          </p>
        )}
        {erro && (
          <p role="alert" className="mx-2 my-2 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200/70 dark:border-red-800/50 rounded-xl px-3 py-2">
            {erro}
          </p>
        )}
        {falha && (
          <p role="alert" className="mx-2 my-2 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200/70 dark:border-red-800/50 rounded-xl px-3 py-2">
            {falha}
          </p>
        )}
        {!carregando && !erro && visiveis.length === 0 && (
          <p className="px-2 py-6 text-sm text-slate-500 dark:text-slate-400">
            Nenhum modelo para este chamado ainda. Crie o primeiro: escreva o texto uma vez e marque com{' '}
            <code className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-xs">{'{{campo}}'}</code> o que muda a cada chamado.
          </p>
        )}
        <ul className="space-y-1">
          {visiveis.map((m) => (
            <li key={m.id} className="flex items-stretch gap-1 rounded-xl hover:bg-violet-50/70 dark:hover:bg-violet-500/10 transition-colors">
              <button type="button" onClick={() => onEscolher(m)} className="flex-1 min-w-0 text-left px-3 py-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{m.nome}</span>
                  {m.tipo_chamado && (
                    <span className="flex-shrink-0 px-1.5 py-0.5 text-[10px] font-semibold rounded-md bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300">
                      {ROTULO_TIPO[m.tipo_chamado]}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{m.texto}</span>
              </button>
              {confirmando === m.id ? (
                <div className="flex items-center gap-1 pr-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Excluir?</span>
                  <button
                    type="button"
                    onClick={() => excluir(m.id)}
                    disabled={excluindo}
                    className="px-2 py-1 font-semibold text-red-600 dark:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
                  >
                    {excluindo ? '…' : 'Sim'}
                  </button>
                  <button type="button" onClick={() => setConfirmando(null)} disabled={excluindo} className="px-2 py-1 text-slate-500 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                    Não
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-0.5 pr-2">
                  <button
                    type="button"
                    onClick={() => onEditar(m)}
                    aria-label={`Editar o modelo ${m.nome}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFalha(null);
                      setConfirmando(m.id);
                    }}
                    aria-label={`Excluir o modelo ${m.nome}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex justify-end px-5 py-3 border-t border-slate-200/60 dark:border-slate-800/60">
        <button type="button" onClick={onNovo} className={botaoPrimarioClass}>
          <Plus className="w-4 h-4" /> Novo modelo
        </button>
      </div>
    </>
  );
};

// ── Preencher e usar ────────────────────────────────────────────────────────

const UsarModelo: React.FC<{
  chamado: ChamadoParaModelo;
  modelo: ModeloResposta;
  onUsar: (texto: string) => void;
  onVoltar: () => void;
}> = ({ chamado, modelo, onUsar, onVoltar }) => {
  const campos = useMemo(() => extrairCampos(modelo.texto), [modelo.texto]);
  const automaticos = useMemo(() => camposAutomaticos(chamado), [chamado]);
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(campos.map((c) => [c, automaticos[c] ?? ''])),
  );
  // O texto sai dos campos até a TI mexer nele; a partir daí vale o que ela escreveu (`editado`).
  const [editado, setEditado] = useState<string | null>(null);
  const gerado = preencher(modelo.texto, valores);
  const texto = editado ?? gerado;
  // O que ainda tem {{campo}} no texto final: o que falta preencher (ou tirar).
  const pendentes = extrairCampos(texto);
  const podeUsar = pendentes.length === 0 && texto.trim() !== '';
  const primeiroVazio = campos.find((c) => !(valores[c] ?? '').trim());

  const usar = () => {
    if (podeUsar) onUsar(texto.trim());
  };

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 pb-3 space-y-4">
        {campos.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {campos.map((c) => (
              <div key={c}>
                <label htmlFor={`modelo-campo-${c}`} className={rotuloClass}>
                  {rotuloDoCampo(c)}
                  {automaticos[c] && <span className="ml-1.5 font-normal text-slate-400">do chamado</span>}
                </label>
                <input
                  id={`modelo-campo-${c}`}
                  type="text"
                  value={valores[c] ?? ''}
                  onChange={(e) => setValores((v) => ({ ...v, [c]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      usar();
                    }
                  }}
                  autoFocus={c === primeiroVazio || (primeiroVazio === undefined && c === campos[0])}
                  autoComplete="off"
                  spellCheck={false}
                  className={campoClass}
                />
              </div>
            ))}
          </div>
        )}
        <div>
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <label htmlFor="modelo-texto-final" className={`${rotuloClass} mb-0`}>
              Como vai ficar <span className="font-normal text-slate-400">(pode editar)</span>
            </label>
            {editado !== null && (
              <button
                type="button"
                onClick={() => setEditado(null)}
                className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
              >
                Refazer a partir do modelo
              </button>
            )}
          </div>
          <textarea
            id="modelo-texto-final"
            value={texto}
            // Voltar a ficar igual ao gerado desfaz a edição: os campos voltam a valer.
            onChange={(e) => setEditado(e.target.value === gerado ? null : e.target.value)}
            autoFocus={campos.length === 0}
            rows={12}
            spellCheck
            className={`${campoClass} font-sans leading-relaxed resize-y custom-scrollbar`}
          />
          {editado !== null && (
            <p className="mt-1 text-xs text-slate-400">
              Você editou o texto: mudar um campo acima não altera mais o que está aqui.
            </p>
          )}
          {pendentes.length > 0 && (
            <p role="status" className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">
              Ainda falta preencher: {pendentes.map((c) => rotuloDoCampo(c).toLowerCase()).join(', ')}.
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200/60 dark:border-slate-800/60">
        <button type="button" onClick={onVoltar} className={botaoSecundarioClass}>
          Voltar
        </button>
        <button type="button" onClick={usar} disabled={!podeUsar} className={botaoPrimarioClass}>
          <Check className="w-4 h-4" /> Usar este texto
        </button>
      </div>
    </>
  );
};

// ── Criar e editar ──────────────────────────────────────────────────────────

const EditarModelo: React.FC<{
  modelo: ModeloResposta | null;
  onSalvar: (m: ModeloParaSalvar) => Promise<string | null>;
  onVoltar: () => void;
}> = ({ modelo, onSalvar, onVoltar }) => {
  const [nome, setNome] = useState(modelo?.nome ?? '');
  const [texto, setTexto] = useState(modelo?.texto ?? '');
  const [tipo, setTipo] = useState<TipoChamado | ''>(modelo?.tipo_chamado ?? '');
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const textoRef = useRef<HTMLTextAreaElement>(null);

  const erros = validarModelo({ nome, texto });
  const automaticos = CAMPOS_AUTOMATICOS.map((c) => c.campo);
  const proprios = extrairCampos(texto).filter((c) => !automaticos.includes(c));

  const inserirCampo = (campo: string) => {
    const marca = `{{${campo}}}`;
    const area = textoRef.current;
    const ini = area?.selectionStart ?? texto.length;
    const fim = area?.selectionEnd ?? ini;
    setTexto(texto.slice(0, ini) + marca + texto.slice(fim));
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(ini + marca.length, ini + marca.length);
    });
  };

  const salvar = async () => {
    setTentou(true);
    if (erros.nome || erros.texto) return;
    setSalvando(true);
    setFalha(null);
    const erro = await onSalvar({ id: modelo?.id, nome, texto, tipo_chamado: tipo || null });
    setSalvando(false);
    if (erro) setFalha(erro);
    else onVoltar();
  };

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 pb-3 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_12rem] gap-3">
          <div>
            <label htmlFor="modelo-nome" className={rotuloClass}>
              Nome <span className="text-red-500">*</span>
            </label>
            <input
              id="modelo-nome"
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={MODELO_NOME_MAX + 20}
              autoFocus={!modelo}
              disabled={salvando}
              aria-invalid={tentou && !!erros.nome}
              placeholder="Ex.: Novo colaborador — acessos"
              className={campoClass}
            />
            {tentou && erros.nome && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{erros.nome}</p>}
          </div>
          <div>
            <label htmlFor="modelo-tipo" className={rotuloClass}>
              Aparece em
            </label>
            <Select
              id="modelo-tipo"
              value={tipo}
              onChange={(v) => setTipo(v as TipoChamado | '')}
              options={OPCOES_TIPO}
              tone="vidro"
              disabled={salvando}
              controlClass={campoClass}
            />
          </div>
        </div>

        <div>
          <div className="flex items-baseline justify-between mb-1">
            <label htmlFor="modelo-texto" className={`${rotuloClass} mb-0`}>
              Texto <span className="text-red-500">*</span>
            </label>
            <span className={`text-[11px] tabular-nums ${texto.trim().length > MODELO_TEXTO_MAX ? 'text-red-500' : 'text-slate-400'}`}>
              {texto.trim().length}/{MODELO_TEXTO_MAX}
            </span>
          </div>
          <textarea
            id="modelo-texto"
            ref={textoRef}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={11}
            disabled={salvando}
            aria-invalid={tentou && !!erros.texto}
            placeholder={'Escreva o texto e use {{campo}} no que muda a cada chamado.\nEx.: usuário: {{login}}'}
            className={`${campoClass} resize-y leading-relaxed`}
          />
          {tentou && erros.texto && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{erros.texto}</p>}
        </div>

        <div className="space-y-1.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Campos do chamado, preenchidos sozinhos (clique para inserir onde está o cursor):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CAMPOS_AUTOMATICOS.map((c) => (
              <button
                key={c.campo}
                type="button"
                onClick={() => inserirCampo(c.campo)}
                disabled={salvando}
                title={c.descricao}
                className="px-2 py-0.5 text-xs font-mono rounded-md bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-500/25 disabled:opacity-50 transition-colors"
              >
                {`{{${c.campo}}}`}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Qualquer outro nome entre chaves vira uma caixa para preencher a cada uso
            {proprios.length > 0 && (
              <>
                : <span className="font-mono">{proprios.map((c) => `{{${c}}}`).join(' ')}</span>
              </>
            )}
            .
          </p>
        </div>

        {falha && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200/70 dark:border-red-800/50 rounded-xl px-3 py-2">
            {falha}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200/60 dark:border-slate-800/60">
        <button type="button" onClick={onVoltar} disabled={salvando} className={botaoSecundarioClass}>
          Cancelar
        </button>
        <button type="button" onClick={salvar} disabled={salvando} className={botaoPrimarioClass}>
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          {salvando ? 'Salvando…' : 'Salvar modelo'}
        </button>
      </div>
    </>
  );
};
