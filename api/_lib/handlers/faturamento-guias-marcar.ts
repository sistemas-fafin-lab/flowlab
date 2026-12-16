// API Route: POST /api/faturamento/guias-marcar  { guiaId, statusEsperado, statusNovo, motivo?, destino? }
// Conferência de uma guia (canConferirGuias). O status muda pela RPC guia_marcar_status
// (409 se outra pessoa mudou antes); Devolvido/Não recebido criam a tarefa no apLIS e Recebido
// conclui a tarefa aberta. Falha no apLIS volta em `tarefa`, sem desfazer o status.
// `destino` (EscolhaDestino): para quem vai a tarefa; ausente = padrão da guia (quem admitiu; sem esse registro, setor Admissão).
import { escolhaDestinoValida, STATUS_GUIA, type StatusGuia } from '../../../src/modules/guias/utils/dominio.js';
import { ErroConferencia, marcarStatus } from '../guias/conferencia.js';
import { criarAcaoGuias, uuidDoCorpo } from '../guias/handler.js';

function status(valor: unknown, campo: string): StatusGuia {
  if (typeof valor !== 'string' || !STATUS_GUIA.includes(valor as StatusGuia)) throw new ErroConferencia(400, `Informe ${campo}.`);
  return valor as StatusGuia;
}

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 'guias-marcar' },
  async ({ operador, corpo }) => {
    const motivo = typeof corpo.motivo === 'string' ? corpo.motivo.slice(0, 1000) : null;
    const destino = corpo.destino === undefined || corpo.destino === null ? null : escolhaDestinoValida(corpo.destino);
    if (corpo.destino && !destino) throw new ErroConferencia(400, 'Destino da tarefa inválido.');
    const r = await marcarStatus(operador, {
      guiaId: uuidDoCorpo(corpo.guiaId, 'a guia'),
      statusEsperado: status(corpo.statusEsperado, 'o status atual'),
      statusNovo: status(corpo.statusNovo, 'o novo status'),
      motivo,
      destino,
    });
    return { guia: r.guia, statusAnterior: r.statusAnterior, tarefa: r.tarefa };
  },
);
