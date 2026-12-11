// Datas da Situação de Guias, sempre no fuso de Brasília: a Vercel roda em UTC e "hoje",
// "este mês" e o prazo da tarefa no apLIS são do laboratório, não do servidor.

export const FUSO_LAB = 'America/Sao_Paulo';

const partesFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO_LAB,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface Partes {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

function partes(data: Date): Partes {
  const p: Record<string, string> = {};
  for (const { type, value } of partesFmt.formatToParts(data)) p[type] = value;
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
  };
}

const dois = (n: number) => String(n).padStart(2, '0');

/** Diferença, em ms, entre o relógio de Brasília e o UTC naquele instante. */
function deslocamento(data: Date): number {
  const p = partes(data);
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  return comoUtc - Math.floor(data.getTime() / 1000) * 1000;
}

/** Instante (UTC) da meia-noite de Brasília do dia `ano-mes-dia`. */
export function meiaNoiteLab(ano: number, mes: number, dia: number): Date {
  const palpite = new Date(Date.UTC(ano, mes - 1, dia));
  return new Date(palpite.getTime() - deslocamento(palpite));
}

/** "07/12/2026 14:30" em Brasília; '' sem data. */
export function formatarDataHora(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const data = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(data.getTime())) return '';
  const p = partes(data);
  return `${dois(p.dia)}/${dois(p.mes)}/${p.ano} ${dois(p.hora)}:${dois(p.minuto)}`;
}

/** "07/12/2026" em Brasília (formato do DtaLimite do apLIS). */
export function formatarData(data: Date): string {
  const p = partes(data);
  return `${dois(p.dia)}/${dois(p.mes)}/${p.ano}`;
}

/** "14:30" em Brasília. */
export function formatarHora(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const data = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(data.getTime())) return '';
  const p = partes(data);
  return `${dois(p.hora)}:${dois(p.minuto)}`;
}

export interface Intervalo {
  /** null = sem limite. */
  inicio: Date | null;
  /** Exclusivo; null = sem limite. */
  fim: Date | null;
}

const isoDia = (ano: number, mes: number, dia: number) => {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return `${d.getUTCFullYear()}-${dois(d.getUTCMonth() + 1)}-${dois(d.getUTCDate())}`;
};

/** 'AAAA-MM-DD' de hoje (+ `n` dias) no relógio de Brasília. */
export function diaLab(n = 0, agora: Date = new Date()): string {
  const p = partes(agora);
  return isoDia(p.ano, p.mes, p.dia + n);
}

/** De/Até ('AAAA-MM-DD', '' = sem limite) → instantes: da meia-noite do "De" à do dia seguinte ao "Até". */
export function intervaloDeDias(de: string, ate: string): Intervalo {
  const meia = (iso: string, mais: number) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? meiaNoiteLab(Number(m[1]), Number(m[2]), Number(m[3]) + mais) : null;
  };
  return { inicio: meia(de, 0), fim: meia(ate, 1) };
}

/** Atalhos dos filtros de data (protótipo .design-sync/ProtocoloGuias_Fat.html). */
export function atalhosDeData(agora: Date = new Date()): { rotulo: string; de: string; ate: string }[] {
  const hoje = diaLab(0, agora);
  return [
    { rotulo: 'Qualquer data', de: '', ate: '' },
    { rotulo: 'Hoje', de: hoje, ate: hoje },
    { rotulo: 'Ontem', de: diaLab(-1, agora), ate: diaLab(-1, agora) },
    { rotulo: 'Últimos 7 dias', de: diaLab(-6, agora), ate: hoje },
    { rotulo: 'Este mês', de: `${hoje.slice(0, 8)}01`, ate: hoje },
  ];
}

const curta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "Qualquer data", "Em 03/12", "De 01/12 a 03/12", "A partir de 01/12", "Até 03/12". */
export function resumoDias(de: string, ate: string): string {
  if (de && ate) return de === ate ? `Em ${curta(de)}` : `De ${curta(de)} a ${curta(ate)}`;
  if (de) return `A partir de ${curta(de)}`;
  if (ate) return `Até ${curta(ate)}`;
  return 'Qualquer data';
}
