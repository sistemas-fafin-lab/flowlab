// API Route: POST /api/faturamento/guias-bipar  { codRequisicao }
// Bipagem (canConferirGuias): guia na fila → Recebido; fora da fila → ficha ao vivo no apLIS e,
// se a fonte pagadora for elegível, inclusão na hora já como Recebido (design D4).
import { bipar, ErroConferencia } from '../guias/conferencia.js';
import { criarAcaoGuias } from '../guias/handler.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 'guias-bipar' },
  async ({ operador, corpo }) => {
    const cod = typeof corpo.codRequisicao === 'string' ? corpo.codRequisicao.trim() : '';
    if (!/^\d{13}$/.test(cod)) throw new ErroConferencia(400, 'O nº da requisição tem 13 dígitos.');
    return { resultado: await bipar(operador, cod) };
  },
);
