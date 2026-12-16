import { useCallback, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import type { Quotation } from '../types';
import {
  buildEmailFailureWarning,
  buildManagerApprovalNotification,
  buildManagerRejectionNotification,
  buildQuotationApprovalNotifications,
  emailSendFailureReason,
  type ApproverWithEmail,
  type EmailNotificationRequest,
  type ManagerRejection,
} from '../notifications';
import { getQuotationAmount } from '../utils/getQuotationAmount';

// Avisos por email das etapas de aprovação. Composto por useQuotationApproval.
export const useQuotationNotifications = () => {
  // Aviso de email que não saiu (falha no envio ou destinatário sem email).
  // Separado de `error`: a mudança que originou o email já foi gravada.
  const [emailWarning, setEmailWarning] = useState<string | null>(null);
  const dismissEmailWarning = useCallback(() => setEmailWarning(null), []);

  // Dispara os emails pelo endpoint genérico sem segurar quem chamou: o envio
  // é melhor esforço e nunca bloqueia nem reverte a mudança que o originou.
  // A resposta é conferida em segundo plano — uma falha (SMTP, template, rede)
  // vira o aviso `emailWarning` em vez de sumir.
  const sendEmailNotifications = useCallback((notifications: EmailNotificationRequest[], context: string): void => {
    for (const notification of notifications) {
      void (async () => {
        let reason: string | null;
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const response = await fetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
            body: JSON.stringify(notification),
          });
          const body: unknown = await response.json().catch(() => null);
          reason = emailSendFailureReason(response.status, body);
        } catch (err) {
          console.warn(`Error sending ${context}:`, err);
          reason = 'falha de conexão';
        }

        if (reason) {
          console.error(`Error sending ${context} to ${notification.to}:`, reason);
          setEmailWarning(buildEmailFailureWarning(notification.to, reason));
        }
      })();
    }
  }, []);

  // Busca o email do destinatário, monta a notificação e dispara. Melhor
  // esforço: qualquer falha só é logada — nunca desfaz a mudança que originou
  // o aviso. Builder que devolve null (usuário sem email) não envia nada.
  const notifyUser = useCallback(async (
    userId: string,
    build: (recipient: ApproverWithEmail) => EmailNotificationRequest | null,
    context: string,
  ): Promise<void> => {
    try {
      const { data: profile, error: profileError } = await supabase
        .from('user_profiles')
        .select('email')
        .eq('id', userId)
        .maybeSingle();

      if (profileError || !profile) {
        console.error(`Error fetching recipient for ${context}:`, profileError);
        setEmailWarning('O email de aviso não foi enviado: não foi possível carregar o destinatário. Avise a pessoa por outro meio.');
        return;
      }

      const notification = build({ user_email: profile.email });
      if (notification) {
        sendEmailNotifications([notification], context);
      } else {
        setEmailWarning('O email de aviso não foi enviado: o destinatário não tem email cadastrado. Avise a pessoa por outro meio.');
      }
    } catch (notifyErr) {
      console.error(`Error sending ${context}:`, notifyErr);
      setEmailWarning('O email de aviso não foi enviado por um erro inesperado. Avise a pessoa por outro meio.');
    }
  }, [sendEmailNotifications]);

  // Avisa por email o gestor do pedido de que a cotação entrou na etapa dele
  // (envio para aprovação ou troca de gestor). Melhor esforço, como o de alçada.
  const notifyRequesterManager = useCallback((quotation: Quotation, managerId: string): Promise<void> => (
    notifyUser(
      managerId,
      (manager) => buildManagerApprovalNotification(quotation, manager),
      'quotation manager approval notification',
    )
  ), [notifyUser]);

  // Avisa por email o comprador (quem criou a cotação) de que o gestor do
  // pedido rejeitou e a cotação voltou para "Em análise".
  const notifyBuyerOfManagerRejection = useCallback((quotation: Quotation, rejection: ManagerRejection): Promise<void> => (
    notifyUser(
      quotation.createdBy,
      (buyer) => buildManagerRejectionNotification(quotation, buyer, rejection),
      'quotation manager rejection notification',
    )
  ), [notifyUser]);

  // Notifica por email todo gestor com alçada suficiente para o valor da
  // cotação — disparado quando a cotação entra na etapa de alçada. Melhor
  // esforço: uma falha aqui nunca reverte a mudança de status.
  const notifyAlcadaApprovers = useCallback(async (quotation: Quotation): Promise<void> => {
    try {
      const amount = getQuotationAmount(quotation);
      const { data: approvers, error: approversError } = await supabase
        .from('user_approval_limits_with_details')
        .select('user_email')
        .eq('can_approve', true)
        .gte('effective_max_amount', amount);

      if (approversError) {
        console.error('Error fetching approvers for quotation approval notification:', approversError);
        setEmailWarning('Os emails para os aprovadores por alçada não foram enviados: não foi possível carregar os aprovadores.');
        return;
      }

      const notifications = buildQuotationApprovalNotifications(quotation, approvers || []);
      if (notifications.length === 0) {
        setEmailWarning('Nenhum aprovador com alçada para este valor tem email cadastrado — ninguém foi avisado por email.');
        return;
      }
      sendEmailNotifications(notifications, 'quotation approval notification');
    } catch (notifyErr) {
      console.error('Error notifying approvers of quotation awaiting approval:', notifyErr);
      setEmailWarning('Os emails para os aprovadores por alçada não foram enviados por um erro inesperado.');
    }
  }, [sendEmailNotifications]);

  return {
    emailWarning,
    dismissEmailWarning,
    notifyRequesterManager,
    notifyBuyerOfManagerRejection,
    notifyAlcadaApprovers,
  };
};
