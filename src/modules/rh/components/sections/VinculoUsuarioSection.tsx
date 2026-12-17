import React, { useMemo, useState } from 'react';
import { Ban, Search, UserCheck, UserX, Link2 } from 'lucide-react';
import type { Colaborador } from '../../types';
import { useUserProfilesDisponiveis } from '../../hooks/useUserProfilesDisponiveis';

interface VinculoUsuarioSectionProps {
  colaborador: Colaborador;
  onVincular: (colaboradorId: string, userProfileId: string) => Promise<string | null>;
  onDesvincular: (colaboradorId: string) => Promise<string | null>;
  /** canManageColaboradores: sem ela a seção só mostra o vínculo atual. */
  podeEditar: boolean;
  /**
   * canManageUsers e não é o próprio usuário: mostra Desativar/Reativar (as RPCs
   * deactivate_user/reactivate_user da tela de Usuários). Independe de podeEditar.
   */
  podeAlterarAcesso?: boolean;
  onAlterarAcesso?: (userProfileId: string, ativar: boolean) => Promise<string | null>;
  /** Alguma seção da ficha está em edição. */
  bloqueada: boolean;
}

const VinculoUsuarioSection: React.FC<VinculoUsuarioSectionProps> = ({
  colaborador,
  onVincular,
  onDesvincular,
  podeEditar,
  podeAlterarAcesso = false,
  onAlterarAcesso,
  bloqueada,
}) => {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [confirmandoDesativar, setConfirmandoDesativar] = useState(false);
  const [alterandoAcesso, setAlterandoAcesso] = useState(false);
  const [busca, setBusca] = useState('');
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);

  const { userProfiles, loading, error: erroCarregamento, refetch: refetchDisponiveis } = useUserProfilesDisponiveis();

  const disponiveisFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return userProfiles;
    return userProfiles.filter(
      (u) => u.name.toLowerCase().includes(termo) || u.email.toLowerCase().includes(termo)
    );
  }, [userProfiles, busca]);

  const selecionado = userProfiles.find((u) => u.id === selecionadoId) ?? null;

  const handleDesvincular = async () => {
    setSalvando(true);
    setErro(null);
    const resultado = await onDesvincular(colaborador.id);
    setSalvando(false);
    if (resultado) {
      setErro(resultado);
    } else {
      // O usuário recém-desvinculado passa a ser candidato a um novo vínculo
      // (aqui ou em outro colaborador) — sem isso ele fica ausente da lista
      // até o modal ser remontado.
      refetchDisponiveis();
    }
  };

  const handleAlterarAcesso = async (ativar: boolean) => {
    if (!onAlterarAcesso || !colaborador.userProfileId) return;
    setAlterandoAcesso(true);
    setErro(null);
    setSucesso(null);
    const resultado = await onAlterarAcesso(colaborador.userProfileId, ativar);
    setAlterandoAcesso(false);
    setConfirmandoDesativar(false);
    if (resultado) setErro(resultado);
    else setSucesso(ativar ? 'Usuário reativado. O login volta a funcionar.' : 'Usuário desativado. O login foi bloqueado.');
  };

  const handleVincular = async () => {
    if (!selecionadoId) return;
    setSalvando(true);
    setErro(null);
    const resultado = await onVincular(colaborador.id, selecionadoId);
    setSalvando(false);
    if (resultado) {
      setErro(resultado);
      // mantém o seletor aberto com a seleção atual para o usuário tentar outra pessoa
      return;
    }
    setBusca('');
    setSelecionadoId(null);
  };

  return (
    <section>
      <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">Usuário do sistema</h3>

      {colaborador.usuarioVinculado ? (
        <div className="rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {colaborador.usuarioVinculado.desativado ? (
                <Ban className="w-4 h-4 text-amber-500 flex-shrink-0" />
              ) : (
                <UserCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-100">
                  <span className="truncate">{colaborador.usuarioVinculado.nome}</span>
                  {colaborador.usuarioVinculado.desativado && (
                    <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                      Desativado
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-400 dark:text-gray-500 truncate">
                  {colaborador.usuarioVinculado.email}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {podeAlterarAcesso && !confirmandoDesativar && (
                colaborador.usuarioVinculado.desativado ? (
                  <button
                    type="button"
                    onClick={() => handleAlterarAcesso(true)}
                    disabled={alterandoAcesso || bloqueada}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-600 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    {alterandoAcesso ? 'Reativando...' : 'Reativar'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setErro(null);
                      setSucesso(null);
                      setConfirmandoDesativar(true);
                    }}
                    disabled={alterandoAcesso || bloqueada}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-600 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-900/20 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Desativar
                  </button>
                )
              )}
              {podeEditar && (
                <button
                  type="button"
                  onClick={handleDesvincular}
                  disabled={salvando || bloqueada || alterandoAcesso}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-300 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <UserX className="w-3.5 h-3.5" />
                  {salvando ? 'Desvinculando...' : 'Desvincular'}
                </button>
              )}
            </div>
          </div>

          {/* Confirmação na própria seção: a ficha já é um modal. */}
          {confirmandoDesativar && (
            <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2.5">
              <p className="text-sm text-amber-800 dark:text-amber-200">
                Desativar <strong>{colaborador.usuarioVinculado.nome}</strong>? O login é bloqueado na hora, mas nome, e-mail
                e CPF continuam intactos — dá para reativar a qualquer momento.
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmandoDesativar(false)}
                  disabled={alterandoAcesso}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-60"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={() => handleAlterarAcesso(false)}
                  disabled={alterandoAcesso}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60"
                >
                  <Ban className="w-3.5 h-3.5" />
                  {alterandoAcesso ? 'Desativando...' : 'Confirmar desativação'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : !podeEditar ? (
        <p className="text-sm text-gray-400 dark:text-gray-500">Sem usuário vinculado.</p>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setSelecionadoId(null);
              }}
              placeholder="Buscar usuário por nome ou e-mail..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-sm text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {loading && (
            <p className="text-sm text-gray-400 dark:text-gray-500">Carregando usuários...</p>
          )}

          {erroCarregamento && (
            <p className="text-sm text-red-600 dark:text-red-300">{erroCarregamento}</p>
          )}

          {!loading && !erroCarregamento && (
            <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-600 divide-y divide-gray-100 dark:divide-gray-700">
              {disponiveisFiltrados.length === 0 ? (
                <p className="px-3 py-3 text-sm text-gray-400 dark:text-gray-500">
                  {userProfiles.length === 0
                    ? 'Não há usuários disponíveis para vincular.'
                    : 'Nenhum usuário encontrado para essa busca.'}
                </p>
              ) : (
                disponiveisFiltrados.map((user) => {
                  const ativo = user.id === selecionadoId;
                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => setSelecionadoId(user.id)}
                      className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                        ativo
                          ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'
                          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/40'
                      }`}
                    >
                      <div className="font-medium truncate">{user.name}</div>
                      <div className="text-xs text-gray-400 dark:text-gray-500 truncate">{user.email}</div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleVincular}
            disabled={!selecionado || salvando || bloqueada}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Link2 className="w-4 h-4" />
            {salvando ? 'Vinculando...' : 'Vincular usuário'}
          </button>
        </div>
      )}

      {/* Fora dos dois blocos: o erro do desvincular (ex.: a trava "nenhum departamento sem
          gestor", 20261027150000) aparecia só no bloco de vincular, e a recusa ficava muda. */}
      {erro && (
        <p role="alert" className="mt-2 px-3 py-2 rounded-lg text-sm bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
          {erro}
        </p>
      )}
      {sucesso && !erro && <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">{sucesso}</p>}
    </section>
  );
};

export default VinculoUsuarioSection;
