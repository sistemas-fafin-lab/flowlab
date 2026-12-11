// api/_lib/faturamento/bdLab/tarefasImagensRequisicao.ts
// Tarefas e imagens de uma requisição no apLIS: o modal de tarefas da aba
// Pendências e o botão "Ver imagens".

import mysql from 'mysql2/promise';
import { comConexao, dataIso, inteiroOuNulo, numero, texto } from './conexao.js';

// --- Tarefas da requisição (modal do ícone de tarefas da aba Pendências) ---
// Todas as tarefas do apLIS da requisição, de qualquer setor. A maioria vai
// para um USUÁRIO (`IdDestinatario`), não para um setor (`CodSetor` vem nulo em
// ~99,8% das linhas, conferido em 27/10/2026), por isso o "Para" cai no setor
// e, sem ele, no usuário destinatário.

/** Tarefa do apLIS de uma requisição, em texto puro. */
export interface TarefaRequisicaoAplis {
  codTarefa: number;
  /** 'YYYY-MM-DD HH:MM' no horário do laboratório. */
  data: string | null;
  tipo: string | null;
  remetente: string | null;
  /** Setor de destino ou, sem setor, o usuário destinatário. */
  destino: string | null;
  mensagem: string | null;
  concluida: boolean;
  /** 'YYYY-MM-DD HH:MM'. */
  dataConclusao: string | null;
  obsConclusao: string | null;
}

export type ListarTarefasRequisicaoResultado =
  | { tarefas: TarefaRequisicaoAplis[] }
  | { erro: { status: number; mensagem: string } };

const ENTIDADES_HTML: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

// Só tags HTML conhecidas: a mensagem também é texto livre do operador, e um
// "valor < 50 e glosa > 10" não pode perder o trecho entre os sinais.
const TAG_HTML = /<\/?(?:a|b|i|u|p|br|hr|div|span|font|strong|em|small|center|img|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6])\b[^<>]*>/gi;

/** Código numérico de entidade (`&#233;`, `&#x27;`) → caractere; inválido fica como veio. */
function caractereDaEntidade(entidade: string, codigo: string): string {
  const n = codigo[1] === 'x' || codigo[1] === 'X' ? parseInt(codigo.slice(2), 16) : Number(codigo.slice(1));
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entidade;
}

/** A mensagem da tarefa às vezes traz HTML do próprio apLIS (ex.: link
 *  "Clique <a onclick=…>aqui</a>"). O modal e o card do recurso mostram texto
 *  puro: quebra de linha vira `\n`, as tags conhecidas somem e as entidades
 *  comuns são decodificadas. */
export function textoDaMensagemTarefa(html: string | null): string | null {
  if (html === null) return null;
  const limpo = html
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(TAG_HTML, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entidade, nome: string) => {
      if (nome.startsWith('#')) return caractereDaEntidade(entidade, nome);
      return ENTIDADES_HTML[nome.toLowerCase()] ?? entidade;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return limpo || null;
}

const SQL_TAREFAS_REQUISICAO = `
  SELECT t.CodTarefa, DATE_FORMAT(t.DtaInclusao, '%Y-%m-%d %H:%i') AS DtaInclusao,
         tt.DesTarefaTipo, ur.NomUsuario AS NomRemetente,
         COALESCE(s.NomSetor, ud.NomUsuario) AS Destino,
         t.MsgTarefa, t.Concluido,
         DATE_FORMAT(t.DtaConclusao, '%Y-%m-%d %H:%i') AS DtaConclusao, t.ObsConclusao
    FROM tarefa t
    LEFT JOIN tarefatipo tt ON tt.CodTarefaTipo = t.CodTarefaTipo
    LEFT JOIN autusuario ur ON ur.IdUsuario = t.IdRemetente
    LEFT JOIN autusuario ud ON ud.IdUsuario = t.IdDestinatario
    LEFT JOIN setor s ON s.CodSetor = t.CodSetor
   WHERE t.IdRequisicao = ?
   ORDER BY t.DtaInclusao DESC, t.CodTarefa DESC`;

/** Tarefas da requisição, da mais recente para a mais antiga. Sem cache: são
 *  poucas linhas por requisição e o modal abre sob demanda. */
export async function listarTarefasRequisicao(
  idRequisicao: number,
): Promise<ListarTarefasRequisicaoResultado> {
  return comConexao('listarTarefasRequisicao', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_TAREFAS_REQUISICAO, [idRequisicao]);
    return {
      tarefas: linhas.map((linha) => ({
        codTarefa: numero(linha.CodTarefa),
        data: texto(linha.DtaInclusao),
        tipo: texto(linha.DesTarefaTipo),
        remetente: texto(linha.NomRemetente),
        destino: texto(linha.Destino),
        mensagem: textoDaMensagemTarefa(texto(linha.MsgTarefa)),
        concluida: numero(linha.Concluido) === 1,
        dataConclusao: texto(linha.DtaConclusao),
        obsConclusao: textoDaMensagemTarefa(texto(linha.ObsConclusao)),
      })),
    };
  });
}

