// api/_lib/qualidade/autentique.ts
// Cliente mínimo da API v2 do Autentique (GraphQL) para os documentos das
// ocorrências: criar com signatários, ler o estado, apagar e baixar o PDF
// assinado. Envs: AUTENTIQUE_TOKEN (Bearer) e AUTENTIQUE_SANDBOX=true na
// homologação (documento sem valor e sem crédito). Webhook: HMAC-SHA256 do
// corpo cru no header X-Autentique-Signature com AUTENTIQUE_WEBHOOK_SECRET.

import { createHmac, timingSafeEqual } from 'node:crypto';

const URL_API = 'https://api.autentique.com.br/v2/graphql';

export class ErroAutentique extends Error {
  /** Texto para a tela quando o motivo é conhecido; sem ele, a tela mostra um erro genérico. */
  constructor(mensagem: string, public paraUsuario?: string) {
    super(mensagem);
  }
}

/** Assinatura como o FlowLab precisa: o public_id casa com o signatário gravado. */
export interface AssinaturaAutentique {
  publicId: string;
  email: string | null;
  link: string | null;
  assinadoEm: string | null;
  recusadoEm: string | null;
  motivo: string | null;
}

export interface DocumentoAutentique {
  id: string;
  assinaturas: AssinaturaAutentique[];
  urlPdfAssinado: string | null;
}

interface AssinaturaApi {
  public_id: string;
  email?: string | null;
  action?: { name?: string } | null;
  link?: { short_link?: string | null } | null;
  user?: { email?: string | null } | null;
  signed?: { created_at?: string | null } | null;
  rejected?: { created_at?: string | null; reason?: string | null } | null;
}

const CAMPOS_ASSINATURA = 'public_id email action { name } link { short_link } user { email } signed { created_at } rejected { created_at reason }';

function token(): string {
  const t = process.env.AUTENTIQUE_TOKEN;
  if (!t) throw new ErroAutentique('Autentique não configurado (AUTENTIQUE_TOKEN).');
  return t;
}

/** Só quem assina: o Autentique pode listar outras entradas (o dono da conta, por exemplo). */
function paraAssinaturas(lista: AssinaturaApi[] | null | undefined): AssinaturaAutentique[] {
  return (lista ?? [])
    .filter((a) => !a.action?.name || a.action.name === 'SIGN')
    .map((a) => ({
      publicId: a.public_id,
      email: (a.email ?? a.user?.email ?? null)?.trim().toLowerCase() ?? null,
      link: a.link?.short_link ?? null,
      assinadoEm: a.signed?.created_at ?? null,
      recusadoEm: a.rejected?.created_at ?? null,
      motivo: a.rejected?.reason ?? null,
    }));
}

async function chamar<T>(corpo: string | FormData, json: boolean): Promise<T> {
  const resposta = await fetch(URL_API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo,
  });
  const dados = (await resposta.json().catch(() => null)) as
    | { data?: T; errors?: { message?: string; extensions?: { validation?: unknown } }[] }
    | null;
  if (!resposta.ok || !dados?.data || dados.errors?.length) {
    // "validation" sozinho não diz o campo: os detalhes vêm em extensions.validation.
    const msg =
      dados?.errors
        ?.map((e) => (e.extensions?.validation ? `${e.message} ${JSON.stringify(e.extensions.validation)}` : e.message))
        .join('; ') || `HTTP ${resposta.status}`;
    // Ex.: {"signers.1.email":["format_is_invalid"]} — o Autentique recusa e-mail com "+".
    const emailRecusado = dados?.errors?.some((e) =>
      Object.keys((e.extensions?.validation as Record<string, unknown> | undefined) ?? {}).some((k) => k.endsWith('.email')),
    );
    throw new ErroAutentique(
      `Autentique: ${msg}`,
      emailRecusado
        ? 'O Autentique não aceitou o e-mail de um dos signatários (formato inválido, por exemplo com "+"). Peça à TI para corrigir o e-mail da conta no FlowLab.'
        : undefined,
    );
  }
  return dados.data;
}

const consulta = <T>(query: string, variables: Record<string, unknown>) =>
  chamar<T>(JSON.stringify({ query, variables }), true);

export interface NovoDocumento {
  nome: string;
  mensagem: string;
  pdf: Uint8Array;
  emails: string[];
  /** true: assinam na ordem de `emails` (termo: colaborador, depois supervisor). */
  ordenado: boolean;
}

