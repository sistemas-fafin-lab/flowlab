import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './useAuth';
import { mensagemErroModelos, type ModeloResposta, type TipoChamado } from '../utils/itModelosResposta';

// Modelos de resposta da TI (tabela it_modelos_resposta, RLS: só canManageIT). As gravações
// devolvem a mensagem de erro em texto, ou null quando deu certo, para a tela mostrar.

export interface ModeloParaSalvar {
  /** sem id = modelo novo */
  id?: string;
  nome: string;
  texto: string;
  tipo_chamado: TipoChamado | null;
}

export interface UseModelosResposta {
  modelos: ModeloResposta[];
  carregando: boolean;
  /** Falha ao carregar a lista (ex.: a migration ainda não foi aplicada neste banco). */
  erro: string | null;
  recarregar: () => Promise<void>;
  salvar: (m: ModeloParaSalvar) => Promise<string | null>;
  excluir: (id: string) => Promise<string | null>;
}

/** `ativo` adia a leitura até a tela de modelos abrir: quem não abre não consulta o banco. */
export function useModelosResposta(ativo: boolean): UseModelosResposta {
  const { userProfile } = useAuth();
  const userId = userProfile?.id ?? null;
  const [modelos, setModelos] = useState<ModeloResposta[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    setCarregando(true);
    const { data, error } = await supabase
      .from('it_modelos_resposta')
      .select('id, nome, texto, tipo_chamado')
      .order('nome', { ascending: true });
    if (error) {
      console.error('Erro ao carregar modelos de resposta:', error);
      setErro(mensagemErroModelos(error.code, 'carregar'));
    } else {
      setErro(null);
      setModelos((data ?? []) as ModeloResposta[]);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    if (ativo) void recarregar();
  }, [ativo, recarregar]);

  const salvar = useCallback(
    async (m: ModeloParaSalvar): Promise<string | null> => {
      const campos = { nome: m.nome.trim(), texto: m.texto.trim(), tipo_chamado: m.tipo_chamado };
      const { data, error } = m.id
        ? await supabase.from('it_modelos_resposta').update(campos).eq('id', m.id).select('id')
        : await supabase.from('it_modelos_resposta').insert({ ...campos, created_by: userId }).select('id');
      if (error) {
        console.error('Erro ao salvar modelo de resposta:', error);
        return mensagemErroModelos(error.code, 'salvar');
      }
      // O RLS não dá erro quando recusa a gravação: só não altera nenhuma linha.
      if (!data?.length) return 'Sem permissão para salvar modelos.';
      await recarregar();
      return null;
    },
    [recarregar, userId],
  );

  const excluir = useCallback(
    async (id: string): Promise<string | null> => {
      const { data, error } = await supabase.from('it_modelos_resposta').delete().eq('id', id).select('id');
      if (error) {
        console.error('Erro ao excluir modelo de resposta:', error);
        return mensagemErroModelos(error.code, 'excluir');
      }
      if (!data?.length) return 'Sem permissão para excluir modelos.';
      await recarregar();
      return null;
    },
    [recarregar],
  );

  return { modelos, carregando, erro, recarregar, salvar, excluir };
}
