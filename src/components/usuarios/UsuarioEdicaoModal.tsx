import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, DollarSign, Lock } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { UserProfile, Department, CustomRole } from '../../types';
import { DEPARTMENTS, getDepartmentLabel, ALL_PERMISSION_KEYS, hasPermission } from '../../utils/permissions';
import { mensagemDoErro } from '../../utils/mensagemDoErro';
import { cpfDaEdicao, formatCPF } from '../../utils/cpf';
import {
  ErroContaUsuario,
  mensagemAposSalvarUsuario,
  normalizarValorAlcada,
  useLoginAplis,
  useSalvarEdicaoUsuario,
  type AlcadaUsuario,
  type NivelAlcada,
} from '../../modules/usuarios';
import { ModalAmplo } from '../ui/ModalAmplo';
import { formularioAlterado } from './formularioAlterado';
import { RodapeFormularioModal } from './RodapeFormularioModal';
import { useFecharComDescarte } from './useFecharComDescarte';
import { GROUP_COLORS, type Notificar } from './tipos';

interface UsuarioEdicaoModalProps {
  usuario: UserProfile;
  limite: AlcadaUsuario | undefined;
  cargos: CustomRole[];
  niveis: NivelAlcada[];
  rotuloNivel: (nivel: string) => string;
  notificar: Notificar;
  aoFechar: () => void;
}

const FORM_ID = 'form-editar-usuario';

const OPCOES_TROCA_CPF = [
  {
    valor: 'mesma' as const,
    titulo: 'Corrigir o CPF da mesma pessoa',
    dica: 'O CPF estava digitado errado. O colaborador no RH passa a ter o CPF novo.',
  },
  {
    valor: 'outra' as const,
    titulo: 'Passar a conta para outra pessoa',
    dica: 'O colaborador atual é desvinculado e fica no RH com o histórico dele. O da nova pessoa é criado ou vinculado.',
  },
];

const inputClasse = 'w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 hover:border-gray-300 dark:hover:border-gray-500 bg-gray-50/50 dark:bg-gray-700/50 text-gray-800 dark:text-gray-100';

