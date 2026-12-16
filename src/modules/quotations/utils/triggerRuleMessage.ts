// Recusa de um trigger de quotations (RAISE EXCEPTION, P0001): a mensagem já é
// para o usuário — quotation_enforce_requester_manager (gestor travado pela
// origem / comprador como gestor) e quotation_guard_info_edit (status,
// permissão, validação das informações).
export const triggerRuleMessage = (error: { code?: string; message: string }): string | null =>
  error.code === 'P0001' ? error.message : null;
