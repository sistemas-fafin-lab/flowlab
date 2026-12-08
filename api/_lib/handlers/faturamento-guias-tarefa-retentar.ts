// API Route: POST /api/faturamento/guias-tarefa-retentar  { guiaId, confirmoNoAplis? }
// "Tentar de novo" (canConferirGuias): cria a tarefa que não foi criada ou conclui a que ficou
// aberta. Tarefa incerta só com a confirmação de que a pessoa conferiu no apLIS.
import { retentarTarefa } from '../guias/conferencia.js';
import { criarAcaoGuias, uuidDoCorpo } from '../guias/handler.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 'guias-tarefa-retentar' },
  async ({ operador, corpo }) => {
    const r = await retentarTarefa(operador, uuidDoCorpo(corpo.guiaId, 'a guia'), corpo.confirmoNoAplis === true);
    return { guia: r.guia, tarefa: r.tarefa };
  },
);
