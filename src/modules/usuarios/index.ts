// Usuários: perfis com CPF, login do apLIS, ações de conta (desativar, reativar,
// excluir, trocar e-mail e salvar edição), cargos, níveis de alçada e alçadas por usuário.

export {
  LIMITE_ILIMITADO,
  SEM_ALCADA,
  calcularLimiteEfetivo,
  normalizarValorAlcada,
  type AlcadaEfetiva,
  type EntradaAlcada,
} from './domain/alcada';
export {
  cargosQuePodeDar,
  type CargoComPermissoes,
} from './domain/cargosPermitidos';
export {
  juntarUsuariosComCpfs,
  type LinhaCargoPerfil,
  type LinhaCpfUsuario,
  type LinhaPerfilUsuario,
} from './domain/listaDeUsuarios';
export {
  mensagemAposSalvarUsuario,
  type EntradaMensagemEdicaoUsuario,
  type MensagemAposSalvarUsuario,
  type ResultadoDepartamentoRh,
} from './domain/mensagemEdicaoUsuario';
export { chavesUsuarios } from './hooks/chaves';
export {
  useAlcadas,
  useNiveisDeAlcada,
  useSalvarNiveisDeAlcada,
} from './hooks/useAlcadas';
export {
  useCargos,
  useCriarCargo,
  useEditarCargo,
  useExcluirCargo,
} from './hooks/useCargos';
export {
  useAlterarEmailUsuario,
  useDefinirLoginAplis,
  useDesativarUsuario,
  useExcluirUsuario,
  useLoginAplis,
  useReativarUsuario,
  useSalvarEdicaoUsuario,
  useUsuarios,
} from './hooks/useUsuarios';
export {
  buscarAlcadaDoUsuario,
  listarAlcadasDosUsuarios,
  listarNiveisDeAlcada,
  salvarAlcadaDoUsuario,
  salvarNiveisDeAlcada,
  type AlcadaUsuario,
  type DadosAlcadaUsuario,
  type NivelAlcada,
} from './services/alcadas';
export {
  criarCargo,
  editarCargo,
  excluirCargo,
  listarCargos,
  type DadosCargo,
} from './services/cargos';
export {
  ErroContaUsuario,
  alterarEmailDoUsuario,
  definirLoginAplisDoUsuario,
  desativarUsuario,
  excluirUsuario,
  lerLoginAplis,
  listarUsuariosComCpfs,
  reativarUsuario,
  salvarEdicaoUsuario,
  type EntradaSalvarEdicaoUsuario,
  type ResultadoSalvarEdicaoUsuario,
} from './services/conta';
