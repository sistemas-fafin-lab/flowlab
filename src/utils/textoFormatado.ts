// Justificativa das requisições: **negrito**, *itálico* e quebras de linha.
//
// O texto é escrito por qualquer usuário logado e exibido a aprovadores e
// administradores com dangerouslySetInnerHTML. Por isso ele é ESCAPADO antes das
// trocas: só as tags geradas aqui (<strong>, <em>, <br />) viram HTML; o resto
// aparece como texto (auditoria de segurança 02/12/2026, S-09).

const ENTIDADES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

export function textoFormatadoHtml(text: string): string {
  let formatted = escaparHtml(text);
  formatted = formatted.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  formatted = formatted.replace(/\*(.+?)\*/g, '<em>$1</em>');
  formatted = formatted.replace(/\n/g, '<br />');
  return formatted;
}
