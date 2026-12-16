import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSION_KEYS } from './permissions';

// Desde 20261015180000_perm_sem_role_legado, as permissões vêm só do cargo (custom_roles), no
// front, no servidor e no banco. "Administrador" é quem tem o cargo Administrador, e por isso
// esse cargo precisa ter todas as chaves do catálogo: a migration grava a lista abaixo nele.
const MIGRATION = new URL('../../supabase/migrations/20261015180000_perm_sem_role_legado.sql', import.meta.url);

// Chaves criadas depois dela: cada uma é concedida ao cargo Administrador pela própria migration.
const CHAVES_POSTERIORES: Record<string, string> = {
  canEditQuotationInfo: '20261019120000_quotation_info_edit.sql',
  canViewAllPayments: '20261020120000_pagamentos_ver_todos_e_autorizador.sql',
  canAuthorizePayments: '20261020120000_pagamentos_ver_todos_e_autorizador.sql',
  canUseGeradorOrcamento: '20261020180000_gerador_orcamento_atendente.sql',
  canViewGeradorOrcamentoCustos: '20261020190000_gerador_orcamento_custos.sql',
  canManageDepartamentos: '20261020215000_rh_departamentos.sql',
  canManageColaboradores: '20261030120100_rh_ficha_colaborador.sql',
  canViewControleCustos: '20261026150000_controle_custos_permissoes_proprias.sql',
  canManageControleCustos: '20261026150000_controle_custos_permissoes_proprias.sql',
  canViewFaturas: '20261028150100_fat_permissoes_por_tela.sql',
  canViewContasReceber: '20261028150100_fat_permissoes_por_tela.sql',
  canViewGlosas: '20261028150100_fat_permissoes_por_tela.sql',
  canViewIndicadores: '20261028150100_fat_permissoes_por_tela.sql',
  canViewCalendarioEnvios: '20261028150100_fat_permissoes_por_tela.sql',
  canManageCalendarioEnvios: '20261028150100_fat_permissoes_por_tela.sql',
  canGerirAtendimento: '20261106120000_atendimento_gerir_permissao.sql',
  canResetarSenhaClinica: '20261111160000_atendimento_reset_senha_clinica.sql',
  canManageEpi: '20261119100000_produtos_epi_identificacao.sql',
  canViewEpiReport: '20261119110000_epi_relatorio_permissao.sql',
  canCloseEpiReport: '20261119120000_epi_relatorio_fechamento.sql',
  canEditarColeta: '20261124110000_perm_editar_coleta.sql',
  canViewSaudePreventiva: '20261124140000_perm_site_institucional.sql',
  canManageSite: '20261124140000_perm_site_institucional.sql',
  canUseTabelaColaborador: '20261127150000_atendimento_tabela_colaborador_permissao.sql',
  canConferirGuias: '20261207150000_guia_situacao.sql',
  canViewSituacaoGuias: '20261207150000_guia_situacao.sql',
  canGerenciarGuias: '20261207150000_guia_situacao.sql',
  canEnviarGuias: '20261209120000_guia_envio_setor_supervisor.sql',
  canSupervisionarGuias: '20261209120000_guia_envio_setor_supervisor.sql',
  canAssinarOcorrenciasDiretoria: '20261211120000_qa_ocorrencia_registros.sql',
};

/** As chaves do ARRAY[...] da seção 1 da migration (o cargo Administrador). */
function chavesDoAdministrador(): string[] {
  const sql = readFileSync(MIGRATION, 'utf8');
  const bloco = sql.slice(sql.indexOf('SELECT unnest(ARRAY['), sql.indexOf('])', sql.indexOf('SELECT unnest(ARRAY[')));
  return [...bloco.matchAll(/'(can\w+)'/g)].map((m) => m[1]);
}

describe('catálogo de permissões', () => {
  it('não repete chave', () => {
    const chaves = ALL_PERMISSION_KEYS.map((p) => p.key);
    expect(new Set(chaves).size).toBe(chaves.length);
  });

  it('o cargo Administrador da migration tem exatamente as chaves do catálogo', () => {
    const catalogo = ALL_PERMISSION_KEYS.map((p) => p.key).sort();
    expect([...chavesDoAdministrador(), ...Object.keys(CHAVES_POSTERIORES)].sort()).toEqual(catalogo);
  });

  it('cada chave posterior é concedida ao cargo Administrador na migration dela', () => {
    for (const [chave, arquivo] of Object.entries(CHAVES_POSTERIORES)) {
      const sql = readFileSync(new URL(`../../supabase/migrations/${arquivo}`, import.meta.url), 'utf8');
      expect(sql).toContain(`'["${chave}"]'`);
      expect(sql).toContain("cr.id = 'a0000000-0000-0000-0000-000000000001'");
    }
  });

  it('as chaves que substituem o role legado estão no catálogo', () => {
    const chaves = ALL_PERMISSION_KEYS.map((p) => p.key);
    for (const k of ['canApprovePayments', 'canManageMaintenance', 'canManageEmailTemplates', 'canViewAllStockDepart', 'canViewAllNotifications', 'canAdministerQuotations']) {
      expect(chaves).toContain(k);
    }
  });
});
