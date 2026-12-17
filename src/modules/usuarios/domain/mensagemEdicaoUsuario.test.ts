import { describe, expect, it } from 'vitest';
import { mensagemAposSalvarUsuario } from './mensagemEdicaoUsuario';

describe('mensagemAposSalvarUsuario', () => {
  it('retorna sucesso simples quando não houve aviso do RH, troca de e-mail nem pedidos movidos', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'AREA_TECNICA',
        departamentoRh: null,
      }),
    ).toEqual({
      tipo: 'success',
      titulo: 'Usuário atualizado com sucesso!',
    });
  });

  it('prioriza aviso de warning quando o usuário não tem colaborador vinculado no RH', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: true,
        ehProprioUsuario: true,
        novoEmail: 'novo@lab.com',
        departamento: 'TI',
        departamentoRh: { situacao: 'sem_colaborador', movidos: 0 },
      }),
    ).toEqual({
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas sem colaborador no RH',
      texto:
        'O departamento só passa a valer para quem autoriza os pagamentos e aprova as compras depois que o RH vincular este usuário a um colaborador.',
    });
  });

  it('retorna aviso de warning quando o departamento não existe ativo no RH', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'EXPEDICAO',
        departamentoRh: { situacao: 'sem_departamento', movidos: 0 },
      }),
    ).toEqual({
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas o departamento não existe no RH',
      texto:
        'Não há departamento "EXPEDICAO" ativo no RH; quem autoriza e aprova continua o do departamento anterior. Crie-o na aba Departamentos ou escolha outro.',
    });
  });

  it('avisa para refazer o login quando o usuário altera o próprio e-mail', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: true,
        ehProprioUsuario: true,
        novoEmail: 'eu.novo@lab.com',
        departamento: 'TI',
        departamentoRh: null,
      }),
    ).toEqual({
      tipo: 'success',
      titulo: 'Usuário atualizado! Você alterou o próprio e-mail — refaça o login com eu.novo@lab.com.',
    });
  });

  it('informa o novo login quando altera o e-mail de outro usuário', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: true,
        ehProprioUsuario: false,
        novoEmail: 'colega.novo@lab.com',
        departamento: 'TI',
        departamentoRh: { situacao: 'ok', movidos: 2 },
      }),
    ).toEqual({
      tipo: 'success',
      titulo: 'Usuário atualizado! O login agora é colega.novo@lab.com.',
    });
  });

  it('informa no singular quando 1 pedido de pagamento aguardando autorização foi movido', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'RH',
        departamentoRh: { situacao: 'ok', movidos: 1 },
      }),
    ).toEqual({
      tipo: 'success',
      titulo: 'Usuário atualizado com sucesso!',
      texto:
        'O pedido de pagamento que aguardava autorização foi para o gestor do novo departamento, que recebe um e-mail.',
    });
  });

  it('informa no plural quando vários pedidos de pagamento aguardando autorização foram movidos', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'RH',
        departamentoRh: { situacao: 'ok', movidos: 3 },
      }),
    ).toEqual({
      tipo: 'success',
      titulo: 'Usuário atualizado com sucesso!',
      texto:
        'Os 3 pedidos de pagamento que aguardavam autorização foram para o gestor do novo departamento, que recebe um e-mail.',
    });
  });

  it('sem gerir cargos, avisa que o departamento não mudou quando o usuário não tem colaborador no RH', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'TI',
        departamentoRh: { situacao: 'sem_colaborador', movidos: 0 },
        departamentoNaoGravado: true,
      }),
    ).toEqual({
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas o departamento não mudou',
      texto:
        'Este usuário não tem colaborador no RH. Vincule-o a um colaborador, ou peça a quem gerencia cargos para trocar o departamento.',
    });
  });

  it('sem gerir cargos, avisa que o departamento não mudou quando ele não existe ativo no RH', () => {
    expect(
      mensagemAposSalvarUsuario({
        emailAlterado: false,
        ehProprioUsuario: false,
        novoEmail: 'ana@lab.com',
        departamento: 'Compras',
        departamentoRh: { situacao: 'sem_departamento', movidos: 0 },
        departamentoNaoGravado: true,
      }),
    ).toEqual({
      tipo: 'warning',
      titulo: 'Usuário atualizado, mas o departamento não mudou',
      texto: 'Não há departamento "Compras" ativo no RH. Crie-o na aba Departamentos ou escolha outro.',
    });
  });
});
