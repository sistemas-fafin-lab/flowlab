// Leituras e gravações dos modelos de resposta da TI (`it_modelos_resposta`, RLS: só `canManageIT`).

import { supabase } from '../../../lib/supabase';
import { mensagemErroModelos, type ModeloResposta } from '../../../utils/itModelosResposta';
import type { ModeloParaSalvar } from '../types';

export interface DadosCriarModeloRespostaTI extends Omit<ModeloParaSalvar, 'id'> {
  created_by: string | null;
}

export interface DadosEditarModeloRespostaTI extends Omit<ModeloParaSalvar, 'id'> {
  id: string;
}

function normalizarCamposModelo(dados: Pick<ModeloParaSalvar, 'nome' | 'texto' | 'tipo_chamado'>) {
  return {
    nome: dados.nome.trim(),
    texto: dados.texto.trim(),
    tipo_chamado: dados.tipo_chamado,
  };
}

function validarGravacaoModelo(
  data: { id: string }[] | null,
  error: { code?: string } | null,
  acao: 'salvar' | 'excluir',
): void {
  if (error) {
    console.error(`Erro ao ${acao} modelo de resposta:`, error);
    throw new Error(mensagemErroModelos(error.code, acao));
  }
  // O RLS não dá erro quando recusa a gravação: só não altera nenhuma linha.
  if (!data?.length) {
    throw new Error(
      acao === 'salvar' ? 'Sem permissão para salvar modelos.' : 'Sem permissão para excluir modelos.',
    );
  }
}

export async function listarModelosRespostaTI(): Promise<ModeloResposta[]> {
  const { data, error } = await supabase
    .from('it_modelos_resposta')
    .select('id, nome, texto, tipo_chamado')
    .order('nome', { ascending: true });

  if (error) {
    console.error('Erro ao carregar modelos de resposta:', error);
    throw new Error(mensagemErroModelos(error.code, 'carregar'));
  }

  return (data ?? []) as ModeloResposta[];
}

export async function criarModeloRespostaTI(dados: DadosCriarModeloRespostaTI): Promise<void> {
  const { data, error } = await supabase
    .from('it_modelos_resposta')
    .insert({ ...normalizarCamposModelo(dados), created_by: dados.created_by })
    .select('id');

  validarGravacaoModelo(data, error, 'salvar');
}

export async function editarModeloRespostaTI(dados: DadosEditarModeloRespostaTI): Promise<void> {
  const { data, error } = await supabase
    .from('it_modelos_resposta')
    .update(normalizarCamposModelo(dados))
    .eq('id', dados.id)
    .select('id');

  validarGravacaoModelo(data, error, 'salvar');
}

export async function excluirModeloRespostaTI(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('it_modelos_resposta')
    .delete()
    .eq('id', id)
    .select('id');

  validarGravacaoModelo(data, error, 'excluir');
}
