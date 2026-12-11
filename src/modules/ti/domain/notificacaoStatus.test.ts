import { describe, expect, it } from 'vitest';
import {
  COOLDOWN_EMAIL_STATUS_MS,
  montarAvisoStatusChamado,
  podeEnviarEmailStatus,
} from './notificacaoStatus';

describe('podeEnviarEmailStatus', () => {
  const agora = Date.parse('2026-12-11T12:00:00Z');

  it('permite envio quando nunca foi enviado e-mail de status', () => {
    expect(podeEnviarEmailStatus(null, agora)).toBe(true);
    expect(podeEnviarEmailStatus(undefined, agora)).toBe(true);
  });

  it('bloqueia dentro do cooldown de 5 minutos e libera exatamente ao completar 5 minutos', () => {
    const haQuatroMin = new Date(agora - (COOLDOWN_EMAIL_STATUS_MS - 1)).toISOString();
    const haCincoMin = new Date(agora - COOLDOWN_EMAIL_STATUS_MS).toISOString();

    expect(podeEnviarEmailStatus(haQuatroMin, agora)).toBe(false);
    expect(podeEnviarEmailStatus(haCincoMin, agora)).toBe(true);
  });
});

describe('montarAvisoStatusChamado', () => {
  const agora = Date.parse('2026-12-11T12:00:00Z');

  it('monta notificação e e-mail it_ticket_resolved para chamado resolvido sem texto de resolução', () => {
    const aviso = montarAvisoStatusChamado({
      chamadoId: 'req-42',
      codigo: 'TI-042',
      titulo: 'Ajustar relatório',
      solicitanteId: 'usr-9',
      solicitanteNome: 'Carla',
      solicitanteEmail: 'carla@lab.com',
      novoStatus: 'resolved',
      lastStatusEmailAt: null,
      agoraMs: agora,
    });

    expect(aviso.userId).toBe('usr-9');
    expect(aviso.title).toBe('Chamado de TI resolvido');
    expect(aviso.content).toBe('O chamado TI-042 foi concluído e marcado como resolvido.');
    expect(aviso.type).toBe('success');
    expect(aviso.module).toBe('IT');
    expect(aviso.sendEmail).toBe(true);
    expect(aviso.emailData?.to).toBe('carla@lab.com');
    expect(aviso.emailData?.templateSlug).toBe('it_ticket_resolved');
    expect(aviso.emailData?.variables).toMatchObject({
      user_name: 'Carla',
      ticket_code: 'TI-042',
      ticket_title: 'Ajustar relatório',
      status_label: 'Resolvido',
    });
    expect(aviso.emailData?.variables.action_url).toContain('open=req-42');
    expect(aviso.emailData?.variables).not.toHaveProperty('resolution_block');
  });

  it('trunca resolução longa no conteúdo in-app e inclui resolution_block HTML no e-mail', () => {
    const resolucaoLonga = `${'A'.repeat(145)} fim`;
    const aviso = montarAvisoStatusChamado({
      chamadoId: 'req-43',
      codigo: 'TI-043',
      titulo: 'Impressora travada',
      solicitanteId: 'usr-10',
      solicitanteNome: null,
      solicitanteEmail: 'joao@lab.com',
      novoStatus: 'resolved',
      lastStatusEmailAt: null,
      resolucao: resolucaoLonga,
      qtdAnexosResolucao: 2,
      agoraMs: agora,
    });

    expect(aviso.content).toBe(`O chamado TI-043 foi resolvido: ${'A'.repeat(140)}…`);
    expect(aviso.sendEmail).toBe(true);
    expect(aviso.emailData?.variables.user_name).toBe('Usuário');
    expect(aviso.emailData?.variables.resolution_block).toContain('2 anexos disponíveis');
  });

  it('suprime o e-mail dentro do cooldown ou quando falta e-mail do solicitante', () => {
    const emCooldown = montarAvisoStatusChamado({
      chamadoId: 'req-44',
      codigo: 'TI-044',
      titulo: 'Teste',
      solicitanteId: 'usr-11',
      solicitanteEmail: 'ana@lab.com',
      novoStatus: 'resolved',
      lastStatusEmailAt: new Date(agora - 60_000).toISOString(),
      agoraMs: agora,
    });
    expect(emCooldown.sendEmail).toBe(false);
    expect(emCooldown.emailData).toBeUndefined();

    const semEmail = montarAvisoStatusChamado({
      chamadoId: 'req-44',
      codigo: 'TI-044',
      titulo: 'Teste',
      solicitanteId: 'usr-11',
      solicitanteEmail: null,
      novoStatus: 'resolved',
      lastStatusEmailAt: null,
      agoraMs: agora,
    });
    expect(semEmail.sendEmail).toBe(false);
    expect(semEmail.emailData).toBeUndefined();
  });

  it('gera aviso in-app sem e-mail para outros status (Em Andamento e Cancelado)', () => {
    const emAndamento = montarAvisoStatusChamado({
      chamadoId: 'req-45',
      codigo: 'TI-045',
      titulo: 'Rede lenta',
      solicitanteId: 'usr-12',
      solicitanteEmail: 'pedro@lab.com',
      novoStatus: 'in_progress',
      agoraMs: agora,
    });
    expect(emAndamento.title).toBe('Status do chamado atualizado');
    expect(emAndamento.content).toBe('O status do chamado TI-045 mudou para Em Andamento.');
    expect(emAndamento.type).toBe('info');
    expect(emAndamento.sendEmail).toBe(false);
    expect(emAndamento.emailData).toBeUndefined();

    const cancelado = montarAvisoStatusChamado({
      chamadoId: 'req-46',
      codigo: 'TI-046',
      titulo: 'Duplicado',
      solicitanteId: 'usr-12',
      solicitanteEmail: 'pedro@lab.com',
      novoStatus: 'cancelled',
      agoraMs: agora,
    });
    expect(cancelado.type).toBe('warning');
    expect(cancelado.content).toBe('O status do chamado TI-046 mudou para Cancelado.');
    expect(cancelado.sendEmail).toBe(false);
  });
});
