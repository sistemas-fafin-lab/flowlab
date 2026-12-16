// API Route: POST /api/faturamento/guias-importar  { desde?, ate? }
// Reprocessamento manual da fila de guias num intervalo (canGerenciarGuias): carga inicial e
// recuperação de lacunas. Backup do apLIS (e o sistema de Admissão, se religado). Idempotente: guia existente nunca muda de status.
import { ErroConferencia } from '../guias/conferencia.js';
import { criarAcaoGuias } from '../guias/handler.js';
import { reconciliarBackup, sincronizarAdmissao } from '../guias/sincronizar.js';

const MAX_DIAS = 31;

function data(valor: unknown, campo: string): Date | undefined {
  if (valor === undefined || valor === null || valor === '') return undefined;
  const d = new Date(String(valor));
  if (Number.isNaN(d.getTime())) throw new ErroConferencia(400, `Data inválida em ${campo}.`);
  return d;
}

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canGerenciarGuias'], rotulo: 'guias-importar' },
  async ({ operador, corpo }) => {
    const ate = data(corpo.ate, 'ate') ?? new Date();
    const desde = data(corpo.desde, 'desde') ?? new Date(ate.getTime() - 7 * 86_400_000);
    if (desde >= ate) throw new ErroConferencia(400, 'O início precisa ser antes do fim.');
    if (ate.getTime() - desde.getTime() > MAX_DIAS * 86_400_000) throw new ErroConferencia(400, `No máximo ${MAX_DIAS} dias por vez.`);
    const opcoes = { disparo: 'manual' as const, usuarioId: operador.id, intervaloSegundos: 0, desde, ate };
    const resumos = [await sincronizarAdmissao(opcoes), await reconciliarBackup(opcoes)];
    return { resumos: resumos.filter((r) => r.status !== 'nao_configurado') };
  },
);