const UsuarioEdicaoModal: React.FC<UsuarioEdicaoModalProps> = ({
  usuario, limite, cargos, niveis, rotuloNivel, notificar, aoFechar,
}) => {
  const { userProfile } = useAuth();
  // Cargo só muda com canManageRoles (a mesma chave do banco); sem ela o seletor é só leitura.
  const podeGerirCargos = hasPermission(userProfile?.permissions || [], 'canManageRoles');
  const { showSuccess, showError, showWarning } = notificar;
  const salvarEdicaoMutation = useSalvarEdicaoUsuario();
  const isSubmitting = salvarEdicaoMutation.isPending;

  const [inicial] = useState(() => ({
    name: usuario.name,
    email: usuario.email,
    cpf: formatCPF(usuario.cpf ?? ''),
    customRoleId: usuario.customRoleId || '',
    department: usuario.department as Department,
    approvalLevel: limite?.approvalLevel || 'none',
    customMaxAmount: (limite?.customMaxAmount ?? '') as string | number,
    canApprove: limite?.canApprove || false,
  }));
  const [formData, setFormData] = useState(inicial);

  // Ao trocar o CPF de quem já tem um: corrigir a MESMA pessoa (o colaborador do RH acompanha) ou passar
  // a conta para OUTRA (o colaborador antigo é desvinculado e fica com o histórico dele). Sem padrão
  // de propósito: escolher errado entrega a ficha e os holerites de uma pessoa a outra.
  const [tipoTrocaCpf, setTipoTrocaCpf] = useState<'' | 'mesma' | 'outra'>('');

  // Login do apLIS (Situação de Guias): lido sob demanda pelo react-query e gravado pela RPC definir_login_aplis.
  const loginAplisQuery = useLoginAplis(usuario.id);
  const [loginAplis, setLoginAplis] = useState('');
  const [loginAplisOriginal, setLoginAplisOriginal] = useState('');
  const loginAplisAplicadoRef = useRef(false);

  useEffect(() => {
    // Resposta atrasada de outro usuário (ou depois de fechar o modal) é descartada
    // pela chave do hook e desmontagem, e o que já foi digitado não é sobrescrito.
    if (!loginAplisQuery.isSuccess || loginAplisQuery.isFetching) return;
    if (loginAplisAplicadoRef.current) return;
    loginAplisAplicadoRef.current = true;
    const login = loginAplisQuery.data ?? '';
    setLoginAplis((atual) => atual || login);
    setLoginAplisOriginal(login);
  }, [loginAplisQuery.isSuccess, loginAplisQuery.isFetching, loginAplisQuery.data]);

  const alterado = formularioAlterado(inicial, formData) || loginAplis !== loginAplisOriginal;
  const { confirmandoDescarte, tentarFechar, continuarEditando, descartar } = useFecharComDescarte(alterado, isSubmitting, aoFechar);

  const permissoesDoCargo = cargos.find(r => r.id === formData.customRoleId)?.permissions || [];

  // A escolha "mesma pessoa / outra pessoa" só aparece quando o CPF de quem já tem um está mudando para um válido.
  const cpfPrevia = cpfDaEdicao(formData.cpf, usuario.cpf ?? null);
  const trocandoCpfExistente = Boolean(usuario.cpf) && !('erro' in cpfPrevia) && cpfPrevia.mudou;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      // CPF validado antes de confirmar troca de e-mail ou gravar qualquer coisa.
      const cpfEditado = cpfDaEdicao(formData.cpf, usuario.cpf ?? null);
      if ('erro' in cpfEditado) {
        showError(cpfEditado.erro);
        return;
      }

      // Trocar um CPF por outro (não só preencher um vazio) exige dizer qual é a troca: corrigir a mesma
      // pessoa ou passar a conta para outra. A RPC não tem como adivinhar, e o erro entrega a ficha e os
      // holerites de uma pessoa a quem entra na conta.
      if (cpfEditado.mudou && usuario.cpf && !tipoTrocaCpf) {
        showError('Escolha o que é a troca de CPF: corrigir o CPF da mesma pessoa ou passar a conta para outra pessoa.');
        return;
      }
      const passaParaOutraPessoa = Boolean(usuario.cpf) && tipoTrocaCpf === 'outra';

      const novoEmail = formData.email.trim().toLowerCase();
      const emailAlterado = novoEmail !== usuario.email.trim().toLowerCase();

      // A confirmação vem antes de qualquer gravação: cancelar não deixa o CPF trocado pela metade.
      if (emailAlterado) {
        const confirmado = window.confirm(
          `Alterar o e-mail de login de ${usuario.email} para ${novoEmail}?\n\n` +
          'A troca vale imediatamente: o acesso pelo endereço antigo deixa de funcionar. A senha não muda.'
        );
        if (!confirmado) return;
      }

      const customAmount = normalizarValorAlcada(formData.customMaxAmount);

      const resultado = await salvarEdicaoMutation.mutateAsync({
        userId: usuario.id,
        nome: formData.name,
        nomeAtual: usuario.name || '',
        podeGerirCargos,
        email: formData.email,
        emailAtual: usuario.email,
        loginAplis,
        loginAplisOriginal,
        customRoleId: formData.customRoleId,
        departamento: formData.department,
        departamentoAtual: usuario.department,
        cpfEditado,
        cpfMesmaPessoa: !passaParaOutraPessoa,
        // Já gravado quando chega aqui: o aviso aparece mesmo que um passo seguinte falhe. As sessões
        // abertas foram encerradas, mas a senha segue a da pessoa anterior.
        aoPassarContaParaOutraPessoa: () => showWarning(
          'Conta passada para outra pessoa',
          'As sessões abertas foram encerradas, mas a SENHA continua a da pessoa anterior: redefina-a agora (a nova pessoa pode usar "Esqueci minha senha" com o e-mail da conta, ou troque o e-mail nesta mesma edição). O colaborador anterior continua no RH, sem conta. Pedidos, chamados, alçada e cargo ficam com a conta, e os acessos dela no apLIS e no LabPoints não mudam: confira.'
        ),
        alcada: {
          approvalLevel: formData.approvalLevel,
          customMaxAmount: customAmount,
          canApprove: formData.canApprove,
        },
      });

      const mensagem = mensagemAposSalvarUsuario({
        emailAlterado: resultado.emailAlterado,
        ehProprioUsuario: usuario.id === userProfile?.id,
        novoEmail: resultado.novoEmail,
        departamento: formData.department,
        departamentoRh: resultado.departamentoRh,
        departamentoNaoGravado: resultado.departamentoNaoGravado,
      });

      if (mensagem.tipo === 'warning') {
        showWarning(mensagem.titulo, mensagem.texto);
      } else {
        showSuccess(mensagem.titulo, mensagem.texto);
      }

      aoFechar();
    } catch (error) {
      if (error instanceof ErroContaUsuario) {
        showError(error.message);
        return;
      }
      console.error('Erro ao salvar usuário:', error);
      showError(mensagemDoErro(error, 'Erro ao salvar usuário. Tente novamente.'));
    }
  };

  return (
    <ModalAmplo
      titulo="Editar Usuário"
      subtitulo={usuario.email}
      aoFechar={tentarFechar}
      footer={
        <RodapeFormularioModal
          formId={FORM_ID}
          salvando={isSubmitting}
          textoSalvar="Atualizar"
          confirmandoDescarte={confirmandoDescarte}
          aoCancelar={tentarFechar}
          aoContinuarEditando={continuarEditando}
          aoDescartar={descartar}
        />
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 content-start">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Nome Completo *
          </label>
          <input
            type="text"
            value={formData.name}
            onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
            required
            className={inputClasse}
            placeholder="Nome do usuário"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Email *
          </label>
          <input
            type="email"
            value={formData.email}
            onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
            required
            className={inputClasse}
            placeholder="email@empresa.com"
          />
          <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
            Este é o e-mail de login. Alterá-lo vale imediatamente e derruba o acesso pelo endereço antigo; a senha não muda.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Login do apLIS
          </label>
          <input
            type="text"
            value={loginAplis}
            onChange={(e) => setLoginAplis(e.target.value)}
            autoComplete="off"
            className={inputClasse}
            placeholder="ex.: maria.silva"
          />
          <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
            Liga quem admitiu a guia no apLIS a este usuário (tarefas de devolução). Deixe vazio se a pessoa não usa o apLIS.
          </p>
        </div>

        <div>
          <label htmlFor="editar-usuario-cpf" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            CPF
          </label>
          <input
            id="editar-usuario-cpf"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={formData.cpf}
            onChange={(e) => setFormData(prev => ({ ...prev, cpf: formatCPF(e.target.value) }))}
            className={`${inputClasse} tabular-nums`}
            placeholder="000.000.000-00"
          />
          <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
            Liga a conta ao colaborador do RH. Contas de setor podem ficar sem CPF.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Departamento *
          </label>
          <select
            value={formData.department}
            onChange={(e) => setFormData(prev => ({ ...prev, department: e.target.value as Department }))}
            required
            className={`${inputClasse} cursor-pointer`}
          >
            {DEPARTMENTS.map(dept => (
              <option key={dept} value={dept}>{getDepartmentLabel(dept)}</option>
            ))}
          </select>
        </div>

        {/* Só aparece quando o CPF de quem já tem um está sendo trocado: a RPC exige saber qual é a troca. */}
        {trocandoCpfExistente && (
          <div className="md:col-span-2 lg:col-span-3">
            <span id="tipo-troca-cpf-rotulo" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              O que é esta troca de CPF? *
            </span>
            <div role="radiogroup" aria-labelledby="tipo-troca-cpf-rotulo" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {OPCOES_TROCA_CPF.map(opcao => {
                const selecionada = tipoTrocaCpf === opcao.valor;
                return (
                  <button
                    key={opcao.valor}
                    type="button"
                    role="radio"
                    aria-checked={selecionada}
                    onClick={() => setTipoTrocaCpf(opcao.valor)}
                    className={`relative text-left rounded-xl border-2 p-3 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                      selecionada
                        ? 'border-blue-500 dark:border-blue-400 bg-blue-50 dark:bg-blue-900/20 shadow-md shadow-blue-500/10'
                        : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700/30 hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-sm font-semibold leading-tight ${
                        selecionada ? 'text-blue-700 dark:text-blue-300' : 'text-gray-800 dark:text-gray-200'
                      }`}>{opcao.titulo}</span>
                      {selecionada && (
                        <span className="flex-shrink-0 w-4 h-4 rounded-full bg-blue-500 dark:bg-blue-400 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{opcao.dica}</p>
                  </button>
                );
              })}
            </div>

            {tipoTrocaCpf === 'outra' && (
              <div role="note" className="mt-3 flex items-start gap-2.5 rounded-xl border border-yellow-200 dark:border-yellow-500/30 bg-yellow-50 dark:bg-yellow-500/10 px-3.5 py-3 text-xs text-yellow-800 dark:text-yellow-200">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-px text-yellow-600 dark:text-yellow-400" />
                <p>
                  As sessões abertas da conta são encerradas, mas a <strong className="font-semibold">senha continua a mesma</strong>: redefina-a depois, senão quem usava a conta ainda entra e vê os dados do novo colaborador.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="md:col-span-2 lg:col-span-3">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Cargo *
          </label>
          {!podeGerirCargos && (
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              Só quem gerencia cargos troca o cargo de um usuário.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {cargos.map(role => {
              const isSelected = formData.customRoleId === role.id;
              const coveragePct = Math.round((role.permissions.length / ALL_PERMISSION_KEYS.length) * 100);
              const activeGroups = [...new Set(ALL_PERMISSION_KEYS.filter(p => role.permissions.includes(p.key)).map(p => p.group))];
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => podeGerirCargos && setFormData(prev => ({ ...prev, customRoleId: role.id }))}
                  disabled={!podeGerirCargos && !isSelected}
                  className={`relative group text-left rounded-xl border-2 p-3 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'border-blue-500 dark:border-blue-400 bg-blue-50 dark:bg-blue-900/20 shadow-md shadow-blue-500/10'
                      : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700/30 hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-sm'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className={`text-sm font-semibold leading-tight ${
                      isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-gray-800 dark:text-gray-200'
                    }`}>{role.name}</span>
                    {isSelected && (
                      <span className="flex-shrink-0 w-4 h-4 rounded-full bg-blue-500 dark:bg-blue-400 flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 text-white" />
                      </span>
                    )}
                    {role.isSystem && !isSelected && (
                      <Lock className="flex-shrink-0 w-3 h-3 text-gray-400 dark:text-gray-500" />
                    )}
                  </div>
                  <div className="flex gap-1 flex-wrap mb-2">
                    {activeGroups.map(g => (
                      <span key={g} className={`w-2 h-2 rounded-full ${GROUP_COLORS[g]?.dot || 'bg-gray-400'}`} title={g} />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                      <div
                        className={`h-1 rounded-full transition-all duration-300 ${
                          isSelected ? 'bg-gradient-to-r from-blue-400 to-indigo-400' : 'bg-gradient-to-r from-gray-300 to-gray-400 dark:from-gray-500 dark:to-gray-600'
                        }`}
                        style={{ width: `${coveragePct}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums whitespace-nowrap">{coveragePct}%</span>
                  </div>
                </button>
              );
            })}
          </div>
          {cargos.length === 0 && (
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">Nenhum cargo cadastrado. Crie cargos na aba "Cargos e Permissões".</p>
          )}
        </div>

        {/* Alçada de aprovação */}
        {hasPermission(permissoesDoCargo, 'canApproveRequests') && (
          <>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                <DollarSign className="w-4 h-4 inline mr-1" />
                Alçada de Aprovação
              </label>
              <select
                value={formData.approvalLevel}
                onChange={(e) => setFormData(prev => ({ ...prev, approvalLevel: e.target.value, customMaxAmount: '' }))}
                className={`${inputClasse} cursor-pointer`}
              >
                {niveis.map(level => (
                  <option key={level.level} value={level.level}>
                    {rotuloNivel(level.level)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Valor padrão do nível: R$ {(niveis.find(l => l.level === formData.approvalLevel)?.maxAmount || 0).toLocaleString('pt-BR')}
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Valor Personalizado (opcional)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400">R$</span>
                <input
                  type="number"
                  value={formData.customMaxAmount}
                  onChange={(e) => setFormData(prev => ({ ...prev, customMaxAmount: e.target.value }))}
                  min="0"
                  step="100"
                  className={`${inputClasse} pl-10`}
                  placeholder="Deixe vazio para usar valor do nível"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Defina um valor específico para este usuário (sobrescreve o valor do nível)
              </p>
            </div>

            <div className="flex items-center">
              <label className="flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.canApprove}
                  onChange={(e) => setFormData(prev => ({ ...prev, canApprove: e.target.checked }))}
                  className="w-5 h-5 rounded border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
                />
                <span className="ml-3 text-sm font-medium text-gray-700 dark:text-gray-300">
                  Pode aprovar cotações
                </span>
              </label>
            </div>
          </>
        )}

        <div className="md:col-span-2 lg:col-span-3">
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/30 dark:to-indigo-900/30 p-4 rounded-xl border border-blue-100 dark:border-blue-800">
            <h4 className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">Permissões do Cargo Selecionado:</h4>
            <div className="text-xs text-blue-700 dark:text-blue-300">
              {formData.customRoleId ? (
                <div className="flex flex-wrap gap-1.5">
                  {permissoesDoCargo.map(perm => {
                    const info = ALL_PERMISSION_KEYS.find(p => p.key === perm);
                    return (
                      <span key={perm} className="px-2 py-0.5 bg-blue-100 dark:bg-blue-800/50 rounded-md">
                        {info?.label || perm}
                      </span>
                    );
                  })}
                  {permissoesDoCargo.length === 0 && (
                    <p className="text-gray-500">Nenhuma permissão atribuída a este cargo.</p>
                  )}
                </div>
              ) : (
                <p className="text-gray-500">Selecione um cargo para ver as permissões.</p>
              )}
              {formData.canApprove && formData.approvalLevel !== 'none' && (
                <p className="text-green-700 dark:text-green-300 font-medium mt-2">
                  • Alçada de aprovação: {formData.customMaxAmount
                    ? `R$ ${parseFloat(String(formData.customMaxAmount)).toLocaleString('pt-BR')} (personalizado)`
                    : rotuloNivel(formData.approvalLevel)
                  }
                </p>
              )}
            </div>
          </div>
        </div>
      </form>
    </ModalAmplo>
  );
};

export default UsuarioEdicaoModal;
