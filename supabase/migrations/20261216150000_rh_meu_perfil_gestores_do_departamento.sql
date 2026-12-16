-- ═══════════════════════════════════════════════════════════════════════════════
-- RH — Meu perfil mostra os gestores do departamento
-- Migration: 20261216150000_rh_meu_perfil_gestores_do_departamento.sql
--
-- Relato de 16/12/2026: a ficha do Adriano (Área técnica) dizia "Sem gestor definido",
-- embora o departamento tenha o Paulo Vítor como gestor. A ficha e o Meu perfil liam o
-- gestor por pessoa (colaboradores.gestor_id), preenchido só pela carga de setembro
-- (20260921100000): ficava vazio para quem entrou depois (31 de 60 ativos) e não
-- acompanhava troca de departamento nem de gestor. Quem vale desde 20261020215000 são
-- os gestores do departamento (departamento_responsaveis).
--
-- rh_meu_perfil ganha `gestores` (nomes dos gestores do departamento, em ordem). As
-- colunas gestor_id/gestor_nome ficam, para a versão anterior da tela seguir funcionando
-- até o deploy; saem junto com colaboradores.gestor_id. Mudar o tipo de retorno pede
-- DROP + CREATE. Continua SECURITY DEFINER: o subordinado lê só o nome do gestor, não a
-- linha dele (CPF/e-mail).
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP FUNCTION IF EXISTS public.rh_meu_perfil();

CREATE FUNCTION public.rh_meu_perfil()
RETURNS TABLE (
  id                uuid,
  user_profile_id   uuid,
  nome              text,
  email             text,
  cpf               text,
  departamento_id   uuid,
  departamento_nome text,
  cargo             text,
  data_admissao     date,
  data_desligamento date,
  status            text,
  gestor_id         uuid,
  gestor_nome       text,
  matricula         text,
  created_at        timestamptz,
  updated_at        timestamptz,
  gestores          text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.user_profile_id, c.nome, c.email, c.cpf,
         c.departamento_id, d.nome AS departamento_nome,
         c.cargo, c.data_admissao, c.data_desligamento, c.status,
         c.gestor_id, g.nome AS gestor_nome,
         c.matricula, c.created_at, c.updated_at,
         COALESCE((
           SELECT array_agg(r.nome ORDER BY r.nome)
             FROM public.departamento_responsaveis dr
             JOIN public.colaboradores r ON r.id = dr.colaborador_id
            WHERE dr.departamento_id = c.departamento_id
         ), '{}') AS gestores
    FROM public.colaboradores c
    LEFT JOIN public.colaboradores g ON g.id = c.gestor_id
    LEFT JOIN public.departamentos d ON d.id = c.departamento_id
   WHERE auth.uid() IS NOT NULL
     AND c.user_profile_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.rh_meu_perfil() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rh_meu_perfil() TO authenticated;

COMMENT ON FUNCTION public.rh_meu_perfil() IS
  'Colaborador do usuário logado com departamento_nome e gestores (nomes dos gestores do departamento, departamento_responsaveis) para o Meu perfil. gestor_id/gestor_nome são o gestor por pessoa legado, mantidos só por compatibilidade. Só o próprio registro.';

COMMIT;
