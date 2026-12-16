// API Route: POST /api/faturamento/guias-usuarios-aplis  { termo }
// Busca de usuários do apLIS para mandar a tarefa de Não recebido/Devolvido a uma pessoa
// (canConferirGuias). Só leitura: autocomplete de usuários do site, com a conta da automação.
import { SessaoAplisSite } from '../aplisSite/sessao.js';
import { ErroConferencia } from '../guias/conferencia.js';
import { criarAcaoGuias } from '../guias/handler.js';
import { buscarUsuarios, credenciaisAutomacao } from '../guias/tarefasAplis.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canConferirGuias'], rotulo: 'guias-usuarios-aplis' },
  async ({ corpo }) => {
    const termo = typeof corpo.termo === 'string' ? corpo.termo.trim().slice(0, 60) : '';
    if (termo.length < 3) throw new ErroConferencia(400, 'Digite ao menos 3 letras do nome ou login.');
    try {
      const usuarios = await SessaoAplisSite.com((s) => buscarUsuarios(s, termo), credenciaisAutomacao());
      return { usuarios: usuarios.slice(0, 20) };
    } catch (e) {
      console.error('[guias-usuarios-aplis]', e instanceof Error ? e.message : e);
      throw new ErroConferencia(502, 'O apLIS não respondeu à busca de usuários. Tente de novo em instantes.');
    }
  },
);
