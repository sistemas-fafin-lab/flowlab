import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { CustomRole } from '../../types';
import { ALL_PERMISSION_KEYS } from '../../utils/permissions';
import { DrawerLateral } from '../ui/DrawerLateral';
import { formularioAlterado } from './formularioAlterado';
import { RodapeFormularioDrawer } from './RodapeFormularioDrawer';
import { useFecharComDescarte } from './useFecharComDescarte';
import { GROUP_COLORS, type Notificar } from './tipos';

interface CargoFormDrawerProps {
  /** `null` = novo cargo. */
  cargo: CustomRole | null;
  boards: { id: string; label: string }[];
  notificar: Notificar;
  aoFechar: () => void;
  /** Recarrega a lista depois de salvar; o drawer fecha em seguida. */
  aoSalvar: () => Promise<void>;
}

const FORM_ID = 'form-cargo';

const PERMISSOES_POR_GRUPO = Object.entries(
  ALL_PERMISSION_KEYS.reduce((grupos, perm) => {
    (grupos[perm.group] = grupos[perm.group] || []).push(perm);
    return grupos;
  }, {} as Record<string, typeof ALL_PERMISSION_KEYS>),
);

const inputClasse = 'w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 bg-gray-50/50 dark:bg-gray-700/50 text-gray-800 dark:text-gray-100';

const CargoFormDrawer: React.FC<CargoFormDrawerProps> = ({ cargo, boards, notificar, aoFechar, aoSalvar }) => {
  const [inicial] = useState(() => ({
    name: cargo?.name ?? '',
    description: cargo?.description || '',
    permissions: [...(cargo?.permissions ?? [])],
    boardId: cargo?.boardId || '',
  }));
  const [dados, setDados] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const { confirmandoDescarte, tentarFechar, continuarEditando, descartar } =
    useFecharComDescarte(formularioAlterado(inicial, dados), salvando, aoFechar);

  const togglePermission = (key: string) => {
    setDados(prev => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter(p => p !== key)
        : [...prev.permissions, key],
    }));
  };

  const toggleAllPermissions = () => {
    const allKeys = ALL_PERMISSION_KEYS.map(p => p.key);
    setDados(prev => ({
      ...prev,
      permissions: prev.permissions.length === allKeys.length ? [] : allKeys,
    }));
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dados.name.trim()) return;
    setSalvando(true);

    try {
      const campos = {
        name: dados.name.trim(),
        description: dados.description.trim() || null,
        permissions: dados.permissions,
        board_id: dados.boardId || null,
      };
      if (cargo) {
        const { error } = await supabase
          .from('custom_roles')
          .update({ ...campos, updated_at: new Date().toISOString() })
          .eq('id', cargo.id);

        if (error) throw error;
        notificar.showSuccess('Cargo atualizado com sucesso!');
      } else {
        const { error } = await supabase
          .from('custom_roles')
          .insert({ ...campos, is_system: false });

        if (error) throw error;
        notificar.showSuccess('Cargo criado com sucesso!');
      }

      await aoSalvar();
      aoFechar();
    } catch (error) {
      console.error('Erro ao salvar cargo:', error);
      const mensagem = (error as { message?: string } | null)?.message ?? '';
      notificar.showError(mensagem.includes('unique') ? 'Já existe um cargo com este nome.' : 'Erro ao salvar cargo.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <DrawerLateral
      titulo={cargo ? 'Editar Cargo' : 'Novo Cargo'}
      subtitulo={cargo ? `${cargo.name}${cargo.isSystem ? ' · cargo do sistema' : ''}` : undefined}
      aoFechar={tentarFechar}
      fecharComEsc
      footer={
        <RodapeFormularioDrawer
          formId={FORM_ID}
          salvando={salvando}
          textoSalvar={cargo ? 'Atualizar Cargo' : 'Criar Cargo'}
          confirmandoDescarte={confirmandoDescarte}
          aoCancelar={tentarFechar}
          aoContinuarEditando={continuarEditando}
          aoDescartar={descartar}
        />
      }
    >
      <form id={FORM_ID} onSubmit={handleSaveRole} className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Nome do Cargo *
            </label>
            <input
              type="text"
              value={dados.name}
              onChange={(e) => setDados(prev => ({ ...prev, name: e.target.value }))}
              required
              disabled={cargo?.isSystem}
              className={`${inputClasse} disabled:opacity-50`}
              placeholder="Ex: Analista Financeiro"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Descrição
            </label>
            <input
              type="text"
              value={dados.description}
              onChange={(e) => setDados(prev => ({ ...prev, description: e.target.value }))}
              className={inputClasse}
              placeholder="Descrição das responsabilidades"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Board (Kanban Setorial)
            </label>
            <select
              value={dados.boardId}
              onChange={(e) => setDados(prev => ({ ...prev, boardId: e.target.value }))}
              className={inputClasse}
            >
              <option value="">Nenhum</option>
              {boards.map(board => (
                <option key={board.id} value={board.id}>{board.label}</option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
              Cargos vinculados a um board enxergam automaticamente o Kanban daquele departamento em "Board Setorial".
            </p>
          </div>
        </div>

        {/* Permissões */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">Permissões</span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300">
                {dados.permissions.length} / {ALL_PERMISSION_KEYS.length}
              </span>
            </div>
            <button
              type="button"
              onClick={toggleAllPermissions}
              className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 transition-all duration-150"
            >
              {dados.permissions.length === ALL_PERMISSION_KEYS.length ? '✕  Desmarcar todos' : '✓  Marcar todos'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {PERMISSOES_POR_GRUPO.map(([group, perms]) => {
              const style = GROUP_COLORS[group] || GROUP_COLORS['Administração'];
              const activeCount = perms.filter(p => dados.permissions.includes(p.key)).length;
              return (
                <div key={group} className="rounded-2xl bg-gray-50/80 dark:bg-gray-700/20 p-4 border border-gray-100 dark:border-gray-700/50">
                  <div className={`flex items-center justify-between mb-3 ${style.groupBg}`}>
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${style.dot}`} />
                      <h4 className={`text-xs font-bold uppercase tracking-wider ${style.groupHeader}`}>{group}</h4>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      activeCount > 0
                        ? `${style.activePill} ${style.activeText}`
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500'
                    }`}>
                      {activeCount}/{perms.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {perms.map(perm => {
                      const isActive = dados.permissions.includes(perm.key);
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          onClick={() => togglePermission(perm.key)}
                          title={perm.description}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all duration-150 select-none ${
                            isActive
                              ? `${style.activePill} ${style.activeText} shadow-sm`
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-gray-300 dark:hover:border-gray-500'
                          }`}
                        >
                          {isActive && <Check className="w-3 h-3 flex-shrink-0" />}
                          {perm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </form>
    </DrawerLateral>
  );
};

export default CargoFormDrawer;
