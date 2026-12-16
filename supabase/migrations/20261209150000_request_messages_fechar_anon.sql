-- ============================================================================
-- Chat das Solicitações (request_messages): fecha o acesso sem login.
--
-- Achado em 09/12/2026 (.scratch/refactor/issues/27): as três políticas da tabela
-- valiam para `public` com `true` ("Enable RLS" para todos os comandos, e duas de
-- SELECT com "authenticated" só no nome), e o papel anon tinha todas as permissões.
-- Com a chave anônima do site era possível ler, alterar, apagar e assinar pelo
-- Realtime todas as mensagens, sem login. Confirmado no teste e na produção.
--
-- Depois desta migration:
-- - anon não tem nenhuma permissão na tabela;
-- - quem está logado lê e escreve no chat das Solicitações que consegue ver (a
--   visibilidade é a da própria tabela requests, pela RLS dela);
-- - só se cria mensagem em nome próprio (author_id = auth.uid());
-- - ninguém apaga mensagem nem esvazia a tabela (a exclusão da Solicitação ainda
--   apaga o chat dela, pelo ON DELETE CASCADE);
-- - pelo app, só a coluna read_by pode ser alterada.
--
-- Compatível com o app de antes desta mudança, que ainda grava read_by direto: a
-- ordem entre aplicar a migration e publicar o app não importa. O app novo usa a
-- função marcar_mensagens_solicitacao_lidas, que acrescenta o leitor numa operação
-- só (sem uma leitura apagar a outra).
-- ============================================================================

BEGIN;

-- Permissões de tabela -------------------------------------------------------
REVOKE ALL ON public.request_messages FROM anon;
REVOKE ALL ON public.request_messages FROM authenticated;
GRANT SELECT, INSERT ON public.request_messages TO authenticated;
GRANT UPDATE (read_by) ON public.request_messages TO authenticated;

-- Políticas ------------------------------------------------------------------
DROP POLICY IF EXISTS "Enable RLS" ON public.request_messages;
DROP POLICY IF EXISTS "Allow realtime for authenticated" ON public.request_messages;
DROP POLICY IF EXISTS "Allow select for authenticated" ON public.request_messages;
DROP POLICY IF EXISTS request_messages_select ON public.request_messages;
DROP POLICY IF EXISTS request_messages_insert ON public.request_messages;
DROP POLICY IF EXISTS request_messages_update_leitura ON public.request_messages;

ALTER TABLE public.request_messages ENABLE ROW LEVEL SECURITY;

-- Lê o chat de quem consegue ver a Solicitação. Também é a política que o Realtime
-- usa para decidir quem recebe as mensagens novas.
CREATE POLICY request_messages_select ON public.request_messages
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_messages.request_id));

CREATE POLICY request_messages_insert ON public.request_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_messages.request_id)
  );

-- Só read_by pode mudar (permissão de coluna acima).
CREATE POLICY request_messages_update_leitura ON public.request_messages
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_messages.request_id))
  WITH CHECK (EXISTS (SELECT 1 FROM public.requests r WHERE r.id = request_messages.request_id));

-- Marcar como lidas ----------------------------------------------------------
-- Acrescenta o usuário da sessão a read_by nas mensagens dos outros, só onde ele
-- ainda não está. SECURITY INVOKER: passa pelas políticas acima.
CREATE OR REPLACE FUNCTION public.marcar_mensagens_solicitacao_lidas(p_request_id text)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.request_messages
     SET read_by = array_append(coalesce(read_by, '{}'::uuid[]), auth.uid())
   WHERE request_id = p_request_id
     AND auth.uid() IS NOT NULL
     AND author_id IS DISTINCT FROM auth.uid()
     AND NOT (auth.uid() = ANY (coalesce(read_by, '{}'::uuid[])));
$$;

REVOKE ALL ON FUNCTION public.marcar_mensagens_solicitacao_lidas(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marcar_mensagens_solicitacao_lidas(text) TO authenticated;

COMMIT;
