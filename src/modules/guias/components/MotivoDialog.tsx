import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { buscarUsuariosAplis, ErroApiGuias, type UsuarioAplis } from '../hooks/api';
import type { Guia } from '../types';
import { destinoPadrao, ROTULO_STATUS, SETORES_DESTINO, type EscolhaDestino } from '../utils/dominio';
import { nomeConvenio } from '../utils/filtros';
import { BOTAO_SEC, CARD } from './compartilhados';

// Confirmação de Não recebido / Devolvido: motivo obrigatório, digitado livremente com
// sugestões (guia_motivos_sugeridos). A confirmação cria a tarefa no apLIS, por padrão para quem
// admitiu a requisição (sem esse registro, para o setor Admissão); dá para mandar à Admissão, ao
// Atendimento ou a outra pessoa.

const SUGESTOES_PADRAO = [
  'Falta senha de autorização',
  'Falta assinatura do paciente',
  'Pedido médico divergente',
  'Pedido médico sem carimbo e/ou assinatura',
  'Guia sem assinatura',
  'Biópsia com código errado',
  'Guia não veio no malote',
  'Veio só a cópia da guia',
];

export function useMotivosSugeridos(): string[] {
  const [motivos, setMotivos] = useState<string[]>(SUGESTOES_PADRAO);
  useEffect(() => {
    let cancelado = false;
    supabase
      .from('guia_motivos_sugeridos')
      .select('texto')
      .eq('ativo', true)
      .order('ordem')
      .then(({ data, error }) => {
        if (!cancelado && !error && data?.length) setMotivos(data.map((m: { texto: string }) => m.texto));
      });
    return () => {
      cancelado = true;
    };
  }, []);
  return motivos;
}

interface Props {
  guia: Guia;
  status: 'nao_recebido' | 'devolvido';
  onConfirmar: (motivo: string, destino: EscolhaDestino) => Promise<void>;
  onCancelar: () => void;
}

