// API Route: POST /api/faturamento/guias-setores-usuarios  {}
// Configuração da Situação de Guias (canGerenciarGuias): setor de cada usuário no apLIS × cargo no
// FlowLab, marcando onde não batem. Só leitura (backup do apLIS + user_profiles).
import { criarAcaoGuias } from '../guias/handler.js';
import { compararSetores } from '../guias/setores.js';

export default criarAcaoGuias(
  { metodo: 'POST', chaves: ['canGerenciarGuias'], rotulo: 'guias-setores-usuarios' },
  async () => ({ ...(await compararSetores()) }),
);
