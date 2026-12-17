// api/_lib/qualidade/pdfOcorrencia.ts
// PDFs das ocorrências enviados ao Autentique, montados com os dados que as
// funções qa_oc_preparar_* devolvem (nunca com o que o navegador manda).
// O conteúdo sai de funções puras (testadas); o jsPDF só desenha.
// O texto do termo ainda precisa de validação do RH e do jurídico (design).

import { jsPDF } from 'jspdf';
import { EVENTO_ROTULO, formatarData, formatarDataHora } from '../../../src/modules/qualidade/domain/ocorrenciaTexto.js';

export interface Signatario {
  papel: 'colaborador' | 'supervisor' | 'qualidade' | 'diretoria';
  user_profile_id: string;
  nome: string;
  email: string;
}

/** Retorno de qa_oc_preparar_termo quando ainda não há termo em andamento. */
export interface DadosTermo {
  registro_id: string;
  envolvido_id: string;
  numero: string;
  data_fato: string | null;
  motivo_nome: string | null;
  descricao: string | null;
  orientacao: string | null;
  supervisor_nome: string | null;
  colaborador_nome: string;
  manifestacao: string | null;
  /** Classificação e medida deste colaborador (opcionais em termos antigos). */
  classificacao?: string | null;
  medida_nome?: string | null;
  signatarios: Signatario[];
}

/** Retorno de qa_oc_preparar_registro_final quando ainda não há documento em andamento. */
export interface DadosRegistroFinal {
  registro: {
    id: string;
    numero: string;
    data_fato: string | null;
    unidade: string | null;
    motivo_nome: string | null;
    cod_requisicao: string | null;
    departamento_nome: string | null;
    descricao: string | null;
    providencias_imediatas: string | null;
    impactos: string | null;
    classificacao: string | null;
    justificativa_classificacao: string | null;
    criado_por_nome: string | null;
    supervisor_nome: string | null;
    analise_supervisor: string | null;
    conversa_realizada: boolean;
    orientacao: string | null;
    precisa_treinamento: boolean;
    resolucao_supervisor: string | null;
    acoes_tomadas: string[];
    prazo_supervisor_em: string | null;
  };
  envolvidos: {
    nome: string; manifestacao: string | null; recusa_motivo: string | null; recusa_origem: string | null; ciencia_em: string | null;
    classificacao?: string | null; medida_nome?: string | null;
  }[];
  eventos: { acao: string; autor_nome: string | null; ocorrido_em: string; justificativa: string | null }[];
  signatarios: Signatario[];
}

export interface Secao {
  titulo: string;
  linhas: string[];
}

export interface ConteudoPdf {
  titulo: string;
  subtitulo: string;
  secoes: Secao[];
}

const ou = (v: string | null | undefined, vazio = '—') => (v && v.trim() ? v.trim() : vazio);
const CLASSIFICACAO: Record<string, string> = { baixo: 'Baixo', medio: 'Médio', alto: 'Alto', critico: 'Crítico' };
const rotuloRisco = (c: string | null | undefined) => (c ? CLASSIFICACAO[c] ?? c : '—');
const PAPEL: Record<Signatario['papel'], string> = {
  colaborador: 'Colaborador',
  supervisor: 'Supervisor',
  qualidade: 'Qualidade',
  diretoria: 'Diretoria administrativa',
};

const secaoSignatarios = (s: Signatario[]): Secao => ({
  titulo: 'Assinaturas (Autentique)',
  linhas: s.map((x) => `${PAPEL[x.papel]}: ${x.nome} <${x.email}>`),
});

/** Só os dados deste colaborador: sem análise nem outros envolvidos; a classificação e a medida são só as dele. */
export function conteudoTermo(d: DadosTermo): ConteudoPdf {
  return {
    titulo: 'Termo de ciência de ocorrência',
    subtitulo: `${d.numero} · ${d.colaborador_nome}`,
    secoes: [
      {
        titulo: 'Ocorrência',
        linhas: [`Data do fato: ${formatarData(d.data_fato)}`, `Motivo: ${ou(d.motivo_nome)}`, ou(d.descricao)],
      },
      { titulo: `Orientação dada por ${ou(d.supervisor_nome, 'supervisor')}`, linhas: [ou(d.orientacao)] },
      ...(d.medida_nome
        ? [{ titulo: 'Medida disciplinar', linhas: [`Classificação: ${rotuloRisco(d.classificacao)}`, `Medida aplicada: ${d.medida_nome}`] }]
        : []),
      { titulo: 'Manifestação do colaborador', linhas: [ou(d.manifestacao, 'Sem manifestação.')] },
      {
        titulo: 'Declaração',
        linhas: [
          `Eu, ${d.colaborador_nome}, declaro que li a ocorrência ${d.numero} e a orientação acima e que tive a oportunidade de me manifestar. A assinatura registra a ciência, não a concordância.`,
        ],
      },
      secaoSignatarios(d.signatarios),
    ],
  };
}

