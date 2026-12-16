// Google Workspace na EVA (D51 a D55, issue 37): as regras sem rede. O servidor
// (api/_lib/ti-agente/google/) busca na Agenda, no Drive e no Gmail e decide por aqui.
import { diaDaSemana, diaSP, diferencaDias, formatarDiaMes, somarDias, type Dia } from './datas.js';
import { juntarNomes, primeiroNome } from './pessoas.js';

// ── Erros ────────────────────────────────────────────────────────────────────

/** O erro do Google (token ou API) em português, com o que fazer. */
export function explicarErroGoogle(erro: string): string {
  if (/unauthorized_client/i.test(erro)) {
    return 'O Google não autorizou a conta de serviço. Confira a delegação em todo o domínio no Admin do Google (Segurança → Controles de API) e os três escopos.';
  }
  if (/invalid_grant/i.test(erro)) {
    return 'O Google recusou a conta usada (a conta fixa da TI ou o e-mail do Google de um membro não existe no domínio), ou a chave foi revogada.';
  }
  if (/has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(erro)) {
    return 'Uma das APIs (Agenda, Drive ou Gmail) não está ativada no projeto do Google Cloud da conta de serviço.';
  }
  if (/invalid_client|DECODER|PEM|private key|asn1/i.test(erro)) {
    return 'A chave da conta de serviço é inválida. Confira GOOGLE_SA_CLIENT_EMAIL e GOOGLE_SA_PRIVATE_KEY na Vercel.';
  }
  return erro;
}

// ── Agenda ───────────────────────────────────────────────────────────────────

/** O que a EVA lê de um evento da Agenda (Calendar API v3, events). */
export interface EventoAgenda {
  id: string;
  summary?: string | null;
  status?: string | null;
  eventType?: string | null;
  start?: { dateTime?: string | null; date?: string | null } | null;
  end?: { dateTime?: string | null; date?: string | null } | null;
  attachments?: { fileId?: string | null; fileUrl?: string | null; title?: string | null; mimeType?: string | null }[] | null;
  hangoutLink?: string | null;
  htmlLink?: string | null;
  updated?: string | null;
}

/** Brasília não tem horário de verão desde 2019. */
const SP = '-03:00';
export const emSP = (dia: Dia, hora: string) => new Date(`${dia}T${hora}:00${SP}`);

/** O instante de início ou de fim; o evento de dia inteiro conta da meia-noite de Brasília. */
function instante(p: EventoAgenda['start']): number | null {
  if (p?.dateTime) return Date.parse(p.dateTime);
  if (p?.date) return emSP(p.date, '00:00').getTime();
  return null;
}

