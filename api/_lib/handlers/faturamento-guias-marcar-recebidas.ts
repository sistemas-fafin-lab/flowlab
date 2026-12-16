// API Route: POST /api/faturamento/guias-marcar-recebidas  { ids: uuid[] }
// Marcação em lote como Recebido (canConferirGuias), concluindo no apLIS as tarefas abertas.
import { ErroConferencia, marcarRecebidas } from '../guias/conferencia.js';
import { criarAcaoGuias, uuidDoCorpo } from '../guias/handler.js';

const MAX = 500;

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 'guias-marcar-recebidas' },
  async ({ operador, corpo }) => {
    if (!Array.isArray(corpo.ids) || corpo.ids.length === 0) throw new ErroConferencia(400, 'Selecione as guias.');
    if (corpo.ids.length > MAX) throw new ErroConferencia(400, `No máximo ${MAX} guias por vez.`);
    const ids = [...new Set(corpo.ids.map((id) => uuidDoCorpo(id, 'as guias')))];
    return { ...(await marcarRecebidas(operador, ids)) };
  },
);
