// API Route: POST /api/faturamento/guias-enviar  { codsRequisicao: string[] }
// Envio das guias bipadas pelo Atendimento ao Faturamento (canEnviarGuias), num envio só
// (RPC guia_registrar_envio). Devolve quantas foram enviadas, reenviadas e as recusadas com motivo.
import { ErroConferencia } from '../guias/conferencia.js';
import { enviar } from '../guias/envio.js';
import { criarAcaoGuias } from '../guias/handler.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canEnviarGuias'], rotulo: 'guias-enviar' },
  async ({ operador, corpo }) => {
    if (!Array.isArray(corpo.codsRequisicao)) throw new ErroConferencia(400, 'Informe as requisições do envio.');
    const cods = corpo.codsRequisicao.filter((c): c is string => typeof c === 'string');
    return { ...(await enviar(operador, cods)) };
  },
);
