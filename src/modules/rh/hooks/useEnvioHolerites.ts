// Envio consolidado de holerites pelo react-query (ADR 0002): subir o PDF da
// folha e pré-visualizar a separação, cancelar (apagar o temporário) e
// confirmar a distribuição. O parsing do PDF roda no servidor
// (/api/rh/holerites-preview e /api/rh/holerites-confirmar).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { chamarRhApi } from '../rhApi';
import { enviarHoleriteTemporario, limparHoleritesTemporariosAntigos, removerHoleriteTemporario } from '../holeritesStorage';
import type { HoleriteConfirmarResultado, HoleritePreview } from '../types';

/** Prefixo dos holerites gravados. HoleritesEnviadosList ainda lê sem react-query
 *  (recebe o `onConcluido` da página); quando migrar, já é invalidado aqui. */
export const chavesHolerites = {
  todos: ['rh', 'holerites'] as const,
};

export interface PreviewHolerites {
  tempPath: string;
  preview: HoleritePreview;
}

async function enviarEPreVisualizar(arquivo: File): Promise<PreviewHolerites> {
  // O PDF consolidado tem salários e CPFs de toda a folha: nenhum caminho o deixa
  // largado em `_tmp/` (issue 36). Antes de subir, some com os abandonados.
  await limparHoleritesTemporariosAntigos();
  const { path, erro } = await enviarHoleriteTemporario(arquivo);
  if (!path) throw new Error(erro ?? 'Falha ao enviar o PDF.');
  try {
    const preview = await chamarRhApi<HoleritePreview>(
      'holerites-preview',
      { tempPath: path },
      'Falha ao processar o PDF consolidado.',
    );
    return { tempPath: path, preview };
  } catch (err) {
    // O servidor já apaga quando falha; aqui cobre a queda da rede e o timeout.
    await removerHoleriteTemporario(path);
    throw err;
  }
}

/** Sobe o PDF consolidado em `_tmp/` e devolve a conferência montada pelo servidor. */
export function useEnviarHoleritesPreview() {
  return useMutation({ mutationFn: enviarEPreVisualizar });
}

/** Apaga o PDF consolidado quando o RH desiste da conferência: ele carrega PII
 *  de todo o lote. Best-effort: quem chama não espera nem trava no erro. */
export function useCancelarEnvioHolerites() {
  return useMutation({
    mutationFn: async (tempPath: string) => {
      const erro = await removerHoleriteTemporario(tempPath);
      if (erro) throw new Error(erro);
    },
  });
}

/** Distribui os holerites conferidos e notifica os colaboradores. */
export function useConfirmarHolerites() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tempPath: string) =>
      chamarRhApi<HoleriteConfirmarResultado>(
        'holerites-confirmar',
        { tempPath },
        'Falha ao confirmar o lote de holerites.',
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesHolerites.todos }),
  });
}
