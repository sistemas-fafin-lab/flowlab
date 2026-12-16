-- ═══════════════════════════════════════════════════════════════════════════════
-- Verificação: só quem trabalha com Cotações grava nelas (issue 41)
-- Migration verificada: 20261216190000_quotations_gravacao_por_permissao.sql
--
-- Roda numa transação que termina em ROLLBACK (docs/guides/BANCO_DE_TESTE.md).
--
-- Antes da migration (deve FALHAR, provando a exposição):
--
--   SENHA=$(grep -E '^SUPABASE_TEST_SENHA=' .env | cut -d= -f2-)
--   PGPASSWORD="$SENHA" psql "host=aws-1-us-east-2.pooler.supabase.com port=5432 dbname=postgres \
--     user=postgres.eqzqkztgzcngnxmihdom sslmode=require" -v ON_ERROR_STOP=1 \
--     -f supabase/scripts/verificar_quotations_gravacao_por_permissao.sql
--
-- Com a migration aplicada na mesma transação, sem gravar nada (deve PASSAR):
--
--   { echo 'BEGIN;'
--     grep -vE '^(BEGIN|COMMIT);' supabase/migrations/20261216190000_quotations_gravacao_por_permissao.sql
--     grep -vE '^(BEGIN|ROLLBACK);' supabase/scripts/verificar_quotations_gravacao_por_permissao.sql
--     echo 'ROLLBACK;'; } | PGPASSWORD="$SENHA" psql "<mesma conexão>" -v ON_ERROR_STOP=1
--
-- Cada verificação imprime "ok: …"; a primeira que falhar para o script com o motivo.
-- Usa uma cotação existente com duas propostas, mexendo nela só dentro da transação.
-- Nunca passa por sent_to_suppliers (o único status que enfileira WhatsApp).
--
-- Papéis simulados (pessoas ativas do banco, escolhidas pelas chaves do cargo):
--   nada      — sem canManageQuotations, canApproveRequests, canManageUsers e
--               canSelectWinnerQuotation; faz o papel do gestor do pedido no passo 5;
--   aprova_sc — canApproveRequests sem canManageQuotations ("Iniciar Cotação");
--   comprador — canManageQuotations.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1. Catálogo: nenhuma política de escrita aberta; mensagens gravadas pelo gatilho como
--    dono; os dois gatilhos novos presentes.
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(tablename || '.' || policyname, ', ') INTO v_lista FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('quotations', 'quotation_items', 'quotation_proposals', 'quotation_proposal_items',
                       'quotation_invited_suppliers', 'quotation_messages', 'quotation_audit_logs')
     AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     AND coalesce(qual, '') || coalesce(with_check, '') !~ '(current_user_has_permission|auth\.uid)';
  ASSERT v_lista IS NULL, format('políticas de escrita sem checar quem grava: %s', v_lista);

  ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.trigger_quotation_messages()'::regprocedure),
    'trigger_quotation_messages precisa ser SECURITY DEFINER antes de fechar o INSERT de quotation_messages';

  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.quotations'::regclass
                    AND tgname = 'trigger_quotations_proteger_vencedora'),
    'falta o gatilho trigger_quotations_proteger_vencedora';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.quotation_proposals'::regclass
                    AND tgname = 'trigger_quotation_proposals_proteger'),
    'falta o gatilho trigger_quotation_proposals_proteger';
  RAISE NOTICE 'ok: nenhuma escrita aberta; mensagens pelo gatilho como dono; gatilhos presentes';
END $$;

-- Cotação com duas propostas, uma proposta de outra cotação e as três pessoas.
SELECT set_config('verif.cot',
  (SELECT q.id::text FROM public.quotations q
    WHERE (SELECT count(*) FROM public.quotation_proposals p WHERE p.quotation_id = q.id) >= 2
    ORDER BY q.created_at DESC LIMIT 1), true);
SELECT set_config('verif.prop1',
  (SELECT id::text FROM public.quotation_proposals WHERE quotation_id = current_setting('verif.cot')::uuid
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.prop2',
  (SELECT id::text FROM public.quotation_proposals WHERE quotation_id = current_setting('verif.cot')::uuid
    ORDER BY id DESC LIMIT 1), true);
SELECT set_config('verif.prop_outra',
  (SELECT id::text FROM public.quotation_proposals WHERE quotation_id <> current_setting('verif.cot')::uuid
    LIMIT 1), true);
SELECT set_config('verif.nada',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND NOT public.user_has_permission(id, 'canManageQuotations')
      AND NOT public.user_has_permission(id, 'canApproveRequests')
      AND NOT public.user_has_permission(id, 'canManageUsers')
      AND NOT public.user_has_permission(id, 'canSelectWinnerQuotation')
      AND NOT public.user_has_permission(id, 'canAdministerQuotations')
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.aprova_sc',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND public.user_has_permission(id, 'canApproveRequests')
      AND NOT public.user_has_permission(id, 'canManageQuotations')
      AND NOT public.user_has_permission(id, 'canSelectWinnerQuotation')
      AND NOT public.user_has_permission(id, 'canAdministerQuotations')
    ORDER BY id LIMIT 1), true);
