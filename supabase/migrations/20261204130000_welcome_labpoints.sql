-- ═══════════════════════════════════════════════════════════════════════════════
-- E-mail de boas-vindas com o acesso ao LabPoints
-- Migration: 20261204130000_welcome_labpoints.sql
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- Só DADOS (nenhuma tabela, coluna ou política muda). Três ajustes:
--
--  1. `welcome_new_user` ganha o placeholder {{labpoints_bloco}}, logo antes do botão do Slack.
--     api/_lib/createUser.ts preenche a variável só quando a conta do LabPoints foi criada;
--     nos demais casos ela vai vazia e o e-mail sai como sempre. O template é editável pela
--     tela de templates e pode ter mudado em produção, então NÃO é sobrescrito: a migration
--     insere o placeholder por `replace` e, se não achar o ponto de inserção, só avisa.
--     Sem o placeholder o e-mail continua funcionando, apenas sem o bloco do LabPoints.
--
--  2. Template novo `labpoints_access`, usado pelo modo `somente_labpoints` (repetir só o LabPoints
--     com uma nova senha temporária). ON CONFLICT DO NOTHING: não pisa em edição manual.
--
--  3. Modelo de resposta de TI "Novo colaborador — acessos": o item do LabPoints dizia que a
--     pessoa cria a própria conta. Passa a dizer que a conta nasce junto com a do FlowLab.
--
-- Idempotente: pode rodar mais de uma vez.
-- ═══════════════════════════════════════════════════════════════════════════════


-- ─── 1. Placeholder no welcome_new_user ──────────────────────────────────────────

DO $do$
DECLARE
  v_ancora CONSTANT text := '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 8px;">';
  v_body   text;
  v_vezes  int;
BEGIN
  SELECT body_html INTO v_body FROM public.notification_templates WHERE slug = 'welcome_new_user';

  IF v_body IS NULL THEN
    RAISE WARNING 'welcome_new_user não existe; aplique antes a migration 20260728120000. Nada foi alterado.';
    RETURN;
  END IF;

  IF position('{{labpoints_bloco}}' IN v_body) > 0 THEN
    RAISE NOTICE 'welcome_new_user já tem {{labpoints_bloco}}; nada a fazer.';
    RETURN;
  END IF;

  v_vezes := (length(v_body) - length(replace(v_body, v_ancora, ''))) / length(v_ancora);
  IF v_vezes <> 1 THEN
    RAISE WARNING 'welcome_new_user foi editado: ponto de inserção encontrado % vez(es) (esperado 1). Adicione {{labpoints_bloco}} manualmente na tela de templates, antes do botão do Slack.', v_vezes;
    RETURN;
  END IF;

  UPDATE public.notification_templates
     SET body_html = replace(body_html, v_ancora, '{{labpoints_bloco}}' || chr(10) || chr(10) || '              ' || v_ancora)
   WHERE slug = 'welcome_new_user';
END
$do$;


-- ─── 2. Template labpoints_access ────────────────────────────────────────────────

INSERT INTO public.notification_templates (slug, name, subject_template, body_html)
VALUES (
  'labpoints_access',
  'Acesso ao LabPoints',
  'Seu acesso ao LabPoints, {{name}}',
  $tpl$<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#4338ca,#6366f1);padding:32px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;">Seu acesso ao LabPoints</h1>
              <p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px;">Sistema de Recompensas</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;">Olá <strong>{{name}}</strong>,</p>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#475569;">
                Sua conta no LabPoints foi criada. Abaixo estão seus dados de primeiro acesso.
                A senha abaixo é temporária e é <strong>diferente</strong> da que você recebeu para o FlowLab:
                ao entrar, o LabPoints vai pedir que você defina uma senha só sua.
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:24px;">
                <tr><td style="padding:16px 20px;">
                  <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:0.05em;color:#94a3b8;">Login (LabPoints)</p>
                  <p style="margin:0 0 16px;font-size:15px;font-weight:600;color:#1e293b;">{{login_email}}</p>

                  <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:0.05em;color:#94a3b8;">Senha temporária</p>
                  <p style="margin:0;font-size:15px;font-weight:600;color:#1e293b;font-family:Consolas,monospace;">{{temp_password}}</p>
                </td></tr>
              </table>

              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 8px;">
                <tr><td align="center" style="border-radius:10px;background:#4f46e5;">
                  <a href="{{labpoints_url}}" target="_blank" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">
                    Entrar no LabPoints
                  </a>
                </td></tr>
              </table>
              <p style="margin:8px 0 0;font-size:12px;text-align:center;color:#94a3b8;">
                Se o botão não funcionar, copie e cole este link: <br />{{labpoints_url}}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;font-size:12px;color:#94a3b8;">LabPoints — Sistema de Recompensas do Laboratório Lab.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>$tpl$
)
ON CONFLICT (slug) DO NOTHING;


-- ─── 3. Modelo de resposta de TI: item do LabPoints ──────────────────────────────
-- Troca só a frase (uma linha), sem mexer em quebras de linha. Se o modelo foi editado e a
-- frase original não existe mais, não altera nada.

UPDATE public.it_modelos_resposta
   SET texto = replace(
         texto,
         'Você cria sua conta com o e-mail novo.',
         'A conta é criada junto com a do FlowLab ("Criar também no LabPoints"), com o mesmo e-mail e a mesma senha temporária; no primeiro acesso o sistema pede uma senha nova. Se o e-mail do FlowLab for trocado depois, troque também no LabPoints (Admin > Usuários).'
       )
 WHERE lower(btrim(nome)) = lower('Novo colaborador — acessos')
   AND position('Você cria sua conta com o e-mail novo.' IN texto) > 0;

-- ═══════════════════════════════════════════════════════════════════════════════
-- FIM
-- ═══════════════════════════════════════════════════════════════════════════════