// --- Imagens da requisição (requisicaoimagem) — usado pelo botão "Ver imagens" dos
// antigos históricos de glosas e recursos (glosas tem IdRequisicao na própria linha; recursos só no
// procedimento, ao expandir). Levantamento no banco (26/10/2026): ~1,2M linhas, mas a
// réplica só traz o blob (`Img`) e o `DtaImg` das fotos do tipo 10 (~24 mil); pedido,
// frasco, guia, CPF etc. ficam só no S3 do apLIS (../faturamento/s3Aplis.ts), de onde
// a rota do arquivo os busca. `disponivel` aqui diz só se a réplica tem o blob.

export interface ImagemRequisicaoLegado {
  id: number;
  nomeArquivo: string;
  extensao: string | null;
  tipo: number | null;
  /** Data em que o arquivo foi digitalizado/anexado — a réplica só a tem para o tipo 10. */
  data: string | null;
  disponivel: boolean;
}

export type ListarImagensRequisicaoLegadoResultado =
  | { imagens: ImagemRequisicaoLegado[] }
  | { erro: { status: number; mensagem: string } };

const SQL_LISTA_IMAGENS_REQUISICAO = `
  SELECT IdRequisicaoImagem, NomArquivo, ExtArquivo, Tipo,
         DATE_FORMAT(DtaImg, '%Y-%m-%d') AS DtaImg,
         (Img IS NOT NULL) AS Disponivel
    FROM requisicaoimagem
   WHERE IdRequisicao = ? AND Inativo = 0
   ORDER BY IdRequisicaoImagem`;

/** Só metadados — sem o blob, que pode ser grande e só é buscado ao abrir a imagem. */
export async function listarImagensRequisicaoLegado(
  idRequisicao: number,
): Promise<ListarImagensRequisicaoLegadoResultado> {
  return comConexao('listarImagensRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_LISTA_IMAGENS_REQUISICAO, [idRequisicao]);
    const imagens: ImagemRequisicaoLegado[] = linhas.map((linha) => ({
      id: numero(linha.IdRequisicaoImagem),
      nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${numero(linha.IdRequisicaoImagem)}`,
      extensao: texto(linha.ExtArquivo),
      tipo: inteiroOuNulo(linha.Tipo),
      data: dataIso(linha.DtaImg),
      disponivel: Boolean(linha.Disponivel),
    }));
    return { imagens };
  });
}

export interface ArquivoImagemRequisicaoLegado {
  /** null quando a réplica não tem o blob — o arquivo pode estar no S3 do apLIS. */
  bytes: Buffer | null;
  extensao: string | null;
  nomeArquivo: string;
  /** Requisição dona da imagem: a rota confere se ela está na foto de glosas (S-12). */
  idRequisicao: number;
}

export type BuscarImagemRequisicaoLegadoResultado =
  | { arquivo: ArquivoImagemRequisicaoLegado | null }
  | { erro: { status: number; mensagem: string } };

const SQL_ARQUIVO_IMAGEM_REQUISICAO = `
  SELECT Img, ExtArquivo, NomArquivo, IdRequisicao
    FROM requisicaoimagem
   WHERE IdRequisicaoImagem = ? AND Inativo = 0`;

/** `arquivo: null` quando o id não existe/está inativo; `bytes: null` quando a
 *  réplica não tem o blob (só o tipo 10 vem com ele). */
export async function buscarImagemRequisicaoLegado(
  idRequisicaoImagem: number,
): Promise<BuscarImagemRequisicaoLegadoResultado> {
  return comConexao('buscarImagemRequisicaoLegado', async (conn) => {
    const [linhas] = await conn.execute<mysql.RowDataPacket[]>(SQL_ARQUIVO_IMAGEM_REQUISICAO, [
      idRequisicaoImagem,
    ]);
    const linha = linhas[0];
    if (!linha) return { arquivo: null };
    return {
      arquivo: {
        bytes: (linha.Img as Buffer | null) ?? null,
        extensao: texto(linha.ExtArquivo),
        nomeArquivo: texto(linha.NomArquivo) ?? `imagem-${idRequisicaoImagem}`,
        idRequisicao: numero(linha.IdRequisicao),
      },
    };
  });
}