SELECT set_config('verif.comprador',
  (SELECT id::text FROM public.user_profiles
    WHERE deleted_at IS NULL AND disabled_at IS NULL
      AND public.user_has_permission(id, 'canManageQuotations')
    ORDER BY id LIMIT 1), true);

DO $$
BEGIN
  IF current_setting('verif.cot', true) IS NULL OR current_setting('verif.prop_outra', true) IS NULL
     OR current_setting('verif.nada', true) IS NULL OR current_setting('verif.aprova_sc', true) IS NULL
     OR current_setting('verif.comprador', true) IS NULL THEN
    RAISE EXCEPTION 'O banco precisa de uma cotação com duas propostas, outra proposta e das três pessoas (ver cabeçalho).';
  END IF;
END $$;

-- Como dono: a cotação em análise, sem vencedora, sem SC de origem (o gatilho do gestor
-- não trava a escolha do gestor do passo 5) e um rascunho para testar a exclusão.
UPDATE public.quotations
   SET status = 'under_review', selected_proposal_id = NULL, final_total_amount = NULL,
       request_id = NULL, maintenance_request_id = NULL, requester_manager_id = NULL
 WHERE id = current_setting('verif.cot')::uuid;
WITH n AS (INSERT INTO public.quotations (product_name, requested_quantity, status, created_by)
           VALUES ('Verificação 41 (rascunho)', 1, 'draft', 'Sistema') RETURNING id)
SELECT set_config('verif.rascunho', id::text, true) FROM n;

-- 2. Sem cargo de cotações: não grava em nenhuma tabela de cotação; só registra no
--    histórico em nome próprio.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.nada'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_cot  text := quote_literal(current_setting('verif.cot'));
  v_p1   text := quote_literal(current_setting('verif.prop1'));
  v_sql  text;
  v_qtd  int;
