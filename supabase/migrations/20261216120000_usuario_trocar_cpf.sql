-- ═══════════════════════════════════════════════════════════════════════════════
-- Troca do CPF de um usuário (conta + colaborador do RH no mesmo commit)
-- Migration: 20261216120000_usuario_trocar_cpf.sql
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- SINTOMA: na tela de Usuários o campo CPF aparece na edição, mas quem já tem
-- colaborador no RH (na prática, toda pessoa real) não consegue trocá-lo.
--
-- CAUSA: o CPF vive em dois lugares — user_profiles.cpf e colaboradores.cpf — e é o que
-- liga a conta ao colaborador (rh_sync_colaborador). O trigger
-- user_profiles_cpf_igual_ao_do_rh (20261112180000) recusa (23514) um CPF novo na conta
-- que diverge do colaborador ligado. Do outro lado o RH também não troca CPF: a ficha
-- o mostra travado e a RPC de dados pessoais rejeita o campo. Resultado: nenhum caminho.
--
-- SOLUÇÃO: esta RPC troca o CPF da conta e exige que quem chama diga QUAL é a troca
-- (p_mesma_pessoa, sem valor padrão de propósito):
--
--   p_mesma_pessoa = true — corrigir o CPF digitado errado DA MESMA PESSOA.
--     Com colaborador ligado: colaboradores.cpf e user_profiles.cpf trocam juntos, o
--     colaborador (mesmo id) mantém ficha, holerites, documentos e gestor, e o trigger de
--     holerites pendentes anexa os que esperavam o CPF novo ("CPF corrigido", já previsto
--     em 20261002120000). Primeiro o colaborador, depois a conta: quando o trigger da
--     conta compara os dois, já são iguais e ele passa sem ser alterado — segue barrando
--     qualquer escrita direta que os separe.
--     SÓ vale se conta e colaborador já concordam no CPF (ou se a conta apenas alcança o
--     do colaborador). Se divergem — por exemplo, um vínculo manual feito pelo RH com a
--     conta sem CPF —, o CPF do colaborador é de outra pessoa e NÃO é sobrescrito: o RH
--     confere o vínculo antes. É a mesma proteção que o trigger dava a quem ganhava CPF.
--
--   p_mesma_pessoa = false — a conta passa para OUTRA pessoa.
--     O colaborador antigo é desvinculado da conta (user_profile_id = NULL), como o botão
--     "Desvincular" do RH: ele continua no RH com o CPF, a ficha e o histórico dele, e a
--     conta deixa de dar acesso a eles. A conta recebe o CPF (e o nome) novos e o trigger de
--     sync cria o colaborador da nova pessoa, ou vincula um pré-cadastrado sem conta.
--     Sem isto, trocar o CPF manteria o mesmo colaborador (ficha, holerites e documentos
--     da pessoa anterior) atrás do login da nova. As travas de autorizador de pagamentos
--     (colaboradores_guardar_autorizadores) valem na desvinculação. O status do colaborador
--     antigo não muda (como no Desvincular): ele só vira "desligado" pelo login/RH.
--     As sessões abertas da conta são encerradas (auth.sessions e auth.refresh_tokens, como
--     deactivate_user e 20261112150000): a pessoa anterior não segue logada vendo a ficha
--     do colaborador novo. Passar a PRÓPRIA conta é recusado, para o admin não se deslogar.
--     A SENHA não é tocada: continua a da pessoa anterior até alguém redefini-la. O Flow não
--     tem redefinição de senha por admin; quem passa a conta deve redefini-la logo (a nova
--     pessoa pode usar "Esqueci minha senha" com o e-mail da conta, ou o e-mail é trocado
--     junto), senão a pessoa anterior ainda entra e lê os dados do colaborador novo.
--
--   Sem colaborador ligado: só a conta muda e p_mesma_pessoa não faz diferença; o
--   trigger de sync cria ou vincula o colaborador (comportamento de sempre).
--
-- Recusado, com mensagem escrita para a tela:
--   • CPF inválido (dígito verificador) ou igual ao que a conta já tem (sem efeito);
--   • CPF de outra conta;
--   • CPF de outro colaborador já ligado a outra conta;
--   • CPF de colaborador sem conta, quando esta conta já tem colaborador próprio e a troca é
--     "mesma pessoa" (seriam dois cadastros da mesma pessoa);
--   • "outra pessoa" com o CPF do próprio colaborador ligado (é a mesma pessoa);
--   • conta e colaborador com CPFs diferentes na troca "mesma pessoa" (ver acima).
-- Conta excluída não troca (restaure antes).
--
-- Permissão: Gerenciar cargos (canManageRoles), a mesma que a escrita direta em
-- user_profiles já exigia (policy de UPDATE + perm_protege_perfil). Sem JWT (SQL
-- Editor/psql) e service_role passam, como em change_user_email.
--
-- O QUE NÃO É TOCADO:
--   • O usuário do apLIS: o CPF dele foi gravado lá na criação e o apLIS não tem vínculo
--     com a conta do Flow. Se precisar mudar, é no próprio apLIS.
--   • LabPoints: não guarda CPF.
--   • user_whitelist: aposentada (20261112150000).
--   • A senha da conta (ver acima): quem passa a conta para outra pessoa deve redefini-la.
--   • O que está preso à conta e não ao colaborador: pedidos de pagamento, SCs, chamados,
--     notificações, alçada de aprovação e cargo continuam com a conta; os acessos da pessoa
--     anterior no apLIS e no LabPoints também. Conferir e ajustar à mão.
--
-- USO (SQL Editor do Supabase):
--   SELECT usuario_trocar_cpf('UUID', '529.982.247-25', true);                        -- corrigir o CPF
--   SELECT usuario_trocar_cpf('UUID', '529.982.247-25', false, 'Nome da Nova Pessoa'); -- outra pessoa
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- p_nome (opcional): o nome da conta, gravado no MESMO UPDATE do CPF. Sem isso, quem não tem
-- colaborador (ou acabou de ser desvinculado) e muda nome e CPF numa só edição teria o
-- colaborador criado pelo trigger de sync com o nome antigo (o trigger roda logo após o UPDATE
-- do CPF, antes de a tela gravar o nome). O nome de um colaborador que já existe não é tocado:
-- é do RH (20261106130000).
CREATE OR REPLACE FUNCTION public.usuario_trocar_cpf(
  p_user_id       uuid,
  p_cpf           text,
  p_mesma_pessoa  boolean,
  p_nome          text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cpf         text := regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g');
  v_claims      text := current_setting('request.jwt.claims', true);
  v_profile     public.user_profiles%ROWTYPE;
  v_conta       record;
  v_proprio     record;  -- colaborador desta conta, se houver (id, nome, cpf)
  v_dono        record;  -- colaborador que já tem o CPF novo, se houver
BEGIN
  -- Conexão direta (sem JWT) e service_role passam; via PostgREST exige canManageRoles.
  IF v_claims IS NOT NULL AND v_claims <> ''
     AND coalesce(v_claims::jsonb ->> 'role', '') <> 'service_role'
     AND NOT public.current_user_has_permission('canManageRoles')
  THEN
    RAISE EXCEPTION 'Sem permissão para alterar o CPF de um usuário.' USING ERRCODE = '42501';
  END IF;

  IF p_mesma_pessoa IS NULL THEN
    RAISE EXCEPTION 'Informe se a troca corrige o CPF da mesma pessoa ou passa a conta para outra pessoa.' USING ERRCODE = '22023';
  END IF;

  -- As sessões da conta são encerradas ao passá-la para outra pessoa: passar a própria derrubaria o admin.
  IF NOT p_mesma_pessoa AND p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode passar a sua própria conta para outra pessoa.' USING ERRCODE = '23514';
  END IF;

  IF NOT public.cpf_valido(v_cpf) THEN
    RAISE EXCEPTION 'CPF inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_profile.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este usuário foi excluído; restaure-o antes de alterar o CPF.' USING ERRCODE = '23514';
  END IF;

  IF v_profile.cpf IS NOT DISTINCT FROM v_cpf THEN
    RETURN 'O CPF já é este; nada alterado.';
  END IF;

  -- user_profiles.cpf é UNIQUE: sem esta checagem o erro chegaria à tela como um 23505 cru.
  SELECT name INTO v_conta FROM public.user_profiles WHERE cpf = v_cpf AND id <> p_user_id;
  IF FOUND THEN
    RAISE EXCEPTION 'Este CPF já está cadastrado na conta de "%".', v_conta.name USING ERRCODE = '23514';
  END IF;

  -- Sem linha, v_proprio.id fica NULL (SELECT INTO zera os campos do record).
  SELECT id, nome, cpf INTO v_proprio FROM public.colaboradores WHERE user_profile_id = p_user_id FOR UPDATE;

  IF v_proprio.id IS NOT NULL THEN
    IF p_mesma_pessoa THEN
      -- Só corrige quem já está de acordo com a conta; senão o colaborador é de outra pessoa.
      IF v_proprio.cpf IS DISTINCT FROM v_profile.cpf AND v_proprio.cpf IS DISTINCT FROM v_cpf THEN
        RAISE EXCEPTION 'O CPF desta conta e o do colaborador "%" do RH, ligado a ela, já são diferentes. O CPF dele não é sobrescrito: o RH precisa conferir o vínculo antes.', v_proprio.nome
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_proprio.cpf = v_cpf THEN
      RAISE EXCEPTION 'Este CPF é o do colaborador "%" do RH, ligado a esta conta: é a mesma pessoa. Escolha corrigir o CPF da mesma pessoa.', v_proprio.nome
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Colaborador que já tem o CPF novo (colaboradores.cpf também é UNIQUE).
  SELECT c.nome, c.user_profile_id, p.name AS conta INTO v_dono
    FROM public.colaboradores c
    LEFT JOIN public.user_profiles p ON p.id = c.user_profile_id
   WHERE c.cpf = v_cpf
     AND c.id IS DISTINCT FROM v_proprio.id;

  IF FOUND THEN
    IF v_dono.user_profile_id IS NOT NULL THEN
      RAISE EXCEPTION 'Este CPF é do colaborador "%" do RH, já ligado à conta "%".', v_dono.nome, v_dono.conta
        USING ERRCODE = '23514';
    END IF;
    -- Sem conta: se esta conta ficar sem colaborador, o sync a vincula a ele (fluxo de sempre).
    IF v_proprio.id IS NOT NULL AND p_mesma_pessoa THEN
      RAISE EXCEPTION 'Este CPF é do colaborador "%" do RH, que não tem conta. Esta conta já tem o colaborador "%": são dois cadastros da mesma pessoa, e o RH precisa resolver a duplicidade antes.',
        v_dono.nome, v_proprio.nome
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_proprio.id IS NOT NULL THEN
    IF p_mesma_pessoa THEN
      -- Colaborador primeiro: assim, quando o trigger da conta compara os dois, já são iguais.
      IF v_proprio.cpf IS DISTINCT FROM v_cpf THEN
        UPDATE public.colaboradores SET cpf = v_cpf WHERE id = v_proprio.id;
      END IF;
    ELSE
      -- Outra pessoa: o colaborador antigo sai da conta, com o CPF e o histórico dele. As travas de
      -- autorizador de pagamentos (colaboradores_guardar_autorizadores) valem aqui.
      UPDATE public.colaboradores SET user_profile_id = NULL WHERE id = v_proprio.id;
    END IF;
  END IF;

  UPDATE public.user_profiles
     SET cpf        = v_cpf,
         name       = COALESCE(NULLIF(btrim(p_nome), ''), name),
         updated_at = now()
   WHERE id = p_user_id;

  -- Outra pessoa: a anterior não segue logada na conta (mesmos comandos de 20261112150000).
  IF NOT p_mesma_pessoa THEN
    DELETE FROM auth.sessions       WHERE user_id = p_user_id;
    DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::text;
  END IF;

  RETURN CASE
    WHEN NOT p_mesma_pessoa AND v_proprio.id IS NOT NULL
      THEN format('Conta passada para outra pessoa. O colaborador "%s" foi desvinculado e continua no RH, com o histórico dele. As sessões abertas da conta foram encerradas; a senha não mudou.', v_proprio.nome)
    WHEN NOT p_mesma_pessoa
      THEN 'Conta passada para outra pessoa. As sessões abertas da conta foram encerradas; a senha não mudou.'
    WHEN v_proprio.id IS NULL
      THEN 'CPF alterado.'
    ELSE format('CPF alterado na conta e no colaborador "%s" do RH.', v_proprio.nome)
  END;
END;
$$;

COMMENT ON FUNCTION public.usuario_trocar_cpf(uuid, text, boolean, text) IS
  'Troca o CPF de um usuário. p_mesma_pessoa = true corrige o CPF da mesma pessoa: user_profiles e o colaborador do RH ligado, no mesmo commit (só se já concordavam). p_mesma_pessoa = false passa a conta para outra pessoa: desvincula o colaborador antigo, encerra as sessões da conta (a senha não muda) e o sync cria/vincula o da nova. p_nome opcional grava o nome da conta junto, sem tocar no nome do colaborador. Exige canManageRoles. O trigger user_profiles_cpf_igual_ao_do_rh segue barrando escrita direta que separe conta e colaborador.';

REVOKE ALL ON FUNCTION public.usuario_trocar_cpf(uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usuario_trocar_cpf(uuid, text, boolean, text) TO authenticated;

COMMIT;
