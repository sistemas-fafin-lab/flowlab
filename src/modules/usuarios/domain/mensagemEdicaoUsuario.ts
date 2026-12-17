import type { SituacaoDepartamentoUsuario } from '../../rh/departamentoDoRh';

export interface ResultadoDepartamentoRh {
  situacao: SituacaoDepartamentoUsuario;
  movidos: number;
}

export interface EntradaMensagemEdicaoUsuario {
  emailAlterado: boolean;
  ehProprioUsuario: boolean;
  novoEmail: string;
  departamento: string;
  departamentoRh: ResultadoDepartamentoRh | null;
  /**
   * Quem não gerencia cargos só muda o departamento pelo colaborador do RH: se o RH não
   * levou a troca (sem colaborador ou sem o departamento), a conta ficou como estava.
   */
  departamentoNaoGravado?: boolean;
}

export interface MensagemAposSalvarUsuario {
  tipo: 'success' | 'warning';
  titulo: string;
  texto?: string;
}

export function mensagemAposSalvarUsuario(
  entrada: EntradaMensagemEdicaoUsuario,
): MensagemAposSalvarUsuario {
  if (entrada.departamentoNaoGravado) {
    return {
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas o departamento não mudou',
      texto:
        entrada.departamentoRh?.situacao === 'sem_departamento'
          ? `Não há departamento "${entrada.departamento}" ativo no RH. Crie-o na aba Departamentos ou escolha outro.`
          : 'Este usuário não tem colaborador no RH. Vincule-o a um colaborador, ou peça a quem gerencia cargos para trocar o departamento.',
    };
  }

  if (entrada.departamentoRh?.situacao === 'sem_colaborador') {
    return {
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas sem colaborador no RH',
      texto:
        'O departamento só passa a valer para quem autoriza os pagamentos e aprova as compras depois que o RH vincular este usuário a um colaborador.',
    };
  }

  if (entrada.departamentoRh?.situacao === 'sem_departamento') {
    return {
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas o departamento não existe no RH',
      texto: `Não há departamento "${entrada.departamento}" ativo no RH; quem autoriza e aprova continua o do departamento anterior. Crie-o na aba Departamentos ou escolha outro.`,
    };
  }

  if (entrada.emailAlterado && entrada.ehProprioUsuario) {
    return {
      tipo: 'success',
      titulo: `Usuário atualizado! Você alterou o próprio e-mail — refaça o login com ${entrada.novoEmail}.`,
    };
  }

  if (entrada.emailAlterado) {
    return {
      tipo: 'success',
      titulo: `Usuário atualizado! O login agora é ${entrada.novoEmail}.`,
    };
  }

  const movidos = entrada.departamentoRh?.situacao === 'ok' ? entrada.departamentoRh.movidos : 0;
  if (movidos > 0) {
    const texto = `${
      movidos === 1
        ? 'O pedido de pagamento que aguardava autorização foi'
        : `Os ${movidos} pedidos de pagamento que aguardavam autorização foram`
    } para o gestor do novo departamento, que recebe um e-mail.`;
    return {
      tipo: 'success',
      titulo: 'Usuário atualizado com sucesso!',
      texto,
    };
  }

  return {
    tipo: 'success',
    titulo: 'Usuário atualizado com sucesso!',
  };
}