export const horaSPDe = (ms: number) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export function normalizarTexto(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Até onde a Agenda olha o "fora do escritório". */
export const DIAS_AUSENCIA_AGENDA = 60;
/** Ausências separadas por um fim de semana viram uma só. */
const EMENDA_DIAS = 3;
const MAX_MOTIVO = 40;
export const MOTIVO_AGENDA = 'fora do escritório';

export interface AusenciaDaAgenda { de: Dia; ate: Dia; motivo: string }

/**
 * Os dias que um "fora do escritório" cobre: só conta o dia em que a pessoa fica fora das 9h às
 * 17h. Uma saída à tarde ou um compromisso de duas horas não para a cobrança.
 */
export function diasForaDoEscritorio(e: EventoAgenda): Dia[] {
  const ini = instante(e.start);
  const fim = instante(e.end);
  if (ini === null || fim === null || fim <= ini) return [];
  const dias: Dia[] = [];
  for (let d = diaSP(new Date(ini)); d <= diaSP(new Date(fim)); d = somarDias(d, 1)) {
    if (ini <= emSP(d, '09:00').getTime() && fim >= emSP(d, '17:00').getTime()) dias.push(d);
    if (dias.length > 366) break;
  }
  return dias;
}

/**
 * A próxima ausência pelos eventos "fora do escritório" (eventType outOfOffice) de hoje em
 * diante. Eventos seguidos (até um fim de semana entre eles) viram uma ausência só.
 */
export function ausenciaDaAgenda(eventos: EventoAgenda[], hoje: Dia): AusenciaDaAgenda | null {
  const faixas = eventos
    .filter((e) => e.eventType === 'outOfOffice' && e.status !== 'cancelled')
    .map((e) => ({ dias: diasForaDoEscritorio(e).filter((d) => d >= hoje), titulo: (e.summary ?? '').trim() }))
    .filter((f) => f.dias.length > 0)
    .map((f) => ({ de: f.dias[0], ate: f.dias[f.dias.length - 1], titulo: f.titulo }))
    .filter((f) => diferencaDias(hoje, f.de) <= DIAS_AUSENCIA_AGENDA)
    .sort((a, b) => a.de.localeCompare(b.de));
  if (faixas.length === 0) return null;
  const atual = { ...faixas[0] };
  for (const f of faixas.slice(1)) {
    if (f.de > somarDias(atual.ate, EMENDA_DIAS)) break;
    if (f.ate > atual.ate) atual.ate = f.ate;
  }
  const generico = !atual.titulo || /^(fora do escrit[oó]rio|out of office|ausente)$/i.test(atual.titulo);
  return { de: atual.de, ate: atual.ate, motivo: generico ? MOTIVO_AGENDA : atual.titulo.slice(0, MAX_MOTIVO) };
}

/** A ausência como está no membro: datas e a marca do que a Agenda gravou ("de|até"). */
export interface AusenciaGravada { ausente_de: Dia | null; ausente_ate: Dia | null; ausencia_google: string | null }

export const marcaDaAgenda = (de: Dia | null, ate: Dia) => `${de ?? ''}|${ate}`;

export type PlanoAusencia =
  | { acao: 'nada' }
  | { acao: 'gravar'; de: Dia; ate: Dia; motivo: string; marca: string }
  | { acao: 'limpar' };

/**
 * O que a Agenda faz com a ausência de um membro. Uma ausência marcada à mão (na aba Membros ou
 * pelo WhatsApp) que ainda vale fica como está: a Agenda só mexe na que ela mesma gravou ou quando
 * não há nenhuma. Quando a pessoa tira o "fora do escritório", a ausência que veio dela sai.
 */
export function planoDaAusencia(atual: AusenciaGravada, agenda: AusenciaDaAgenda | null, hoje: Dia): PlanoAusencia {
  const temAtual = !!atual.ausente_ate && atual.ausente_ate >= hoje;
  const daAgenda = temAtual && atual.ausencia_google === marcaDaAgenda(atual.ausente_de, atual.ausente_ate!);
  if (temAtual && !daAgenda) return { acao: 'nada' };
  if (agenda) {
    const marca = marcaDaAgenda(agenda.de, agenda.ate);
    if (daAgenda && atual.ausencia_google === marca) return { acao: 'nada' };
    return { acao: 'gravar', de: agenda.de, ate: agenda.ate, motivo: agenda.motivo, marca };
  }
  return daAgenda ? { acao: 'limpar' } : { acao: 'nada' };
}

export interface ReuniaoNaAgenda { titulo: string; hora: string; inicio: string }

/** Os eventos com hora, não cancelados, cujo título contém o configurado, do mais cedo ao mais tarde. */
function eventosDaReuniao(eventos: EventoAgenda[], titulo: string): { e: EventoAgenda; ini: number }[] {
  const alvo = normalizarTexto(titulo);
  if (!alvo) return [];
  return eventos
    .filter((e) => e.status !== 'cancelled' && (!e.eventType || e.eventType === 'default') && !!e.start?.dateTime)
    .filter((e) => normalizarTexto(e.summary ?? '').includes(alvo))
    .map((e) => ({ e, ini: Date.parse(e.start!.dateTime!) }))
    .sort((a, b) => a.ini - b.ini);
}

const naAgenda = ({ e, ini }: { e: EventoAgenda; ini: number }): ReuniaoNaAgenda =>
  ({ titulo: (e.summary ?? '').trim(), hora: horaSPDe(ini), inicio: new Date(ini).toISOString() });

/** A reunião da equipe de hoje: o primeiro evento não cancelado cujo título contém o configurado. */
export function reuniaoDeHoje(eventos: EventoAgenda[], titulo: string, hoje: Dia): ReuniaoNaAgenda | null {
  const achado = eventosDaReuniao(eventos, titulo).find((x) => diaSP(new Date(x.ini)) === hoje);
  return achado ? naAgenda(achado) : null;
}

/** A próxima reunião da equipe (o "Testar conexão" de Configurações mostra qual a EVA achou). */
export function proximaReuniao(eventos: EventoAgenda[], titulo: string, agora: number): ReuniaoNaAgenda | null {
  const achado = eventosDaReuniao(eventos, titulo).find((x) => x.ini >= agora);
  return achado ? naAgenda(achado) : null;
}

// ── Anotações do Meet (D53) ──────────────────────────────────────────────────

export const MIME_DOC = 'application/vnd.google-apps.document';
/** Abaixo disso, o documento ainda está sendo gerado (ou ficou vazio): tenta de novo depois. */
export const MIN_TEXTO_NOTAS = 200;
/** As anotações entram cortadas: a análise precisa do essencial, não de horas de transcrição. */
export const MAX_TEXTO_NOTAS = 60_000;

export interface AnexoNotas { fileId: string; titulo: string; url: string | null; tipo: 'notas' | 'transcricao' }

/** As anotações do Gemini anexadas ao evento ("Anotações do Gemini"); sem elas, a transcrição. */
export function anexoDasNotas(e: EventoAgenda): AnexoNotas | null {
  const docs = (e.attachments ?? []).filter((a) => a.mimeType === MIME_DOC && a.fileId);
  const achar = (re: RegExp) => docs.find((a) => re.test(a.title ?? ''));
  const notas = achar(/gemini/i);
  const transcricao = achar(/transcri/i);
  const a = notas ?? transcricao;
  if (!a) return null;
  return { fileId: a.fileId!, titulo: (a.title ?? '').trim(), url: a.fileUrl ?? null, tipo: notas ? 'notas' : 'transcricao' };
}

/** Já acabou (as anotações só saem depois), sem ter sido cancelado. */
export function reuniaoTerminada(e: EventoAgenda, agora: number): boolean {
  const fim = instante(e.end);
  return e.status !== 'cancelled' && fim !== null && fim <= agora;
}

// ── Gmail (D54) ──────────────────────────────────────────────────────────────

export interface CabecalhoEmail { name: string; value: string }
export interface ParteEmail {
  mimeType?: string | null;
  filename?: string | null;
  headers?: CabecalhoEmail[] | null;
  body?: { data?: string | null; size?: number | null; attachmentId?: string | null } | null;
  parts?: ParteEmail[] | null;
}

export const cabecalho = (headers: CabecalhoEmail[] | null | undefined, nome: string): string =>
  (headers ?? []).find((h) => h.name.toLowerCase() === nome.toLowerCase())?.value?.trim() ?? '';

/** "Ana Souza <ana@lab.com.br>" → { nome: 'Ana Souza', email: 'ana@lab.com.br' }. */
export function lerRemetente(de: string): { nome: string; email: string } | null {
  const m = /<([^>\s]+@[^>\s]+)>/.exec(de) ?? /([^\s<>"]+@[^\s<>"]+)/.exec(de);
  if (!m) return null;
  const email = m[1].toLowerCase();
  const nome = de.replace(m[0], '').replace(/["']/g, '').trim();
  return { nome: nome || email.split('@')[0], email };
}

export const dominioDe = (email: string) => email.split('@')[1]?.toLowerCase() ?? '';

/** Resposta automática, lista ou robô: não vira chamado, nem recebe resposta (evita laço). */
export function ehAutomatico(headers: CabecalhoEmail[] | null | undefined, remetente: string): boolean {
  const auto = cabecalho(headers, 'Auto-Submitted').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (/^(bulk|list|junk|auto_reply)$/i.test(cabecalho(headers, 'Precedence'))) return true;
  if (cabecalho(headers, 'List-Id') || cabecalho(headers, 'List-Unsubscribe')) return true;
  if (cabecalho(headers, 'X-Autoreply') || cabecalho(headers, 'X-Autorespond')) return true;
  return /^(no-?reply|nao-?responda|mailer-daemon|postmaster|bounce)/i.test(remetente.split('@')[0] ?? '');
}

/** base64url (corpo do Gmail) → texto UTF-8, no navegador e no Node. */
export function decodificarBase64Url(dados: string): string {
  const b64 = dados.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function htmlParaTexto(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** O texto do e-mail: a parte text/plain; sem ela, a text/html sem as tags. E os anexos. */
export function lerCorpoEmail(payload: ParteEmail): { texto: string; anexos: string[] } {
  const partes: ParteEmail[] = [];
  const andar = (p: ParteEmail) => { partes.push(p); (p.parts ?? []).forEach(andar); };
  andar(payload);
  const anexos = partes.filter((p) => !!p.filename).map((p) => p.filename!);
  const doTipo = (tipo: string) => partes.find((p) => p.mimeType === tipo && !p.filename && p.body?.data);
  const plano = doTipo('text/plain');
  if (plano) return { texto: decodificarBase64Url(plano.body!.data!).trim(), anexos };
  const html = doTipo('text/html');
  return { texto: html ? htmlParaTexto(decodificarBase64Url(html.body!.data!)) : '', anexos };
}

const PREFIXO_ENCAMINHADO = /^\s*(fwd?|enc|encaminhad[ao]|tr)\s*:/i;
const PREFIXOS = /^\s*((re|res|fwd?|enc|encaminhad[ao]|tr|aw|wg)\s*:\s*)+/i;

/**
 * O que a pessoa escreveu, sem o histórico citado: corta em "Em …, … escreveu:", "On … wrote:",
 * "-----Mensagem original-----" e "De: …" (Outlook), e tira as linhas com ">". Um e-mail
 * encaminhado fica inteiro: o pedido é o que veio junto.
 */
export function semHistorico(texto: string, assunto = ''): string {
  if (PREFIXO_ENCAMINHADO.test(assunto)) return texto.trim();
  const linhas = texto.replace(/\r\n/g, '\n').split('\n');
  const corte = linhas.findIndex((l, i) =>
    /^\s*(Em|On)\s.+(escreveu|wrote)\s*:\s*$/i.test(l)
    || /^\s*-{2,}\s*(Mensagem original|Original Message)/i.test(l)
    || (i > 0 && /^\s*(De|From)\s*:\s.+@/i.test(l)));
  const proprias = (corte >= 0 ? linhas.slice(0, corte) : linhas).filter((l) => !/^\s*>/.test(l));
  const assinatura = proprias.findIndex((l) => /^--\s*$/.test(l));
  return (assinatura >= 0 ? proprias.slice(0, assinatura) : proprias).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const MAX_TITULO_CHAMADO = 255;
export const MAX_DESCRICAO_CHAMADO = 5000;

/** O assunto sem "Re:", "Fwd:" e "Enc:"; sem assunto, a primeira linha do texto. */
export function tituloDoEmail(assunto: string, texto: string): string {
  const limpo = assunto.replace(PREFIXOS, '').trim();
  if (limpo) return limpo.slice(0, MAX_TITULO_CHAMADO);
  const primeira = texto.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return primeira ? primeira.slice(0, 80) : 'Chamado por e-mail';
}

export function descricaoDoChamado(e: { nome: string; email: string; texto: string; anexos: string[]; semConta: boolean }): string {
  const cabeca = `📧 Recebido por e-mail de ${e.nome} <${e.email}>.${e.semConta ? ' A pessoa não tem conta no FlowLab com esse e-mail: responda pelo Gmail da TI.' : ''}`;
  const anexos = e.anexos.length ? `\n\n📎 O e-mail tinha ${e.anexos.length === 1 ? '1 anexo' : `${e.anexos.length} anexos`} (${e.anexos.slice(0, 5).join(', ')}), que ficam no Gmail da TI.` : '';
  const corpo = e.texto.trim() || '(e-mail sem texto)';
  return `${cabeca}\n\n${corpo}${anexos}`.slice(0, MAX_DESCRICAO_CHAMADO);
}

export function comentarioDoEmail(e: { nome: string; texto: string; anexos: string[] }): string {
  const anexos = e.anexos.length ? `\n\n📎 ${e.anexos.length === 1 ? '1 anexo' : `${e.anexos.length} anexos`} no Gmail da TI (${e.anexos.slice(0, 5).join(', ')}).` : '';
  return `📧 ${e.nome} respondeu por e-mail:\n\n${e.texto.trim() || '(sem texto)'}${anexos}`.slice(0, MAX_DESCRICAO_CHAMADO);
}

/** A resposta automática que confirma o chamado. */
export function respostaDoChamado(nome: string, codigo: string): string {
  const quem = primeiroNome(nome);
  return [
    `Olá${quem ? `, ${quem}` : ''}!`,
    '',
    `Recebemos o seu pedido e abrimos o chamado ${codigo}. A equipe de TI acompanha por aqui: se quiser complementar, é só responder este e-mail.`,
    '',
    'EVA, a assistente da equipe de TI',
  ].join('\n');
}

// ── Reunião com Meet (D55) ───────────────────────────────────────────────────

export const DURACAO_PADRAO = 30;
export const MIN_DURACAO = 15;
export const MAX_DURACAO = 240;
export const MAX_CONVIDADOS = 20;
/** Até quando dá para marcar, a partir de hoje. */
export const MAX_DIAS_REUNIAO = 90;
const MAX_TITULO_REUNIAO = 120;
const NOME_DIA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export interface PedidoReuniao { titulo: string; inicio: string; duracao: number }
export interface ReuniaoValidada { titulo: string; dia: Dia; hora: string; inicioISO: string; fimISO: string; duracao: number }

/** "AAAA-MM-DDTHH:MM" em Brasília, no futuro e até 90 dias; duração de 15 a 240 min (padrão 30). */
export function validarPedidoReuniao(p: PedidoReuniao, agora: Date): ReuniaoValidada | { erro: string } {
  const titulo = p.titulo.trim().replace(/\s+/g, ' ');
  if (titulo.length < 3) return { erro: 'Qual o assunto da reunião?' };
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(p.inicio.trim());
  if (!m) return { erro: 'Para quando é a reunião? Diga o dia e a hora.' };
  const [, dia, hora] = m;
  const inicio = emSP(dia, hora);
  if (Number.isNaN(inicio.getTime())) return { erro: 'Não entendi a data da reunião.' };
  if (inicio.getTime() < agora.getTime() + 5 * 60_000) return { erro: 'Esse horário já passou. Para quando é a reunião?' };
  if (diferencaDias(diaSP(agora), dia) > MAX_DIAS_REUNIAO) return { erro: `Só marco reuniões até ${MAX_DIAS_REUNIAO} dias à frente.` };
  const duracao = !p.duracao ? DURACAO_PADRAO : Math.round(p.duracao);
  if (duracao < MIN_DURACAO || duracao > MAX_DURACAO) return { erro: `A reunião precisa ter de ${MIN_DURACAO} min a ${MAX_DURACAO / 60} h.` };
  return {
    titulo: titulo.slice(0, MAX_TITULO_REUNIAO), dia, hora, duracao,
    inicioISO: inicio.toISOString(), fimISO: new Date(inicio.getTime() + duracao * 60_000).toISOString(),
  };
}

/** "qua 02/12, 10:00–10:30". */
export function quandoDaReuniao(r: Pick<ReuniaoValidada, 'dia' | 'hora' | 'fimISO'>): string {
  return `${NOME_DIA[diaDaSemana(r.dia)]} ${formatarDiaMes(r.dia)}, ${r.hora}–${horaSPDe(Date.parse(r.fimISO))}`;
}

/** Os convidados: quem tem e-mail do Google recebe o convite; os outros ficam listados. */
export function descreverConvidados(com: string[], sem: string[]): string[] {
  return [
    com.length ? `Convidados: ${juntarNomes(com.map((n) => primeiroNome(n) || n))}.` : 'Sem convidados: só a agenda da TI.',
    ...(sem.length ? [`Sem e-mail do Google na aba Membros, ${sem.length === 1 ? 'fica' : 'ficam'} sem convite: ${juntarNomes(sem.map((n) => primeiroNome(n) || n))}.`] : []),
  ];
}
