import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, DollarSign, Lock } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { UserProfile, Department, CustomRole } from '../../types';
import { DEPARTMENTS, getDepartmentLabel, ALL_PERMISSION_KEYS, hasPermission } from '../../utils/permissions';
import { definirDepartamentoDoUsuario } from '../../modules/rh/departamentoDoRh';
import { cpfDaEdicao, formatCPF } from '../../utils/cpf';
import { ModalAmplo } from '../ui/ModalAmplo';
import { formularioAlterado } from './formularioAlterado';
import { RodapeFormularioModal } from './RodapeFormularioModal';
import { useFecharComDescarte } from './useFecharComDescarte';
import { GROUP_COLORS, type ApprovalLevelConfig, type Notificar, type UserApprovalLimit } from './tipos';

interface UsuarioEdicaoModalProps {
  usuario: UserProfile;
  limite: UserApprovalLimit | undefined;
  cargos: CustomRole[];
  niveis: ApprovalLevelConfig[];
  rotuloNivel: (nivel: string) => string;
  notificar: Notificar;
  aoFechar: () => void;
  /** Recarrega usuários e alçadas depois de salvar; o modal fecha em seguida. */
  aoSalvar: () => Promise<void>;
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
  usuario, limite, cargos, niveis, rotuloNivel, notificar, aoFechar, aoSalvar,
}) => {
  const { userProfile } = useAuth();
  const { showSuccess, showError, showWarning } = notificar;

  const [inicial] = useState(() => ({
    name: usuario.name,
    email: usuario.email,
    cpf: formatCPF(usuario.cpf ?? ''),
    customRoleId: usuario.customRoleId || '',
    department: usuario.department as Department,
    approvalLevel: limite?.approvalLevel || 'none',
    customMaxAmount: (limite?.customMaxAmount || '') as string | number,
    canApprove: limite?.canApprove || false,
  }));
  const [formData, setFormData] = useState(inicial);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Ao trocar o CPF de quem já tem um: corrigir a MESMA pessoa (o colaborador do RH acompanha) ou passar
  // a conta para OUTRA (o colaborador antigo é desvinculado e fica com o histórico dele). Sem padrão
  // de propósito: escolher errado entrega a ficha e os holerites de uma pessoa a outra.
  const [tipoTrocaCpf, setTipoTrocaCpf] = useState<'' | 'mesma' | 'outra'>('');

  // Login do apLIS (Situação de Guias): lido e gravado à parte, pela RPC definir_login_aplis.
  const [loginAplis, setLoginAplis] = useState('');
  const [loginAplisOriginal, setLoginAplisOriginal] = useState('');

  useEffect(() => {
    let ativo = true;
    void supabase
      .from('user_profiles')
      .select('login_aplis')
      .eq('id', usuario.id)
      .maybeSingle()
      .then(({ data }) => {
        // Resposta depois de fechar o modal é descartada, e o que já foi digitado não é sobrescrito.
        if (!ativo) return;
        const login = (data as { login_aplis?: string | null } | null)?.login_aplis ?? '';
        setLoginAplis((atual) => atual || login);
        setLoginAplisOriginal(login);
      });
    return () => { ativo = false; };
  }, [usuario.id]);

  const alterado = formularioAlterado(inicial, formData) || loginAplis !== loginAplisOriginal;
  const { confirmandoDescarte, tentarFechar, continuarEditando, descartar } = useFecharComDescarte(alterado, isSubmitting, aoFechar);

  const permissoesDoCargo = cargos.find(r => r.id === formData.customRoleId)?.permissions || [];

  // A escolha "mesma pessoa / outra pessoa" só aparece quando o CPF de quem já tem um está mudando para um válido.
  const cpfPrevia = cpfDaEdicao(formData.cpf, usuario.cpf ?? null);
  const trocandoCpfExistente = Boolean(usuario.cpf) && !('erro' in cpfPrevia) && cpfPrevia.mudou;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      // CPF validado antes de gravar qualquer coisa.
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

      // O CPF vive na conta (user_profiles) e no colaborador do RH; é o que liga os dois. Um UPDATE
      // direto em user_profiles.cpf é recusado pelo banco para quem já tem colaborador
      // (user_profiles_cpf_igual_ao_do_rh), então a troca passa pela RPC. "Mesma pessoa" muda conta e
      // colaborador no mesmo commit; "outra pessoa" desvincula o colaborador antigo, encerra as sessões
      // da conta e o sync cria o novo. Vem antes do e-mail: é a que mais recusa (CPF de outra pessoa), e a
      // troca de e-mail derruba o acesso antigo na hora.
      if (cpfEditado.mudou) {
        const { error: cpfError } = await supabase.rpc('usuario_trocar_cpf', {
          p_user_id: usuario.id,
          p_cpf: cpfEditado.cpf,
          p_mesma_pessoa: !passaParaOutraPessoa,
          // Vai junto: se a conta fica sem colaborador, o sync cria o novo logo após o CPF, com o nome da conta.
          p_nome: formData.name,
        });

        if (cpfError) {
          // As mensagens do RAISE EXCEPTION já são escritas para o usuário final.
          const recusadoPeloBanco = ['42501', '22023', '23514', 'P0002'].includes(cpfError.code);
          if (!recusadoPeloBanco) console.error('Erro ao alterar o CPF:', cpfError);
          showError(recusadoPeloBanco ? cpfError.message : 'Erro ao alterar o CPF. Tente novamente.');
          return;
        }

        if (passaParaOutraPessoa) {
          // Já gravado: aparece mesmo que um passo seguinte falhe. As sessões abertas foram encerradas, mas a
          // senha segue sendo a da pessoa anterior, que ainda entraria e leria os dados do colaborador novo.
          showWarning(
            'Conta passada para outra pessoa',
            'As sessões abertas foram encerradas, mas a SENHA continua a da pessoa anterior: redefina-a agora (a nova pessoa pode usar "Esqueci minha senha" com o e-mail da conta, ou troque o e-mail nesta mesma edição). O colaborador anterior continua no RH, sem conta. Pedidos, chamados, alçada e cargo ficam com a conta, e os acessos dela no apLIS e no LabPoints não mudam: confira.'
          );
        }
      }

      // O e-mail vive em auth.users (login) e em user_profiles (exibição e
      // destino das notificações). A RPC troca os dois no mesmo commit — vale na
      // hora, sem e-mail de confirmação. Precisa vir antes do update abaixo, que
      // falharia deixando o login já apontando para o endereço novo.
      if (emailAlterado) {
        const { error: emailError } = await supabase.rpc('change_user_email', {
          p_user_id: usuario.id,
          p_new_email: novoEmail,
        });

        // As mensagens do RAISE EXCEPTION já são escritas para o usuário final.
        if (emailError) {
          showError(emailError.message || 'Erro ao alterar o e-mail.');
          return;
        }

        // Avisa no endereço novo — sem isso a pessoa só descobre a troca quando o
        // login falha. Best-effort: a troca já está commitada, uma falha de SMTP
        // não pode derrubar a operação.
        void supabase.auth.getSession().then(({ data: { session } }) => fetch('/api/notifications/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
          body: JSON.stringify({
            to: novoEmail,
            templateSlug: 'user_email_changed',
            variables: {
              name: formData.name,
              old_email: usuario.email,
              new_email: novoEmail,
            },
          }),
        })).catch((err) => console.warn('[UserManagement] Aviso de troca de e-mail não enviado:', err));
      }

      // Login do apLIS antes do resto: uma recusa (login em uso, formato) não deixa a edição salva pela metade.
      const novoLoginAplis = loginAplis.trim().toLowerCase();
      if (novoLoginAplis !== loginAplisOriginal.trim().toLowerCase()) {
        const { error: loginError } = await supabase.rpc('definir_login_aplis', {
          p_user_id: usuario.id,
          p_login: novoLoginAplis || null,
        });
        // As mensagens do RAISE já são escritas para o usuário final.
        if (loginError) {
          showError(loginError.message || 'Erro ao salvar o login do apLIS.');
          return;
        }
      }

      // O departamento só vai quando foi mudado na tela: ao ganhar colaborador (troca de CPF acima), o
      // departamento do RH passa para a conta pelo trigger colaboradores_seguir_departamento, e regravar
      // o valor antigo do formulário desfaria isso. Quando muda, definirDepartamentoDoUsuario (abaixo)
      // leva a troca para o colaborador.
      const { error } = await supabase
        .from('user_profiles')
        .update({
          name: formData.name,
          custom_role_id: formData.customRoleId || null,
          ...(formData.department !== usuario.department ? { department: formData.department } : {}),
          updated_at: new Date().toISOString()
        })
        .eq('id', usuario.id);

      if (error) throw error;

      // custom_max_amount é opcional: sem ele, vale o valor padrão do nível.
      const customAmount = formData.customMaxAmount
        ? parseFloat(String(formData.customMaxAmount))
        : null;

      const { error: approvalError } = await supabase
        .from('user_approval_limits')
        .upsert({
          user_id: usuario.id,
          approval_level: formData.approvalLevel,
          custom_max_amount: customAmount,
          can_approve: formData.canApprove,
          updated_at: new Date().toISOString()
        }, {
          onConflict: 'user_id'
        });

      if (approvalError) {
        // Não derruba a edição inteira, só registra.
        console.error('Erro ao salvar alçada:', approvalError);
      }

      // O departamento que vale (quem autoriza os pagamentos, quem aprova as SCs) é o do RH:
      // a troca vai para o colaborador do usuário (usuario_definir_departamento).
      let avisoDepartamento: { titulo: string; texto: string } | null = null;
      let pedidosMovidos: string | undefined;
      if (formData.department !== usuario.department) {
        const { situacao, movidos } = await definirDepartamentoDoUsuario(usuario.id, formData.department);
        if (situacao === 'sem_colaborador') {
          avisoDepartamento = {
            titulo: 'Usuário atualizado, mas sem colaborador no RH',
            texto: 'O departamento só passa a valer para quem autoriza os pagamentos e aprova as compras depois que o RH vincular este usuário a um colaborador.',
          };
        } else if (situacao === 'sem_departamento') {
          avisoDepartamento = {
            titulo: 'Usuário atualizado, mas o departamento não existe no RH',
            texto: `Não há departamento "${formData.department}" ativo no RH; quem autoriza e aprova continua o do departamento anterior. Crie-o na aba Departamentos ou escolha outro.`,
          };
        } else if (movidos > 0) {
          pedidosMovidos = `${movidos === 1 ? 'O pedido de pagamento que aguardava autorização foi' : `Os ${movidos} pedidos de pagamento que aguardavam autorização foram`} para o gestor do novo departamento, que recebe um e-mail.`;
        }
      }

      if (avisoDepartamento) {
        showWarning(avisoDepartamento.titulo, avisoDepartamento.texto);
      } else if (emailAlterado && usuario.id === userProfile?.id) {
        // A sessão atual continua válida (o UUID não mudou), mas o e-mail no JWT
        // em memória é o antigo até o próximo refresh.
        showSuccess(`Usuário atualizado! Você alterou o próprio e-mail — refaça o login com ${novoEmail}.`);
      } else if (emailAlterado) {
        showSuccess(`Usuário atualizado! O login agora é ${novoEmail}.`);
      } else {
        showSuccess('Usuário atualizado com sucesso!', pedidosMovidos);
      }

      await aoSalvar();
      aoFechar();
    } catch (error) {
      console.error('Erro ao salvar usuário:', error);
      showError('Erro ao salvar usuário. Tente novamente.');
    } finally {
      setIsSubmitting(false);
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {cargos.map(role => {
              const isSelected = formData.customRoleId === role.id;
              const coveragePct = Math.round((role.permissions.length / ALL_PERMISSION_KEYS.length) * 100);
              const activeGroups = [...new Set(ALL_PERMISSION_KEYS.filter(p => role.permissions.includes(p.key)).map(p => p.group))];
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, customRoleId: role.id }))}
                  className={`relative group text-left rounded-xl border-2 p-3 transition-all duration-150 ${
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