export async function criarDocumento(novo: NovoDocumento): Promise<DocumentoAutentique> {
  const operations = {
    query: `mutation ($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!, $sandbox: Boolean) {
      createDocument(document: $document, signers: $signers, file: $file, sandbox: $sandbox) {
        id signatures { ${CAMPOS_ASSINATURA} }
      }
    }`,
    variables: {
      // footer: selo de autenticidade do Autentique no rodapé de cada página.
      document: { name: novo.nome, message: novo.mensagem, sortable: novo.ordenado, refusable: true, footer: 'BOTTOM' },
      signers: novo.emails.map((email) => ({ email, action: 'SIGN' })),
      file: null,
      sandbox: process.env.AUTENTIQUE_SANDBOX === 'true',
    },
  };
  const form = new FormData();
  form.append('operations', JSON.stringify(operations));
  form.append('map', JSON.stringify({ file: ['variables.file'] }));
  form.append('file', new Blob([novo.pdf], { type: 'application/pdf' }), `${novo.nome}.pdf`);
  const { createDocument } = await chamar<{ createDocument: { id: string; signatures: AssinaturaApi[] } }>(form, false);
  // Quem recebe por e-mail vem com link null: o link para abrir no FlowLab é gerado à parte.
  const assinaturas = await Promise.all(
    paraAssinaturas(createDocument.signatures).map(async (a) => (a.link ? a : { ...a, link: await gerarLink(a.publicId) })),
  );
  return { id: createDocument.id, assinaturas, urlPdfAssinado: null };
}

export async function gerarLink(publicId: string): Promise<string | null> {
  const { createLinkToSignature } = await consulta<{ createLinkToSignature: { short_link?: string | null } | null }>(
    'mutation ($id: UUID!) { createLinkToSignature(public_id: $id) { short_link } }',
    { id: publicId },
  );
  return createLinkToSignature?.short_link ?? null;
}

export async function buscarDocumento(id: string): Promise<DocumentoAutentique | null> {
  const { document } = await consulta<{ document: { id: string; files?: { signed?: string | null } | null; signatures: AssinaturaApi[] } | null }>(
    `query ($id: UUID!) { document(id: $id) { id files { signed } signatures { ${CAMPOS_ASSINATURA} } } }`,
    { id },
  );
  if (!document) return null;
  return { id: document.id, assinaturas: paraAssinaturas(document.signatures), urlPdfAssinado: document.files?.signed ?? null };
}

/** Com alguém já assinado, o Autentique só manda para a lixeira; o FlowLab ignora o resto. */
export async function apagarDocumento(id: string): Promise<void> {
  await consulta<{ deleteDocument: boolean }>('mutation ($id: UUID!) { deleteDocument(id: $id) }', { id });
}

export async function baixarPdf(url: string): Promise<Uint8Array> {
  // O token só vai para o próprio Autentique; URL de storage assinada não precisa dele.
  const doAutentique = new URL(url).hostname.endsWith('autentique.com.br');
  const resposta = await fetch(url, doAutentique ? { headers: { Authorization: `Bearer ${token()}` } } : undefined);
  if (!resposta.ok) throw new ErroAutentique(`Autentique: download do PDF assinado falhou (HTTP ${resposta.status}).`);
  return new Uint8Array(await resposta.arrayBuffer());
}

export function assinaturaWebhookValida(corpoCru: Buffer, header: string | undefined, segredo: string): boolean {
  if (!header) return false;
  const esperado = Buffer.from(createHmac('sha256', segredo).update(corpoCru).digest('hex'));
  const recebido = Buffer.from(header.trim().toLowerCase());
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

/** Id do documento num evento de webhook ({ event: { type, data } }); null se não for de documento. */
export function idDocumentoDoEvento(corpo: unknown): string | null {
  const evento = (corpo as { event?: { type?: unknown; data?: Record<string, unknown> } } | null)?.event;
  const data = evento?.data;
  if (!data || typeof evento?.type !== 'string') return null;
  if (evento.type.startsWith('document.')) return typeof data.id === 'string' ? data.id : null;
  const doc = data.document;
  if (typeof doc === 'string') return doc;
  if (doc && typeof (doc as { id?: unknown }).id === 'string') return (doc as { id: string }).id;
  return typeof data.document_id === 'string' ? data.document_id : null;
}
