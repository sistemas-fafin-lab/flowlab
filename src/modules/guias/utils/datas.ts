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

/** Período das telas: Hoje, Últimos 7 dias, Este mês ou um mês específico ('2026-10'). */
export type Periodo = 'hoje' | '7dias' | 'mes' | `mes:${string}`;

export interface Intervalo {
  inicio: Date;
  /** Exclusivo. */
  fim: Date;
}

/** Início (inclusivo) e fim (exclusivo) do período, em instantes UTC, contados no relógio de Brasília. */
export function intervaloDoPeriodo(periodo: Periodo, agora: Date = new Date()): Intervalo {
  const p = partes(agora);
  const amanha = meiaNoiteLab(p.ano, p.mes, p.dia + 1);
  if (periodo === 'hoje') return { inicio: meiaNoiteLab(p.ano, p.mes, p.dia), fim: amanha };
  if (periodo === '7dias') return { inicio: meiaNoiteLab(p.ano, p.mes, p.dia - 6), fim: amanha };
  if (periodo === 'mes') return { inicio: meiaNoiteLab(p.ano, p.mes, 1), fim: meiaNoiteLab(p.ano, p.mes + 1, 1) };
  const m = /^mes:(\d{4})-(\d{2})$/.exec(periodo);
  if (!m) throw new Error(`Período inválido: ${periodo}`);
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  return { inicio: meiaNoiteLab(ano, mes, 1), fim: meiaNoiteLab(ano, mes + 1, 1) };
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Meses anteriores ao atual, do mais recente ao mais antigo, para o seletor ("outubro/2026"). */
export function mesesAnteriores(quantidade: number, agora: Date = new Date()): { valor: Periodo; rotulo: string }[] {
  const p = partes(agora);
  const lista: { valor: Periodo; rotulo: string }[] = [];
  for (let i = 1; i <= quantidade; i += 1) {
    const d = new Date(Date.UTC(p.ano, p.mes - 1 - i, 1));
    const ano = d.getUTCFullYear();
    const mes = d.getUTCMonth() + 1;
    lista.push({ valor: `mes:${ano}-${dois(mes)}`, rotulo: `${NOMES_MES[mes - 1]}/${ano}` });
  }
  return lista;
}

export function rotuloPeriodo(periodo: Periodo): string {
  if (periodo === 'hoje') return 'Hoje';
  if (periodo === '7dias') return 'Últimos 7 dias';
  if (periodo === 'mes') return 'Este mês';
  const m = /^mes:(\d{4})-(\d{2})$/.exec(periodo);
  return m ? `${NOMES_MES[Number(m[2]) - 1]}/${m[1]}` : periodo;
}
