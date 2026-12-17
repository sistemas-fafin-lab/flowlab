// Anexos de uma solicitação: no formulário de criação e no "Adicionar anexo" do cartão.

const TIPOS_ACEITOS = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
const TAMANHO_MAXIMO = 10 * 1024 * 1024;

/** Por que o arquivo não pode ser anexado (PDF, PNG ou JPEG de até 10MB); null = pode. */
export function motivoParaRecusarAnexo(
  arquivo: Pick<File, 'name' | 'type' | 'size'>,
): { titulo: string; mensagem: string } | null {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) {
    return { titulo: 'Tipo de arquivo inválido', mensagem: `"${arquivo.name}": apenas PDF, PNG e JPEG são permitidos.` };
  }
  if (arquivo.size > TAMANHO_MAXIMO) {
    return { titulo: 'Arquivo muito grande', mensagem: `"${arquivo.name}" excede 10MB.` };
  }
  return null;
}