/** Seções do POP-QL-01, na ordem. */
export function conteudoRegistroFinal(d: DadosRegistroFinal): ConteudoPdf {
  const r = d.registro;
  return {
    titulo: 'Registro de ocorrência',
    subtitulo: r.numero,
    secoes: [
      {
        titulo: '1. Identificação',
        linhas: [
          `Data do fato: ${formatarData(r.data_fato)}`,
          `Unidade: ${ou(r.unidade)}`,
          `Motivo: ${ou(r.motivo_nome)}`,
          `Setor: ${ou(r.departamento_nome)}`,
          `Requisição: ${ou(r.cod_requisicao)}`,
          `Registrado por: ${ou(r.criado_por_nome)}`,
        ],
      },
      { titulo: '2. Descrição', linhas: [ou(r.descricao), `Providências imediatas: ${ou(r.providencias_imediatas)}`] },
      { titulo: '3. Impactos', linhas: [ou(r.impactos)] },
      {
        titulo: '4. Classificação e justificativa',
        linhas: [
          `Classificação: ${rotuloRisco(r.classificacao)}`,
          ou(r.justificativa_classificacao),
          ...d.envolvidos.map((e) => `${e.nome}: ${rotuloRisco(e.classificacao)} · medida: ${ou(e.medida_nome, 'nenhuma')}`),
        ],
      },
      {
        titulo: `5. Tratativa do supervisor (${ou(r.supervisor_nome)})`,
        linhas: [
          `Análise: ${ou(r.analise_supervisor)}`,
          `Conversa com o colaborador: ${r.conversa_realizada ? 'sim' : 'não'}`,
          `Orientação: ${ou(r.orientacao)}`,
          `Precisa de treinamento: ${r.precisa_treinamento ? 'sim' : 'não'}`,
        ],
      },
      {
        titulo: '6. Ciência dos envolvidos',
        linhas: d.envolvidos.map((e) =>
          e.recusa_motivo
            ? `${e.nome}: recusa (${e.recusa_origem === 'autentique' ? 'no Autentique' : 'registrada pelo supervisor'}) — ${e.recusa_motivo}`
            : `${e.nome}: ciente em ${formatarDataHora(e.ciencia_em)}. Manifestação: ${ou(e.manifestacao, 'sem manifestação')}`,
        ),
      },
      { titulo: '7. Resolução', linhas: [ou(r.resolucao_supervisor), `Prazo (3 dias úteis do envio): ${formatarData(r.prazo_supervisor_em)}`] },
      { titulo: '8. Ações tomadas', linhas: r.acoes_tomadas.length ? r.acoes_tomadas : ['—'] },
      {
        titulo: '9. Linha do tempo',
        linhas: d.eventos.map(
          (e) =>
            `${formatarDataHora(e.ocorrido_em)} · ${EVENTO_ROTULO[e.acao] ?? e.acao}${e.autor_nome ? ` · ${e.autor_nome}` : ''}${e.justificativa ? ` — ${e.justificativa}` : ''}`,
        ),
      },
      secaoSignatarios(d.signatarios),
    ],
  };
}

export function desenharPdf(c: ConteudoPdf): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margem = 18;
  const largura = doc.internal.pageSize.getWidth() - margem * 2;
  const fim = doc.internal.pageSize.getHeight() - margem;
  let y = margem;
  const escrever = (texto: string, tamanho: number, negrito = false, depois = 1.5) => {
    doc.setFont('helvetica', negrito ? 'bold' : 'normal');
    doc.setFontSize(tamanho);
    // Helvetica do jsPDF é WinAnsi: sem seta.
    for (const linha of doc.splitTextToSize(texto.replace(/→/g, '->'), largura) as string[]) {
      if (y > fim) {
        doc.addPage();
        y = margem;
      }
      doc.text(linha, margem, y);
      y += tamanho * 0.45;
    }
    y += depois;
  };
  escrever(c.titulo, 15, true, 1);
  escrever(c.subtitulo, 10, false, 5);
  for (const s of c.secoes) {
    escrever(s.titulo, 11, true, 1);
    for (const l of s.linhas) escrever(l, 9.5);
    y += 3;
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