BEGIN
  FOREACH v_sql IN ARRAY ARRAY[
    format('UPDATE public.quotations SET selected_proposal_id = %s, final_total_amount = 1 WHERE id = %s', v_p1, v_cot),
    format('UPDATE public.quotations SET product_name = product_name || %L WHERE id = %s', ' (x)', v_cot),
    'INSERT INTO public.quotations (product_name, requested_quantity, status, created_by) VALUES (''Verificação 41'', 1, ''open'', ''Sistema'')',
    format('DELETE FROM public.quotations WHERE id = %L', current_setting('verif.rascunho')),
    format('INSERT INTO public.quotation_items (quotation_id, product_name, quantity, unit) VALUES (%s, ''Verificação 41'', 1, ''un'')', v_cot),
    format('UPDATE public.quotation_items SET notes = ''x'' WHERE quotation_id = %s', v_cot),
    format('DELETE FROM public.quotation_items WHERE quotation_id = %s', v_cot),
    format('INSERT INTO public.quotation_proposals (quotation_id, supplier_id, supplier_name, total_amount)
              SELECT quotation_id, supplier_id, supplier_name, 1 FROM public.quotation_proposals WHERE id = %s', v_p1),
    format('UPDATE public.quotation_proposals SET total_amount = 1 WHERE quotation_id = %s', v_cot),
    format('UPDATE public.quotation_proposals SET is_winner = true, status = ''selected'' WHERE id = %s', v_p1),
    format('DELETE FROM public.quotation_proposals WHERE quotation_id = %s', v_cot),
    format('INSERT INTO public.quotation_proposal_items (proposal_id, quotation_item_id, unit_price, total_price)
              SELECT proposal_id, quotation_item_id, 1, 1 FROM public.quotation_proposal_items WHERE proposal_id = %s LIMIT 1', v_p1),
    format('UPDATE public.quotation_proposal_items SET unit_price = 1 WHERE proposal_id = %s', v_p1),
    format('DELETE FROM public.quotation_proposal_items WHERE proposal_id = %s', v_p1),
    format('INSERT INTO public.quotation_invited_suppliers (quotation_id, supplier_id, supplier_name)
              SELECT quotation_id, supplier_id, supplier_name FROM public.quotation_proposals WHERE id = %s', v_p1),
    format('UPDATE public.quotation_invited_suppliers SET status = status WHERE quotation_id = %s', v_cot),
    format('DELETE FROM public.quotation_invited_suppliers WHERE quotation_id = %s', v_cot),
    format('INSERT INTO public.quotation_messages (quotation_id, supplier_id, supplier_name, provider_type, recipient, body)
              SELECT quotation_id, supplier_id, supplier_name, ''whatsapp'', ''5500000000000'', ''x'' FROM public.quotation_proposals WHERE id = %s', v_p1),
    format('INSERT INTO public.quotation_audit_logs (quotation_id, action, performed_by, performed_by_name)
              VALUES (%s, ''updated'', %L, ''Outra pessoa'')', v_cot, current_setting('verif.comprador'))
  ] LOOP
    BEGIN
      EXECUTE v_sql;
      GET DIAGNOSTICS v_qtd = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
    END;
    ASSERT v_qtd = 0, format('usuário sem cargo de cotações gravou: %s', v_sql);
  END LOOP;

  INSERT INTO public.quotation_audit_logs (quotation_id, action, performed_by, performed_by_name)
  VALUES (current_setting('verif.cot')::uuid, 'updated', current_setting('verif.nada')::uuid, 'Verificação');
  RAISE NOTICE 'ok: sem cargo não grava cotação, itens, propostas, convites nem mensagens; histórico só em nome próprio';
END $$;
RESET ROLE;

-- 3. Quem aprova SC ("Iniciar Cotação"): cria a cotação e o item e atualiza o item;
--    não escolhe vencedora nem mexe em propostas.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.aprova_sc'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_nova uuid;
  v_qtd  int;
BEGIN
  INSERT INTO public.quotations (product_name, requested_quantity, status, created_by)
  VALUES ('Verificação 41', 1, 'open', 'Sistema') RETURNING id INTO v_nova;
  INSERT INTO public.quotation_items (quotation_id, product_name, quantity, unit, status)
  VALUES (v_nova, 'Verificação 41', 1, 'un', 'pending');
  UPDATE public.quotation_items SET notes = 'ok' WHERE quotation_id = v_nova;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'quem aprova SC deixou de atualizar o item da cotação que iniciou';

  BEGIN
    UPDATE public.quotations
       SET selected_proposal_id = current_setting('verif.prop1')::uuid,
           final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                                  WHERE id = current_setting('verif.prop1')::uuid)
     WHERE id = current_setting('verif.cot')::uuid;
    RAISE EXCEPTION 'quem aprova SC (sem cargo de cotações) escolheu a vencedora';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.quotation_proposals SET total_amount = 1 WHERE quotation_id = current_setting('verif.cot')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'quem aprova SC alterou propostas';
  RAISE NOTICE 'ok: Iniciar Cotação continua; quem aprova SC não escolhe vencedora nem altera propostas';
END $$;
RESET ROLE;

-- 4. Comprador: escolhe a vencedora em análise pelo total da proposta; não forja o valor,
--    não usa proposta de outra cotação, não mexe no estimado; voltar para análise limpa.
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.comprador'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_total numeric;
  v_qtd   int;
BEGIN
  SELECT total_amount INTO v_total FROM public.quotation_proposals WHERE id = current_setting('verif.prop1')::uuid;

  BEGIN
    UPDATE public.quotations SET selected_proposal_id = current_setting('verif.prop1')::uuid,
                                 final_total_amount = v_total - 1
     WHERE id = current_setting('verif.cot')::uuid;
    RAISE EXCEPTION 'comprador gravou um valor final diferente do total da proposta vencedora';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.quotations
       SET selected_proposal_id = current_setting('verif.prop_outra')::uuid,
           final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                                  WHERE id = current_setting('verif.prop_outra')::uuid)
     WHERE id = current_setting('verif.cot')::uuid;
    RAISE EXCEPTION 'comprador escolheu como vencedora a proposta de outra cotação';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.quotations SET estimated_total = 1 WHERE id = current_setting('verif.cot')::uuid;
    RAISE EXCEPTION 'comprador gravou o valor estimado direto (é calculado pelos itens)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.quotations SET selected_proposal_id = current_setting('verif.prop1')::uuid,
                               final_total_amount = v_total
   WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'comprador deixou de escolher a vencedora da cotação em análise';

  UPDATE public.quotation_proposals SET total_amount = total_amount WHERE id = current_setting('verif.prop1')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'comprador deixou de editar a proposta';

  -- O item continua recalculando o estimado (gatilho SECURITY DEFINER da issue 40).
  INSERT INTO public.quotation_items (quotation_id, product_name, quantity, unit, estimated_unit_price)
  VALUES (current_setting('verif.cot')::uuid, 'Verificação 41', 1, 'un', 1);
  RAISE NOTICE 'ok: comprador escolhe a vencedora pelo total dela; valor forjado, proposta alheia e estimado direto barrados';
END $$;
RESET ROLE;

-- Como dono: a cotação aprovada; o comprador (claims ainda dele) não troca a vencedora.
UPDATE public.quotations SET status = 'approved' WHERE id = current_setting('verif.cot')::uuid;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  UPDATE public.quotations
     SET selected_proposal_id = current_setting('verif.prop2')::uuid,
         final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                                WHERE id = current_setting('verif.prop2')::uuid)
   WHERE id = current_setting('verif.cot')::uuid;
  RAISE EXCEPTION 'comprador trocou a vencedora de cotação já aprovada';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok: cotação aprovada não troca de vencedora';
END $$;
RESET ROLE;

UPDATE public.quotations SET status = 'awaiting_approval' WHERE id = current_setting('verif.cot')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  -- revertStatus: voltar para análise limpa a vencedora e o valor final.
  UPDATE public.quotations SET status = 'under_review', selected_proposal_id = NULL, final_total_amount = NULL
   WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'comprador deixou de voltar a cotação para análise limpando a vencedora';
  RAISE NOTICE 'ok: voltar para análise limpa a vencedora';
END $$;
RESET ROLE;

-- 5. Gestor do pedido (sem cargo de cotações): na etapa dele troca a vencedora e marca as
--    propostas; não muda o valor da proposta nem age fora da etapa dele.
UPDATE public.quotations
   SET status = 'awaiting_manager_approval', requester_manager_id = current_setting('verif.nada')::uuid,
       selected_proposal_id = current_setting('verif.prop1')::uuid,
       final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                              WHERE id = current_setting('verif.prop1')::uuid)
 WHERE id = current_setting('verif.cot')::uuid;
SELECT set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', current_setting('verif.nada'))::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
  v_sql text;
BEGIN
  UPDATE public.quotations
     SET selected_proposal_id = current_setting('verif.prop2')::uuid,
         final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                                WHERE id = current_setting('verif.prop2')::uuid)
   WHERE id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd = 1, 'o gestor do pedido deixou de trocar a vencedora na etapa dele';

  UPDATE public.quotation_proposals SET is_winner = (id = current_setting('verif.prop2')::uuid),
                                        status = CASE WHEN id = current_setting('verif.prop2')::uuid
                                                      THEN 'selected' ELSE 'rejected' END,
                                        selected_at = now()
   WHERE quotation_id = current_setting('verif.cot')::uuid;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ASSERT v_qtd >= 2, 'o gestor do pedido deixou de marcar as propostas na etapa dele';

  BEGIN
    UPDATE public.quotation_proposals SET total_amount = 1 WHERE id = current_setting('verif.prop2')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'o gestor do pedido mudou o valor da proposta';

  BEGIN
    UPDATE public.quotations SET requester_manager_id = current_setting('verif.comprador')::uuid
     WHERE id = current_setting('verif.cot')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'o gestor do pedido passou a cotação para outro gestor';

  FOREACH v_sql IN ARRAY ARRAY[
    'UPDATE public.quotations SET status = ''cancelled'' WHERE id = %L',
    'UPDATE public.quotations SET status = ''under_review'' WHERE id = %L',
    'UPDATE public.quotations SET product_name = product_name || '' (x)'' WHERE id = %L'
  ] LOOP
    BEGIN
      EXECUTE format(v_sql, current_setting('verif.cot'));
      GET DIAGNOSTICS v_qtd = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
    END;
    ASSERT v_qtd = 0, format('o gestor do pedido mudou outra coisa na cotação: %s', v_sql);
  END LOOP;
  RAISE NOTICE 'ok: o gestor do pedido troca a vencedora na etapa dele, sem mudar valores, status nem outras colunas';
END $$;
RESET ROLE;

UPDATE public.quotations SET status = 'awaiting_approval' WHERE id = current_setting('verif.cot')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_qtd int;
BEGIN
  BEGIN
    UPDATE public.quotations
       SET selected_proposal_id = current_setting('verif.prop1')::uuid,
           final_total_amount = (SELECT total_amount FROM public.quotation_proposals
                                  WHERE id = current_setting('verif.prop1')::uuid)
     WHERE id = current_setting('verif.cot')::uuid;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN v_qtd := 0;
  END;
  ASSERT v_qtd = 0, 'o gestor do pedido trocou a vencedora fora da etapa dele';
  RAISE NOTICE 'ok: fora da etapa do gestor, o gestor do pedido não grava';
END $$;
RESET ROLE;

ROLLBACK;
