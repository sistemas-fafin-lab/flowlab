// Chaves de cache do react-query para o módulo de Usuários (ADR 0002).
// Privacidade: `lista` contém CPFs vindos da RPC `usuarios_cpfs` e só deve ser
// usada por telas restritas a `canManageUsers`.

export const chavesUsuarios = {
  lista: ['usuarios', 'lista'] as const,
  loginAplis: (userId: string) => ['usuarios', userId, 'login-aplis'] as const,
  cargos: ['usuarios', 'cargos'] as const,
  niveisDeAlcada: ['usuarios', 'niveis-de-alcada'] as const,
  alcadas: ['usuarios', 'alcadas'] as const,
};
