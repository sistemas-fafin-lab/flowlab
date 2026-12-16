// Textos do registro de ocorrência sem dependência de tela nem de Supabase:
// usados também pelo servidor ao montar o PDF (api/_lib/qualidade/pdfOcorrencia.ts).

export const EVENTO_ROTULO: Record<string, string> = {
  criado: 'Registro criado',
  enviado_supervisor: 'Enviado ao supervisor',
  devolvido_qualidade: 'Devolvido à Qualidade',
  enviado_ciencia: 'Liberado para ciência',
  termo_gerado: 'Termo de ciência gerado',
  assinou_termo: 'Assinou o termo de ciência',
  recusou_termo: 'Recusou o termo de ciência',
  recusa_registrada: 'Contestação registrada pelo supervisor',
  contestou_termo: 'Supervisor contestou o termo de ciência',
  ciencia_completa: 'Ciência completa',
  resolucao_concluida: 'Resolução concluída',
  registro_final_gerado: 'Registro final gerado',
  assinou_registro_final: 'Assinou o Registro final',
  recusou_registro_final: 'Recusou o Registro final',
  contestou_registro_final: 'Supervisor contestou o Registro final',
  devolvido_supervisor: 'Devolvido ao supervisor',
  concluido: 'Registro concluído',
  cancelado: 'Registro cancelado',
};

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
}