const MotivoDialog: React.FC<Props> = ({ guia, status, onConfirmar, onCancelar }) => {
  const sugestoes = useMotivosSugeridos();
  const [motivo, setMotivo] = useState(guia.motivo ?? '');
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const vazio = !motivo.trim();
  const tipoTarefa = status === 'devolvido' ? '43 "Guia Devolvida"' : '32 "Guia Não recebida no Faturamento"';
  const [destino, setDestino] = useState<EscolhaDestino>(() => destinoPadrao(guia));
  const [tipoDestino, setTipoDestino] = useState<EscolhaDestino['tipo']>(() => destinoPadrao(guia).tipo);
  const faltaPessoa = tipoDestino === 'usuario' && destino.tipo !== 'usuario';

  useEffect(() => {
    campo.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !enviando) onCancelar();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onCancelar, enviando]);

  const confirmar = async () => {
    setTentou(true);
    if (vazio) {
      campo.current?.focus();
      return;
    }
    if (faltaPessoa) return;
    setEnviando(true);
    try {
      await onConfirmar(motivo.trim(), destino);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="motivo-titulo">
      <div className={`${CARD} max-h-[90vh] w-full max-w-lg overflow-y-auto p-6`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id="motivo-titulo" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              Marcar como {ROTULO_STATUS[status]}
            </h2>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
              {guia.cod_requisicao} · {guia.paciente_nome ?? 'Paciente não informado'} · {nomeConvenio(guia)}
            </p>
          </div>
          <button type="button" onClick={onCancelar} disabled={enviando} aria-label="Fechar" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label htmlFor="motivo-texto" className="text-sm font-medium text-gray-700 dark:text-gray-300">
          Motivo (obrigatório)
        </label>
        <textarea
          id="motivo-texto"
          ref={campo}
          rows={3}
          maxLength={1000}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          aria-invalid={tentou && vazio}
          aria-describedby="motivo-ajuda"
          className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm dark:bg-gray-900 dark:text-gray-100 ${
            tentou && vazio ? 'border-red-500 ring-2 ring-red-200' : 'border-gray-300 dark:border-gray-600'
          }`}
          placeholder="Diga o motivo"
        />
        <p id="motivo-ajuda" className={`mt-1 text-xs ${tentou && vazio ? 'text-red-600' : 'text-gray-500'}`}>
          {tentou && vazio ? 'Escreva o motivo para confirmar.' : `O texto vai na tarefa ${tipoTarefa} no apLIS.`}
        </p>

        <div className="mt-3 flex flex-wrap gap-2" aria-label="Sugestões de motivo">
          {sugestoes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setMotivo(s)}
              className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200"
            >
              {s}
            </button>
          ))}
        </div>

        <DestinoTarefa
          guia={guia}
          tipo={tipoDestino}
          escolhido={destino}
          erro={tentou && faltaPessoa}
          onTipo={(t) => {
            setTipoDestino(t);
            if (t !== 'usuario') setDestino({ tipo: t } as EscolhaDestino);
          }}
          onPessoa={(u) => setDestino({ tipo: 'usuario', idUsuario: u.id, nome: u.nome })}
        />

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={BOTAO_SEC} onClick={onCancelar} disabled={enviando}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void confirmar()}
            disabled={enviando}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirmar {ROTULO_STATUS[status]}
          </button>
        </div>
      </div>
    </div>
  );
};

const OPCAO = 'flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-sm';
const OPCAO_ATIVA = 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-900/30';
const OPCAO_INATIVA = 'border-gray-200 hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700/50';

/** "Enviar tarefa para": quem admitiu (padrão), setor Admissão, setor Atendimento ou outra pessoa. */
const DestinoTarefa: React.FC<{
  guia: Guia;
  tipo: EscolhaDestino['tipo'];
  escolhido: EscolhaDestino;
  erro: boolean;
  onTipo: (t: EscolhaDestino['tipo']) => void;
  onPessoa: (u: UsuarioAplis) => void;
}> = ({ guia, tipo, escolhido, erro, onTipo, onPessoa }) => {
  const temQuemAdmitiu = Boolean(guia.admitida_por_login?.trim());
  const opcoes: { tipo: EscolhaDestino['tipo']; rotulo: string; detalhe?: string; desabilitada?: boolean }[] = [
    {
      tipo: 'admitiu',
      rotulo: temQuemAdmitiu ? `Quem admitiu: ${guia.admitida_por_nome ?? guia.admitida_por_login}` : 'Quem admitiu',
      detalhe: temQuemAdmitiu ? 'Padrão' : 'Sem registro de quem admitiu esta requisição',
      desabilitada: !temQuemAdmitiu,
    },
    { tipo: 'admissao', rotulo: `Setor ${SETORES_DESTINO.admissao.nome}`, detalhe: temQuemAdmitiu ? undefined : 'Padrão' },
    { tipo: 'atendimento', rotulo: `Setor ${SETORES_DESTINO.atendimento.nome}` },
    { tipo: 'usuario', rotulo: 'Outra pessoa' },
  ];

  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Enviar tarefa para</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {opcoes.map((o) => (
          <label
            key={o.tipo}
            className={`${OPCAO} ${tipo === o.tipo ? OPCAO_ATIVA : OPCAO_INATIVA} ${o.desabilitada ? 'cursor-not-allowed opacity-50' : ''} ${
              o.tipo === 'admitiu' ? 'sm:col-span-2' : ''
            }`}
          >
            <input
              type="radio"
              name="destino-tarefa"
              className="mt-0.5"
              checked={tipo === o.tipo}
              disabled={o.desabilitada}
              onChange={() => onTipo(o.tipo)}
            />
            <span>
              <span className="text-gray-900 dark:text-gray-100">{o.rotulo}</span>
              {o.detalhe && <span className="block text-xs text-gray-500 dark:text-gray-400">{o.detalhe}</span>}
            </span>
          </label>
        ))}
      </div>
      {tipo === 'usuario' && (
        <BuscaPessoa escolhida={escolhido.tipo === 'usuario' ? escolhido : null} erro={erro} onEscolher={onPessoa} />
      )}
    </fieldset>
  );
};

/** Busca de usuário do apLIS (autocomplete do site, a partir de 3 letras). */
const BuscaPessoa: React.FC<{
  escolhida: { idUsuario: number; nome: string } | null;
  erro: boolean;
  onEscolher: (u: UsuarioAplis) => void;
}> = ({ escolhida, erro, onEscolher }) => {
  const [termo, setTermo] = useState('');
  const [resultados, setResultados] = useState<UsuarioAplis[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    const t = termo.trim();
    if (t.length < 3) {
      setResultados([]);
      setFalha(null);
      return;
    }
    let cancelado = false;
    const id = window.setTimeout(() => {
      setBuscando(true);
      buscarUsuariosAplis(t)
        .then((r) => {
          if (cancelado) return;
          setResultados(r);
          setFalha(r.length ? null : 'Ninguém encontrado no apLIS.');
        })
        .catch((e) => !cancelado && setFalha(e instanceof ErroApiGuias ? e.message : 'Não foi possível buscar no apLIS.'))
        .finally(() => !cancelado && setBuscando(false));
    }, 400);
    return () => {
      cancelado = true;
      window.clearTimeout(id);
    };
  }, [termo]);

  return (
    <div className="mt-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          placeholder="Nome ou login no apLIS"
          aria-label="Buscar pessoa no apLIS"
          aria-invalid={erro}
          className={`w-full rounded-xl border py-2 pl-9 pr-9 text-sm dark:bg-gray-900 dark:text-gray-100 ${
            erro ? 'border-red-500 ring-2 ring-red-200' : 'border-gray-300 dark:border-gray-600'
          }`}
        />
        {buscando && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />}
      </div>
      {escolhida && (
        <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
          Vai para: <strong>{escolhida.nome}</strong>
        </p>
      )}
      {erro && !escolhida && <p className="mt-1 text-xs text-red-600">Escolha a pessoa que vai receber a tarefa.</p>}
      {falha && <p className="mt-1 text-xs text-gray-500">{falha}</p>}
      {resultados.length > 0 && (
        <ul className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-600" role="listbox" aria-label="Pessoas do apLIS">
          {resultados.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                role="option"
                aria-selected={escolhida?.idUsuario === u.id}
                onClick={() => {
                  onEscolher(u);
                  setResultados([]);
                  setTermo('');
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700"
              >
                <span>{u.nome}</span>
                <span className="text-xs text-gray-500">{u.login}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MotivoDialog;
