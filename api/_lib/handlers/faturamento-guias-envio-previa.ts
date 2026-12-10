// API Route: POST /api/faturamento/guias-envio-previa  { codRequisicao }
// Prévia de um bipe no envio do Atendimento (canEnviarGuias): a requisição pode entrar no envio?
// Devolve paciente, convênio e clínica (da fila ou da ficha ao vivo no apLIS). Não grava nada.
import { ErroConferencia } from '../guias/conferencia.js';
import { previaEnvio } from '../guias/envio.js';
import { criarAcaoGuias } from '../guias/handler.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canEnviarGuias'], rotulo: 'guias-envio-previa' },
  async ({ corpo }) => {
    const cod = typeof corpo.codRequisicao === 'string' ? corpo.codRequisicao.trim() : '';
    if (!/^\d{13}$/.test(cod)) throw new ErroConferencia(400, 'O nº da requisição tem 13 dígitos.');
    return { resultado: await previaEnvio(cod) };
  },
);
