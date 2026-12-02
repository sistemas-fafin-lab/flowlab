// Leitura das planilhas de importação (.xlsx, .xls e .csv): Controle de custos,
// despesas do Gastos de TI e produtos do estoque.
//
// O XLSX.read com `type: 'array'` lê um .csv sem BOM como Latin-1: um CSV salvo
// em UTF-8 chegava com "Ácido" virando "Ãcido", e o nome corrompido não casava
// mais com o exame (a importação por exame vincula por semelhança de nome).
// Por isso o texto é decodificado aqui antes: UTF-8 quando o arquivo é UTF-8
// válido, senão Windows-1252 (o CSV do Excel em pt-BR). E as células do CSV
// ficam como texto, para o número pt-BR não ser lido no formato americano.

import * as XLSX from 'xlsx';

/** .xlsx (zip, "PK") ou .xls (OLE2): binários, a biblioteca lê direto. */
function ehPlanilhaBinaria(bytes: Uint8Array): boolean {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  return zip || ole;
}

/** Texto de um CSV: UTF-8 (com ou sem BOM) se for válido, senão Windows-1252. */
export function decodificarTextoCsv(bytes: Uint8Array): string {
  try {
    // ignoreBOM: false (padrão) já descarta o BOM do UTF-8.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Abre a planilha importada, com o texto de um CSV já decodificado. */
export function lerPlanilhaImportada(dados: ArrayBuffer | Uint8Array): XLSX.WorkBook {
  const bytes = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  if (ehPlanilhaBinaria(bytes)) return XLSX.read(bytes, { type: 'array' });
  // raw: true deixa cada célula do CSV como texto. Sem isso a biblioteca adivinha
  // número no formato americano: "21,29" virava 2129 e "1.234,56" virava 1,23456
  // (a tabela SELECT do Controle de custos subiu com os valores × 100). Quem lê
  // a planilha converte o texto pt-BR (parseValorImportacao, parseValorBR, lerMoeda).
  return XLSX.read(decodificarTextoCsv(bytes), { type: 'string', raw: true });
}
