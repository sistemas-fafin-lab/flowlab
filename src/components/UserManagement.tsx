import React, { useState, useEffect } from 'react';
import { Users, Edit, Shield, Plus, X, UserCog, User, ShieldCheck, DollarSign, Settings, Check, Trash2, Lock, Search, SlidersHorizontal, UserPlus, KanbanSquare, Ban, UserCheck, Building2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useNotification } from '../hooks/useNotification';
import { useDialog } from '../hooks/useDialog';
import { supabase } from '../lib/supabase';
import { UserProfile, CustomRole } from '../types';
import { DEPARTMENTS, getDepartmentLabel, ALL_PERMISSION_KEYS, hasPermission } from '../utils/permissions';
import { useBoards } from '../modules/board';
import Notification from './Notification';
import ConfirmDialog from './ConfirmDialog';
import NewUserForm from './NewUserForm';
import DepartamentosPage from '../modules/rh/components/DepartamentosPage';
import UsuarioEdicaoModal from './usuarios/UsuarioEdicaoModal';
import CargoFormModal from './usuarios/CargoFormModal';
import { GROUP_COLORS, type ApprovalLevelConfig, type UserApprovalLimit } from './usuarios/tipos';

const UserManagement: React.FC = () => {
  const { userProfile } = useAuth();
  const { notification, showSuccess, showError, showWarning, hideNotification } = useNotification();
  const { confirmDialog, showConfirmDialog, hideConfirmDialog, handleConfirmDialogConfirm } = useDialog();
  const notificar = { showSuccess, showError, showWarning };
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [userApprovalLimits, setUserApprovalLimits] = useState<Record<string, UserApprovalLimit>>({});
  const [approvalLevels, setApprovalLevels] = useState<ApprovalLevelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [usuarioEmEdicao, setUsuarioEmEdicao] = useState<UserProfile | null>(null);
  const [showNewUserForm, setShowNewUserForm] = useState(false);
  const [showLevelConfig, setShowLevelConfig] = useState(false);
  const [isSavingLevels, setIsSavingLevels] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  // ─── Tab management ─────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'users' | 'roles' | 'departamentos'>('users');
  // Departamentos e gestores (a mesma tela de RH › Departamentos), para quem os gerencia.
  const podeGerirDepartamentos = hasPermission(userProfile?.permissions || [], 'canManageDepartamentos');

  // ─── Search & filter ────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDept, setFilterDept] = useState<string>('all');
  const [filterRole, setFilterRole] = useState<string>('all');

  // ─── Custom roles state ─────────────────────────────────────────────────────
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  // Cadastro: sem Gerenciar cargos, só cargos sem permissão acima das de quem cadastra
  // (a rota /api/users/create aplica a mesma regra).
  const minhasPermissoes = userProfile?.permissions || [];
  const cargosQuePodeDar = hasPermission(minhasPermissoes, 'canManageRoles')
    ? customRoles
    : customRoles.filter((cargo) => (cargo.permissions || []).every((p) => minhasPermissoes.includes(p)));
  const [loadingRoles, setLoadingRoles] = useState(true);
  // Modal de cargo: 'novo' = criar.
  const [cargoEmEdicao, setCargoEmEdicao] = useState<CustomRole | 'novo' | null>(null);
  const { boards } = useBoards();

  // State for editing approval level configs
  const [editingLevels, setEditingLevels] = useState<ApprovalLevelConfig[]>([]);

  useEffect(() => {
    fetchUsers();
    fetchApprovalLimits();
    fetchApprovalLevelConfig();
    fetchCustomRoles();
  }, []);

  const fetchCustomRoles = async () => {
    setLoadingRoles(true);
    try {
      const { data, error } = await supabase
        .from('custom_roles')
        .select('*')
        .order('is_system', { ascending: false })
        .order('name', { ascending: true });

      if (error) throw error;

      const roles: CustomRole[] = (data || []).map((r: any) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        permissions: r.permissions || [],
        isSystem: r.is_system,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        boardId: r.board_id ?? null,
      }));

      setCustomRoles(roles);
    } catch (error) {
      console.error('Erro ao carregar cargos:', error);
    } finally {
      setLoadingRoles(false);
    }
  };

  const fetchUsers = async () => {
    try {
      // cpf não é legível por authenticated (20261202190000_user_profiles_sem_cpf_para_todos):
      // vem da RPC usuarios_cpfs, que exige canManageUsers, a mesma permissão desta tela.
      const [{ data, error }, cpfs] = await Promise.all([
        supabase
          .from('user_profiles')
          .select('id, email, name, department, created_at, updated_at, custom_role_id, disabled_at, deleted_at, custom_roles(id, name, permissions)')
          .order('created_at', { ascending: false }),
        supabase.rpc('usuarios_cpfs'),
      ]);

      if (error) throw error;
      if (cpfs.error) console.error('Erro ao carregar CPFs dos usuários:', cpfs.error);
      const cpfPorId = new Map<string, string | null>(
        ((cpfs.data ?? []) as { id: string; cpf: string | null }[]).map((c) => [c.id, c.cpf]),
      );

      const formattedUsers: UserProfile[] = data.map((user: any) => {
        const customRole = user.custom_roles;
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          department: user.department,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
          customRoleId: user.custom_role_id,
          permissions: customRole?.permissions || [],
          roleName: customRole?.name,
          disabledAt: user.disabled_at,
          deletedAt: user.deleted_at,
          cpf: cpfPorId.get(user.id) ?? null,
        };
      });

      setUsers(formattedUsers);
    } catch (error) {
      console.error('Erro ao carregar usuários:', error);
      showError('Erro ao carregar usuários');
    } finally {
      setLoading(false);
    }
  };

  const fetchApprovalLimits = async () => {
    try {
      // Try to use the view first, fallback to direct table
      let data, error;
      
      const viewResult = await supabase
        .from('user_approval_limits_with_details')
        .select('*');
      
      if (viewResult.error) {
        // Fallback to direct table query
        const tableResult = await supabase
          .from('user_approval_limits')
          .select('user_id, approval_level, custom_max_amount, can_approve');
        
        data = tableResult.data;
        error = tableResult.error;
      } else {
        data = viewResult.data;
        error = viewResult.error;
      }

      if (error) {
        console.log('Approval limits not available yet:', error.message);
        return;
      }

      const limitsMap: Record<string, UserApprovalLimit> = {};
      (data || []).forEach((limit: any) => {
        limitsMap[limit.user_id] = {
          userId: limit.user_id,
          approvalLevel: limit.approval_level,
          customMaxAmount: limit.custom_max_amount,
          effectiveMaxAmount: limit.effective_max_amount || limit.custom_max_amount || 0,
          canApprove: limit.can_approve,
        };
      });

      setUserApprovalLimits(limitsMap);
    } catch (error) {
      console.error('Erro ao carregar alçadas:', error);
    }
  };

  const fetchApprovalLevelConfig = async () => {
    try {
      const { data, error } = await supabase
        .from('approval_level_config')
        .select('*')
        .order('display_order', { ascending: true });

      if (error) {
        console.log('Approval level config not available yet:', error.message);
        return;
      }

      const levels: ApprovalLevelConfig[] = (data || []).map((level: any) => ({
        id: level.id,
        level: level.level,
        label: level.label,
        maxAmount: parseFloat(level.max_amount),
        description: level.description,
        color: level.color,
        displayOrder: level.display_order,
        isActive: level.is_active,
      }));

      setApprovalLevels(levels);
      setEditingLevels(levels);
    } catch (error) {
      console.error('Erro ao carregar configuração de alçadas:', error);
    }
  };

  const handleSaveLevelConfig = async () => {
    setIsSavingLevels(true);
    try {
      for (const level of editingLevels) {
        const { error } = await supabase
          .from('approval_level_config')
          .update({
            label: level.label,
            max_amount: level.maxAmount,
            description: level.description,
          })
          .eq('id', level.id);

        if (error) throw error;
      }

      await fetchApprovalLevelConfig();
      await fetchApprovalLimits();
      showSuccess('Configuração de alçadas atualizada com sucesso!');
      setShowLevelConfig(false);
    } catch (error) {
      console.error('Erro ao salvar configuração:', error);
      showError('Erro ao salvar configuração de alçadas');
    } finally {
      setIsSavingLevels(false);
    }
  };

  const handleEdit = (user: UserProfile) => setUsuarioEmEdicao(user);

  const handleDeactivateUser = (user: UserProfile) => {
    if (user.id === userProfile?.id) {
      showError('Você não pode desativar o próprio usuário.');
      return;
    }

    showConfirmDialog(
      'Desativar usuário',
      <span>
        Desativar <strong>"{user.name}"</strong>? O login será bloqueado imediatamente,
        mas nome, e-mail e CPF continuam intactos — é possível reativar a qualquer momento.
      </span>,
      async () => {
        setTogglingUserId(user.id);
        try {
          const { data, error } = await supabase.rpc('deactivate_user', { p_user_id: user.id });

          if (error) {
            showError(error.message || 'Erro ao desativar usuário.');
            return;
          }

          showSuccess(data || 'Usuário desativado com sucesso!');
          await fetchUsers();
        } catch (error) {
          console.error('Erro ao desativar usuário:', error);
          showError('Erro ao desativar usuário. Tente novamente.');
        } finally {
          setTogglingUserId(null);
        }
      },
      { confirmText: 'Desativar', cancelText: 'Cancelar', type: 'warning' }
    );
  };

  const handleReactivateUser = async (user: UserProfile) => {
    setTogglingUserId(user.id);
    try {
      const { data, error } = await supabase.rpc('reactivate_user', { p_user_id: user.id });

      if (error) {
        showError(error.message || 'Erro ao reativar usuário.');
        return;
      }

      showSuccess(data || 'Usuário reativado com sucesso!');
      await fetchUsers();
    } catch (error) {
      console.error('Erro ao reativar usuário:', error);
      showError('Erro ao reativar usuário. Tente novamente.');
    } finally {
      setTogglingUserId(null);
    }
  };

  const handleDeleteUser = (user: UserProfile) => {
    if (user.id === userProfile?.id) {
      showError('Você não pode remover o próprio usuário.');
      return;
    }

    showConfirmDialog(
      'Excluir usuário',
      <span>
        Deseja realmente excluir/desativar <strong>"{user.name}"</strong>?
        <br /><br />
        O login será bloqueado imediatamente e os dados pessoais (nome, e-mail, CPF) serão anonimizados.
        Chamados, projetos e aprovações já registrados são preservados e podem ser restaurados depois pelo suporte.
      </span>,
      async () => {
        setDeletingUserId(user.id);
        try {
          const { data, error } = await supabase.rpc('soft_delete_user', { p_user_id: user.id });

          if (error) {
            showError(error.message || 'Erro ao excluir usuário.');
            return;
          }

          showSuccess(data || 'Usuário removido com sucesso!');
          await fetchUsers();
        } catch (error) {
          console.error('Erro ao excluir usuário:', error);
          showError('Erro ao excluir usuário. Tente novamente.');
        } finally {
          setDeletingUserId(null);
        }
      },
      { confirmText: 'Excluir', cancelText: 'Cancelar', type: 'danger' }
    );
  };

  // Chamado pelo NewUserForm após cadastro bem-sucedido
  // `semFlow`: só o apLIS e/ou o LabPoints foram criados, sem conta nova no Flow nem e-mail de boas-vindas dele.
  const handleUserCreated = async (warnings: string[], aplisCriado?: string | null, semFlow?: boolean) => {
    setShowNewUserForm(false);
    await fetchUsers();
    const aplis = aplisCriado ? ` ${aplisCriado}` : '';
    if (semFlow) {
      showSuccess(
        warnings.length > 0
          ? `Acessos criados, mas com avisos: ${warnings.join(' | ')}${aplis}`
          : `Acessos criados com sucesso!${aplis}`,
      );
    } else if (warnings.length > 0) {
      showSuccess(`Usuário cadastrado, mas com avisos: ${warnings.join(' | ')}${aplis}`);
    } else {
      showSuccess(`Usuário cadastrado com sucesso! E-mail de boas-vindas enviado.${aplis}`);
    }
  };

  // ─── Roles CRUD helpers ─────────────────────────────────────────────────────
  const handleEditRole = (role: CustomRole) => setCargoEmEdicao(role);

  const handleDeleteRole = async (role: CustomRole) => {
    if (role.isSystem) return;
    if (!window.confirm(`Deseja realmente excluir o cargo "${role.name}"? Usuários vinculados ficarão sem cargo.`)) return;

    try {
      const { error } = await supabase
        .from('custom_roles')
        .delete()
        .eq('id', role.id);

      if (error) throw error;
      showSuccess('Cargo excluído com sucesso!');
      await fetchCustomRoles();
      await fetchUsers();
    } catch (error) {
      console.error('Erro ao excluir cargo:', error);
      showError('Erro ao excluir cargo.');
    }
  };

  // ─── Derived: filtered users ────────────────────────────────────────────────
  const filteredUsers = users.filter(user => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      (user.name || '').toLowerCase().includes(q) ||
      (user.email || '').toLowerCase().includes(q) ||
      (getDepartmentLabel(user.department) || '').toLowerCase().includes(q) ||
      (user.roleName || '').toLowerCase().includes(q);
    const matchesDept = filterDept === 'all' || user.department === filterDept;
    const matchesRole =
      filterRole === 'all' ||
      (filterRole === 'none' ? !user.customRoleId : user.customRoleId === filterRole);
    return matchesSearch && matchesDept && matchesRole;
  });

  // Get approval level label with current configured value
  const getApprovalLevelLabel = (levelValue: string): string => {
    const level = approvalLevels.find(l => l.level === levelValue);
    if (!level) return levelValue;
    if (level.level === 'none') return level.label;
    if (level.level === 'level_4') return `${level.label} (Ilimitado)`;
    return `${level.label} (até R$ ${level.maxAmount.toLocaleString('pt-BR')})`;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent"></div>
          <span className="mt-3 text-gray-500 dark:text-gray-400 font-medium">Carregando usuários...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Notification
        type={notification.type}
        title={notification.title}
        message={notification.message}
        isVisible={notification.isVisible}
        onClose={hideNotification}
      />

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        type={confirmDialog.type}
        onConfirm={handleConfirmDialogConfirm}
        onCancel={hideConfirmDialog}
      />

      {showNewUserForm && (
        <NewUserForm
          customRoles={cargosQuePodeDar}
          onClose={() => setShowNewUserForm(false)}
          onCreated={handleUserCreated}
        />
      )}

      {/* Header */}
      <div className="flex justify-between items-center animate-fade-in-up">
        <div>
          <h2 className="text-2xl font-bold bg-gradient-to-r from-gray-800 to-gray-600 dark:from-gray-100 dark:to-gray-300 bg-clip-text text-transparent">Gerenciamento de Usuários</h2>
          <p className="text-gray-500 dark:text-gray-400">Gerencie perfis, cargos, permissões e departamentos do sistema</p>
        </div>
        {hasPermission(userProfile?.permissions || [], 'canManageUsers') && activeTab === 'users' && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowNewUserForm(true)}
              className="flex items-center px-4 py-2 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 transition-all duration-200 shadow-md"
            >
              <UserPlus className="w-4 h-4 mr-2" />
              Novo Usuário
            </button>
            <button
              onClick={() => setShowLevelConfig(!showLevelConfig)}
              className="flex items-center px-4 py-2 bg-gradient-to-r from-purple-500 to-indigo-500 text-white rounded-xl hover:from-purple-600 hover:to-indigo-600 transition-all duration-200 shadow-md"
            >
              <Settings className="w-4 h-4 mr-2" />
              Configurar Alçadas
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl w-fit animate-fade-in-up">
        <button
          onClick={() => setActiveTab('users')}
          className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 ${
            activeTab === 'users'
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Users className="w-4 h-4" />
          Usuários
        </button>
        <button
          onClick={() => setActiveTab('roles')}
          className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 ${
            activeTab === 'roles'
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Shield className="w-4 h-4" />
          Cargos e Permissões
        </button>
        {podeGerirDepartamentos && (
          <button
            onClick={() => setActiveTab('departamentos')}
            className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 ${
              activeTab === 'departamentos'
                ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Departamentos
          </button>
        )}
      </div>

      {activeTab === 'departamentos' && podeGerirDepartamentos && <DepartamentosPage embutido />}

      {/* Approval Level Configuration Panel */}
      {activeTab === 'users' && showLevelConfig && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-purple-100 dark:border-purple-900/50 p-6 animate-scale-in">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center">
                <DollarSign className="w-5 h-5 mr-2 text-purple-600 dark:text-purple-400" />
                Configuração de Alçadas
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Defina o valor máximo de aprovação para cada nível
              </p>
            </div>
            <button
              onClick={() => {
                setEditingLevels(approvalLevels);
                setShowLevelConfig(false);
              }}
              className="text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-all duration-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-4">
            {editingLevels
              .filter(level => level.level !== 'none')
              .map((level, index) => (
              <div key={level.id} className="flex items-center gap-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-xl">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    {level.level === 'level_4' ? 'Nível 4 (Ilimitado)' : `Nível ${level.level.split('_')[1]}`}
                  </label>
                  <input
                    type="text"
                    value={level.label}
                    onChange={(e) => {
                      const updated = [...editingLevels];
                      updated[index + 1] = { ...level, label: e.target.value };
                      setEditingLevels(updated);
                    }}
                    className="w-full px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent bg-white dark:bg-gray-700/50 text-gray-800 dark:text-gray-100 text-sm"
                    placeholder="Nome do nível"
                  />
                </div>
                <div className="w-48">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Valor Máximo (R$)
                  </label>
                  {level.level === 'level_4' ? (
                    <input
                      type="text"
                      value="Ilimitado"
                      disabled
                      className="w-full px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg bg-gray-100 dark:bg-gray-600 text-gray-500 dark:text-gray-400 text-sm"
                    />
                  ) : (
                    <input
                      type="number"
                      value={level.maxAmount}
                      onChange={(e) => {
                        const updated = [...editingLevels];
                        const levelIndex = editingLevels.findIndex(l => l.id === level.id);
                        updated[levelIndex] = { ...level, maxAmount: parseFloat(e.target.value) || 0 };
                        setEditingLevels(updated);
                      }}
                      min="0"
                      step="100"
                      className="w-full px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent bg-white dark:bg-gray-700/50 text-gray-800 dark:text-gray-100 text-sm"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end mt-6 gap-3">
            <button
              type="button"
              onClick={() => {
                setEditingLevels(approvalLevels);
                setShowLevelConfig(false);
              }}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all duration-200"
            >
              Cancelar
            </button>
            <button
              onClick={handleSaveLevelConfig}
              disabled={isSavingLevels}
              className="px-6 py-2 bg-gradient-to-r from-purple-500 to-indigo-500 text-white rounded-xl hover:from-purple-600 hover:to-indigo-600 disabled:opacity-50 transition-all duration-200 flex items-center shadow-md"
            >
              {isSavingLevels ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></div>
                  Salvando...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 mr-2" />
                  Salvar Configuração
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {usuarioEmEdicao && (
        <UsuarioEdicaoModal
          key={usuarioEmEdicao.id}
          usuario={usuarioEmEdicao}
          limite={userApprovalLimits[usuarioEmEdicao.id]}
          cargos={customRoles}
          niveis={approvalLevels}
          rotuloNivel={getApprovalLevelLabel}
          notificar={notificar}
          aoFechar={() => setUsuarioEmEdicao(null)}
          aoSalvar={async () => { await fetchUsers(); await fetchApprovalLimits(); }}
        />
      )}

      {cargoEmEdicao && (
        <CargoFormModal
          key={cargoEmEdicao === 'novo' ? 'novo' : cargoEmEdicao.id}
          cargo={cargoEmEdicao === 'novo' ? null : cargoEmEdicao}
          boards={boards}
          notificar={notificar}
          aoFechar={() => setCargoEmEdicao(null)}
          aoSalvar={fetchCustomRoles}
        />
      )}

      {/* Search & Filters */}
      {activeTab === 'users' && (
        <div className="flex flex-col sm:flex-row gap-3 animate-fade-in-up" style={{ animationDelay: '0.05s' }}>
          {/* Search input */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-gray-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, e-mail, departamento ou cargo…"
              className="w-full pl-10 pr-10 py-2.5 text-sm bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-800 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 transition-all duration-200 shadow-sm"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter chips row */}
          <div className="flex items-center gap-2 flex-wrap">
            <SlidersHorizontal className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />

            {/* Cargo filter (o perfil vem só do cargo; a coluna legada role não conta) */}
            <select
              value={filterRole}
              onChange={e => setFilterRole(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-150 cursor-pointer"
            >
              <option value="all">Todos os cargos</option>
              {customRoles.map(role => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
              <option value="none">Sem cargo</option>
            </select>

            {/* Dept filter */}
            <select
              value={filterDept}
              onChange={e => setFilterDept(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-150 cursor-pointer"
            >
              <option value="all">Todos os departamentos</option>
              {DEPARTMENTS.map(dept => (
                <option key={dept} value={dept}>{getDepartmentLabel(dept)}</option>
              ))}
            </select>

            {/* Active count badge */}
            <span className="ml-1 text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap">
              {filteredUsers.length} de {users.length}
            </span>
          </div>
        </div>
      )}

      {/* Users List */}
      {activeTab === 'users' && (
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gradient-to-r from-gray-50 to-slate-50 dark:from-gray-700 dark:to-slate-700">
              <tr>
                <th className="px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Usuário
                </th>
                <th className="px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Departamento
                </th>
                <th className="px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Perfil
                </th>
                <th className="px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Alçada
                </th>
                <th className="px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Criado em
                </th>
                <th className="w-px px-4 py-4 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-100 dark:divide-gray-700">
              {filteredUsers.map((user) => {
                // Ícone e cor pelo que o cargo permite: gerencia cargos (administração),
                // aprova solicitações (operação) ou nenhum dos dois.
                const nivel: 'admin' | 'operacao' | 'basico' = hasPermission(user.permissions, 'canManageRoles')
                  ? 'admin'
                  : hasPermission(user.permissions, 'canApproveRequests') ? 'operacao' : 'basico';
                const roleIcon = nivel === 'admin'
                  ? <ShieldCheck className="w-5 h-5 text-white" />
                  : nivel === 'operacao' ? <UserCog className="w-5 h-5 text-white" /> : <User className="w-5 h-5 text-white" />;
                const roleGradient = nivel === 'admin'
                  ? 'bg-gradient-to-br from-red-500 to-rose-500 shadow-red-500/25'
                  : nivel === 'operacao'
                  ? 'bg-gradient-to-br from-blue-500 to-indigo-500 shadow-blue-500/25'
                  : 'bg-gradient-to-br from-green-500 to-emerald-500 shadow-green-500/25';

                // Get approval limit info
                const userLimit = userApprovalLimits[user.id];
                const levelConfig = approvalLevels.find(l => l.level === userLimit?.approvalLevel);
                const effectiveAmount = userLimit?.customMaxAmount || levelConfig?.maxAmount || 0;
                const isDeleted = !!user.deletedAt;

                return (
                <tr key={user.id} className="hover:bg-blue-50/50 dark:hover:bg-blue-900/20 transition-colors duration-150">
                  <td className="px-4 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center mr-3 shadow-md ${roleGradient}`}>
                        {roleIcon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{user.name}</span>
                          {isDeleted ? (
                            <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                              Removido
                            </span>
                          ) : user.disabledAt ? (
                            <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                              Desativado
                            </span>
                          ) : null}
                        </div>
                        <div className="max-w-[16rem] truncate text-sm text-gray-500 dark:text-gray-400" title={user.email}>{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className="text-sm text-gray-700 dark:text-gray-300 font-medium">{getDepartmentLabel(user.department)}</span>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className={`px-3 py-1 text-xs font-medium rounded-full ${
                      nivel === 'admin' ? 'bg-gradient-to-r from-red-100 to-rose-100 dark:from-red-900/50 dark:to-rose-900/50 text-red-800 dark:text-red-200' :
                      nivel === 'operacao' ? 'bg-gradient-to-r from-blue-100 to-indigo-100 dark:from-blue-900/50 dark:to-indigo-900/50 text-blue-800 dark:text-blue-200' :
                      'bg-gradient-to-r from-green-100 to-emerald-100 dark:from-green-900/50 dark:to-emerald-900/50 text-green-800 dark:text-green-200'
                    }`}>
                      {user.roleName || 'Sem cargo'}
                    </span>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    {userLimit?.canApprove ? (
                      <div className="flex flex-col">
                        <div className="flex items-center">
                          <DollarSign className="w-4 h-4 text-green-600 dark:text-green-400 mr-1" />
                          <span className="text-sm text-gray-700 dark:text-gray-300">
                            {userLimit?.approvalLevel === 'level_4' 
                              ? 'Ilimitado' 
                              : `Até R$ ${effectiveAmount.toLocaleString('pt-BR')}`
                            }
                          </span>
                        </div>
                        {userLimit?.customMaxAmount && (
                          <span className="text-xs text-purple-600 dark:text-purple-400 ml-5">(personalizado)</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-sm text-gray-400 dark:text-gray-500">Sem alçada</span>
                    )}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                    {new Date(user.createdAt).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="w-px px-4 py-4 whitespace-nowrap text-sm font-medium">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleEdit(user)}
                        disabled={isDeleted}
                        title={isDeleted ? 'Usuário removido — não pode ser editado' : undefined}
                        className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 flex items-center px-3 py-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                      >
                        <Edit className="w-4 h-4 mr-1" />
                        Editar
                      </button>
                      {!isDeleted && hasPermission(userProfile?.permissions || [], 'canManageUsers') && user.id !== userProfile?.id && (
                        user.disabledAt ? (
                          <button
                            onClick={() => handleReactivateUser(user)}
                            disabled={togglingUserId === user.id}
                            className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 flex items-center px-3 py-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <UserCheck className="w-4 h-4 mr-1" />
                            {togglingUserId === user.id ? 'Reativando...' : 'Reativar'}
                          </button>
                        ) : (
                          <button
                            onClick={() => handleDeactivateUser(user)}
                            disabled={togglingUserId === user.id}
                            className="text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 flex items-center px-3 py-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-900/30 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Ban className="w-4 h-4 mr-1" />
                            {togglingUserId === user.id ? 'Desativando...' : 'Desativar'}
                          </button>
                        )
                      )}
                      {hasPermission(userProfile?.permissions || [], 'canDeleteUsers') && user.id !== userProfile?.id && (
                        <button
                          onClick={() => handleDeleteUser(user)}
                          disabled={isDeleted || deletingUserId === user.id}
                          title={isDeleted ? 'Usuário já foi removido' : undefined}
                          className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 flex items-center px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                        >
                          <Trash2 className="w-4 h-4 mr-1" />
                          {isDeleted ? 'Removido' : deletingUserId === user.id ? 'Removendo...' : 'Excluir'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>

        {filteredUsers.length === 0 && (
          <div className="p-12 text-center">
            <Users className="w-12 h-12 mx-auto text-gray-400 dark:text-gray-500 mb-4" />
            <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">
              {users.length === 0 ? 'Nenhum usuário encontrado' : 'Nenhum resultado para os filtros aplicados'}
            </h3>
            <p className="text-gray-500 dark:text-gray-400">
              {users.length === 0
                ? 'Os usuários aparecerão aqui conforme se cadastrarem no sistema.'
                : 'Tente ajustar a busca ou os filtros acima.'}
            </p>
            {(searchQuery || filterDept !== 'all' || filterRole !== 'all') && (
              <button
                onClick={() => { setSearchQuery(''); setFilterDept('all'); setFilterRole('all'); }}
                className="mt-4 px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-all duration-200"
              >
                Limpar filtros
              </button>
            )}
          </div>
        )}
      </div>
      )}

      {/* ─── Aba: Cargos e Permissões ─────────────────────────────────────── */}
      {activeTab === 'roles' && (
        <div className="space-y-6 animate-fade-in-up">
          <div className="flex justify-end">
            <button
              onClick={() => setCargoEmEdicao('novo')}
              className="flex items-center px-4 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 transition-all duration-200 shadow-md shadow-blue-500/25 font-medium"
            >
              <Plus className="w-4 h-4 mr-2" />
              Novo Cargo
            </button>
          </div>

          {/* Roles List */}
          {loadingRoles ? (
            <div className="flex items-center justify-center h-32">
              <div className="animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent"></div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {customRoles.map(role => {
                const coveragePct = Math.round((role.permissions.length / ALL_PERMISSION_KEYS.length) * 100);
                const groupCounts = Object.entries(
                  ALL_PERMISSION_KEYS.reduce((acc, perm) => {
                    if (role.permissions.includes(perm.key)) acc[perm.group] = (acc[perm.group] || 0) + 1;
                    return acc;
                  }, {} as Record<string, number>)
                );
                const userCount = users.filter(u => u.customRoleId === role.id).length;
                return (
                  <div
                    key={role.id}
                    className="group bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden hover:shadow-lg hover:border-gray-200 dark:hover:border-gray-600 transition-all duration-200"
                  >
                    {/* Accent top stripe */}
                    <div className={`h-1 ${
                      role.isSystem
                        ? 'bg-gradient-to-r from-amber-400 via-orange-400 to-amber-400'
                        : 'bg-gradient-to-r from-blue-400 via-indigo-400 to-blue-400'
                    }`} />

                    <div className="p-5">
                      {/* Header */}
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-9 h-9 rounded-xl flex-shrink-0 flex items-center justify-center shadow-md ${
                            role.isSystem
                              ? 'bg-gradient-to-br from-amber-500 to-orange-500 shadow-amber-500/25'
                              : 'bg-gradient-to-br from-blue-500 to-indigo-500 shadow-blue-500/25'
                          }`}>
                            {role.isSystem ? <Lock className="w-4 h-4 text-white" /> : <Shield className="w-4 h-4 text-white" />}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">{role.name}</h4>
                            {role.isSystem
                              ? <span className="text-[10px] font-bold text-amber-500 dark:text-amber-400 uppercase tracking-widest">Sistema</span>
                              : <span className="text-[10px] text-gray-400 dark:text-gray-500">{userCount} usuário{userCount !== 1 ? 's' : ''}</span>
                            }
                          </div>
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                          <button
                            onClick={() => handleEditRole(role)}
                            className="p-1.5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-all duration-150"
                            title="Editar"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          {!role.isSystem && (
                            <button
                              onClick={() => handleDeleteRole(role)}
                              className="p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all duration-150"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Description */}
                      {role.description && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-3 line-clamp-2 leading-relaxed">{role.description}</p>
                      )}

                      {/* Board vinculado */}
                      {role.boardId && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 mb-3 rounded-full text-[10px] font-semibold bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-700">
                          <KanbanSquare className="w-3 h-3" />
                          {boards.find(b => b.id === role.boardId)?.label || 'Board'}
                        </span>
                      )}

                      {/* Group coverage dots */}
                      <div className="flex flex-wrap gap-1.5 mb-4">
                        {groupCounts.length > 0 ? groupCounts.map(([grp, count]) => {
                          const style = GROUP_COLORS[grp];
                          const total = ALL_PERMISSION_KEYS.filter(p => p.group === grp).length;
                          return (
                            <span
                              key={grp}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                style ? `${style.activePill} ${style.activeText}` : 'bg-gray-100 dark:bg-gray-700 text-gray-500'
                              }`}
                              title={grp}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${style?.dot || 'bg-gray-400'}`} />
                              {grp} {count}/{total}
                            </span>
                          );
                        }) : (
                          <span className="text-xs text-gray-400">Sem permissões</span>
                        )}
                      </div>

                      {/* Progress bar */}
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[10px] text-gray-400 dark:text-gray-500">{role.permissions.length} de {ALL_PERMISSION_KEYS.length} permissões</span>
                          <span className={`text-[10px] font-bold ${
                            coveragePct === 100 ? 'text-emerald-500' : coveragePct > 50 ? 'text-blue-500' : 'text-gray-400'
                          }`}>{coveragePct}%</span>
                        </div>
                        <div className="h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full transition-all duration-500 ${
                              role.isSystem
                                ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                                : 'bg-gradient-to-r from-blue-400 to-indigo-400'
                            }`}
                            style={{ width: `${coveragePct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {customRoles.length === 0 && (
                <div className="col-span-full p-12 text-center">
                  <Shield className="w-12 h-12 mx-auto text-gray-400 dark:text-gray-500 mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">Nenhum cargo cadastrado</h3>
                  <p className="text-gray-500 dark:text-gray-400">Crie cargos personalizados para gerenciar permissões.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default UserManagement;