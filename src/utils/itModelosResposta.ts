// ─── Modelos de resposta dos chamados de TI ──────────────────────────────────
// Texto pronto, com {{campo}} no que muda de um chamado para o outro. A tela de modelos pede só
// esses campos: os que o chamado já sabe (ver camposAutomaticos) vêm preenchidos, o resto a TI digita.
// Aqui ficam só as regras, sem tela nem banco (tabela it_modelos_resposta).

import { NOVO_COLABORADOR_TYPE, lerNovoColaborador } from './itNovoColaborador';
import { RESOLUCAO_MAX_CARACTERES } from './itResolucao';

export const MODELO_NOME_MAX = 80;
/** Igual ao limite do texto de resolução: um modelo tem de caber nele. */
export const MODELO_TEXTO_MAX = RESOLUCAO_MAX_CARACTERES;

export type TipoChamado = 'suporte' | 'desenvolvimento' | 'consultoria' | 'novo_colaborador';

export interface ModeloResposta {
  id: string;
  nome: string;
  texto: string;
  /** null = aparece em qualquer chamado */
  tipo_chamado: TipoChamado | null;
}

/** O que a tela precisa saber do chamado para preencher os campos automáticos. */
export interface ChamadoParaModelo {
  codigo: string;
  request_type?: string | null;
  description?: string | null;
  requester_name?: string | null;
}

// {{campo}}, com espaços opcionais dentro das chaves: {{ login }}. Nome em minúsculas, números e _.
const CAMPO_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** Campos do texto, em minúsculas, sem repetir, na ordem em que aparecem. */
export function extrairCampos(texto: string): string[] {
  const vistos = new Set<string>();
  for (const m of texto.matchAll(CAMPO_RE)) vistos.add(m[1].toLowerCase());
  return [...vistos];
}

/**
 * Troca cada {{campo}} pelo valor (sem espaços nas pontas). Campo sem valor fica como está, para
 * a prévia mostrar o que falta preencher.
 */
export function preencher(texto: string, valores: Readonly<Record<string, string>>): string {
  return texto.replace(CAMPO_RE, (marca: string, nome: string) => {
    const valor = (valores[nome.toLowerCase()] ?? '').trim();
    return valor || marca;
  });
}

/** "email_pessoal" → "Email pessoal", para rotular a caixa do campo. */
export function rotuloDoCampo(campo: string): string {
  const texto = campo.replace(/_/g, ' ').trim();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Campos que o chamado já sabe preencher. Os de "Novo colaborador" só valem nesse tipo. Login e
 * e-mail pessoal ficam de fora de propósito: mudam a cada pessoa e a TI quer digitá-los.
 */
export const CAMPOS_AUTOMATICOS: { campo: string; descricao: string }[] = [
  { campo: 'codigo', descricao: 'Código do chamado' },
  { campo: 'solicitante', descricao: 'Quem abriu o chamado' },
  { campo: 'nome', descricao: 'Novo colaborador: nome completo' },
  { campo: 'primeiro_nome', descricao: 'Novo colaborador: primeiro nome' },
  { campo: 'setor', descricao: 'Novo colaborador: setor' },
  { campo: 'cargo', descricao: 'Novo colaborador: cargo/função' },
];

/** Valores dos campos automáticos para este chamado; só entra o que tem valor. */
export function camposAutomaticos(chamado: ChamadoParaModelo): Record<string, string> {
  const valores: Record<string, string> = {
    codigo: chamado.codigo,
    solicitante: chamado.requester_name ?? '',
  };
  if (chamado.request_type === NOVO_COLABORADOR_TYPE) {
    const d = lerNovoColaborador(chamado.description);
    valores.nome = d.nomeCompleto;
    valores.primeiro_nome = d.nomeCompleto.split(/\s+/)[0] ?? '';
    valores.setor = d.setor;
    valores.cargo = d.cargo;
  }
  return Object.fromEntries(Object.entries(valores).filter(([, v]) => v.trim() !== ''));
}

export interface ErrosModelo {
  nome?: string;
  texto?: string;
}

export function validarModelo(m: { nome: string; texto: string }): ErrosModelo {
  const erros: ErrosModelo = {};
  const nome = m.nome.trim();
  const texto = m.texto.trim();
  if (!nome) erros.nome = 'Dê um nome ao modelo.';
  else if (nome.length > MODELO_NOME_MAX) erros.nome = `O nome passa de ${MODELO_NOME_MAX} caracteres.`;
  if (!texto) erros.texto = 'Escreva o texto do modelo.';
  else if (texto.length > MODELO_TEXTO_MAX) erros.texto = `O texto passa de ${MODELO_TEXTO_MAX} caracteres.`;
  return erros;
}

/** Modelos que valem para o chamado: os de qualquer chamado e os do tipo dele; os do tipo primeiro. */
export function modelosDoChamado(modelos: readonly ModeloResposta[], tipo: string | null | undefined): ModeloResposta[] {
  return modelos
    .filter((m) => m.tipo_chamado === null || m.tipo_chamado === tipo)
    .sort((a, b) => {
      const pa = a.tipo_chamado === null ? 1 : 0;
      const pb = b.tipo_chamado === null ? 1 : 0;
      return pa - pb || a.nome.localeCompare(b.nome, 'pt-BR');
    });
}

/** Põe o texto do modelo no campo: troca se estiver vazio; se já tem algo escrito, vai depois, após uma linha em branco. */
export function juntarNoTexto(atual: string, novo: string): string {
  return atual.trim() ? `${atual.trimEnd()}\n\n${novo}` : novo;
}

export type AcaoModelo = 'carregar' | 'salvar' | 'excluir';

/**
 * Mensagem para uma falha do banco ao mexer nos modelos. Separa as três causas que a TI consegue
 * resolver sozinha (migration não aplicada, falta de permissão, nome repetido) do resto.
 * `codigo` é o `code` do erro do Supabase: do Postgres (42P01, 42501, 23505) ou da API (PGRST205).
 */
export function mensagemErroModelos(codigo: string | undefined, acao: AcaoModelo): string {
  if (codigo === 'PGRST205' || codigo === '42P01') {
    return 'A tabela de modelos ainda não existe neste banco: falta aplicar a migration 20261202120000_it_modelos_resposta.sql.';
  }
  if (codigo === '42501') {
    return 'Sem permissão para mexer nos modelos: é preciso ter "Gerenciar TI" no cargo.';
  }
  if (codigo === '23505' && acao === 'salvar') return 'Já existe um modelo com esse nome.';
  const verbo = { carregar: 'carregar os', salvar: 'salvar o', excluir: 'excluir o' }[acao];
  return `Não foi possível ${verbo} modelo${acao === 'carregar' ? 's de resposta' : ''}.`;
}
