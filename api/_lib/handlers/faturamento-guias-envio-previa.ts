// API Route: POST /api/faturamento/guias-envio-previa  { codRequisicao? }
// Prévia de um bipe no envio do Atendimento (canEnviarGuias): a requisição pode entrar no envio?
// Devolve paciente, convênio e clínica (da fila ou da ficha ao vivo no apLIS) e o setor do envio
// de quem bipa. Sem codRequisicao, devolve só o setor (a tela mostra ao abrir). Não grava nada.
import { ErroConferencia } from '../guias/conferencia.js';
import { previaEnvio } from '../guias/envio.js';
import { setorDoEnvio } from '../guias/setores.js';
import { criarAcaoGuias } from '../guias/handler.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canEnviarGuias'], rotulo: 'guias-envio-previa' },
  async ({ operador, corpo }) => {
    if (corpo.codRequisicao === undefined) return { setor: await setorDoEnvio(operador.id) };
    const cod = typeof corpo.codRequisicao === 'string' ? corpo.codRequisicao.trim() : '';
    if (!/^\d{13}$/.test(cod)) throw new ErroConferencia(400, 'O nº da requisição tem 13 dígitos.');
    const [resultado, setor] = await Promise.all([previaEnvio(cod), setorDoEnvio(operador.id)]);
    return { resultado, setor };
  },
);
