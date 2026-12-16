// API Route: POST /api/faturamento/guias-sincronizar
// Situação de Guias (design D3): as telas chamam ao abrir/atualizar. Lê o backup do apLIS (e o
// banco do sistema de Admissão, se religado) no máximo uma vez a cada 5 min — a trava fica no banco do Flow
// (guia_reservar_sincronizacao), entre instâncias. Falha de leitura não é erro HTTP: volta no
// resumo e a tela segue com as guias já importadas.
import { criarAcaoGuias } from '../guias/handler.js';
import { reconciliarBackup, sincronizarAdmissao } from '../guias/sincronizar.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias', 'canViewSituacaoGuias', 'canGerenciarGuias'], rotulo: 'guias-sincronizar' },
  async ({ operador }) => {
    const opcoes = { disparo: 'tela' as const, usuarioId: operador.id };
    const admissao = await sincronizarAdmissao(opcoes);
    const backup = await reconciliarBackup(opcoes);
    return { resumo: admissao.status === 'erro' ? admissao : backup };
  },
);
