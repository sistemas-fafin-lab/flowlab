import { Department } from '../types';

// ─── Catálogo de todas as permissões do sistema ───────────────────────────────
export const ALL_PERMISSION_KEYS: { key: string; label: string; group: string; description?: string }[] = [
  { key: 'canViewDashboard', label: 'Visualizar Dashboard', group: 'Dashboard' },
  { key: 'canManageProducts', label: 'Gerenciar Produtos', group: 'Produtos' },
  { key: 'canViewProducts', label: 'Visualizar Produtos', group: 'Produtos' },
  { key: 'canAddProducts', label: 'Adicionar Produtos', group: 'Produtos' },
  { key: 'canEditProducts', label: 'Editar Produtos', group: 'Produtos' },
  { key: 'canDeleteProducts', label: 'Excluir Produtos', group: 'Produtos' },
  { key: 'canViewMovements', label: 'Visualizar Movimentações', group: 'Movimentações' },
  { key: 'canAddMovements', label: 'Adicionar Movimentações', group: 'Movimentações' },
  // Marcação de EPI e Identificação do EPI (CA ou Registro ANVISA) no cadastro de produtos
  // (.scratch/epi-relatorio-mensal/spec.md). Quem só edita produtos vê esses campos, mas não
  // os altera; o trigger products_guard_epi confere a mesma chave.
  { key: 'canManageEpi', label: 'Gerir EPI', group: 'Produtos', description: 'Marcar produtos como EPI e informar o CA ou o Registro ANVISA e a validade.' },
  // ── Estoque Departamental (Fase 5) ───────────────────────────────────────────
  { key: 'canViewStockDepart', label: 'Visualizar Estoque Departamental', group: 'Estoque Departamental' },
  { key: 'canConsumeStockDepart', label: 'Registrar Consumo do Setor', group: 'Estoque Departamental' },
  { key: 'canManageStockPostos', label: 'Gerenciar Estoque dos Postos', group: 'Estoque Departamental' },
  { key: 'canAddStockDepart', label: 'Registrar Entrada Direta no Setor', group: 'Estoque Departamental' },
  { key: 'canViewAllStockDepart', label: 'Ver Estoque de Todos os Setores', group: 'Estoque Departamental' },
  { key: 'canViewRequests', label: 'Visualizar Solicitações', group: 'Solicitações' },
  { key: 'canAddRequests', label: 'Criar Solicitações', group: 'Solicitações' },
  // Aprovar, iniciar cotação, finalizar e ver todos os setores em Solicitações.
  { key: 'canApproveRequests', label: 'Aprovar Solicitações', group: 'Solicitações' },
  // Aprovar, marcar como pago, excluir e ver todos os setores em Pagamentos.
  { key: 'canApprovePayments', label: 'Aprovar Pagamentos', group: 'Solicitações' },
  // Só leitura: ver os pagamentos de todos os setores, sem aprovar, pagar nem excluir.
  { key: 'canViewAllPayments', label: 'Ver Pagamentos de Todos os Setores', group: 'Solicitações' },
  // Aparecer em "Autorizado por" no pedido de pagamento; sem ela, ninguém é o autorizador,
  // nem o próprio solicitante (trigger payment_request_guard).
  { key: 'canAuthorizePayments', label: 'Ser Autorizador de Pagamentos', group: 'Solicitações' },
  // Iniciar, concluir, excluir e ver todos os setores em Manutenção (e os itens de estoque dela).
  { key: 'canManageMaintenance', label: 'Gerenciar Manutenção', group: 'Solicitações' },
  { key: 'canViewExpiration', label: 'Monitorar Vencimentos', group: 'Monitoramento' },
  { key: 'canViewChangelog', label: 'Visualizar Changelog', group: 'Monitoramento' },
  { key: 'canManageUsers', label: 'Gerenciar Usuários', group: 'Administração' },
  { key: 'canDeleteUsers', label: 'Excluir Usuários', group: 'Administração' },
  { key: 'canManageSuppliers', label: 'Gerenciar Fornecedores', group: 'Administração' },
  { key: 'canManageQuotations', label: 'Gerenciar Cotações', group: 'Administração' },
  { key: 'canConfigureRequestPeriods', label: 'Configurar Períodos', group: 'Administração' },
  { key: 'canViewBilling', label: 'Visualizar Faturamento', group: 'Administração' },
  { key: 'canManageBilling', label: 'Gerenciar Contas a Receber', group: 'Administração' },
  // Uma chave de ver por tela do Faturamento (docs/adr/0001-permissoes-faturamento-por-tela.md).
  // canViewBilling continua abrindo todas; estas dão acesso parcial.
  { key: 'canViewFaturas', label: 'Ver Faturas', group: 'Faturamento' },
  { key: 'canViewContasReceber', label: 'Ver Contas a Receber', group: 'Faturamento' },
  { key: 'canViewGlosas', label: 'Ver Glosas e Recursos', group: 'Faturamento' },
  { key: 'canViewIndicadores', label: 'Ver Indicadores do Faturamento', group: 'Faturamento' },
  { key: 'canViewCalendarioEnvios', label: 'Ver Calendário de envios', group: 'Faturamento' },
  // Independente de canManageBilling: gerir o Calendário não dá baixa nem edita título.
  { key: 'canManageCalendarioEnvios', label: 'Gerenciar Calendário de envios', group: 'Faturamento' },
  { key: 'canManageRoles', label: 'Gerenciar Cargos', group: 'Administração' },
  { key: 'canManageEmailTemplates', label: 'Gerenciar Templates de E-mail', group: 'Administração' },
  { key: 'canViewAllNotifications', label: 'Ver Notificações de Todos', group: 'Administração' },
  { key: 'canManageIT', label: 'Gerenciar TI', group: 'Tecnologia' },
  // Gastos de TI (docs/plans/gastos-ti) tem chaves próprias de propósito: canManageIT
  // libera Hub/Board/Mind Map para o time técnico, que não precisa ver contratos e
  // valores — e quem vê os gastos (ex.: Financeiro) não precisa do resto da TI.
  { key: 'canViewGastosTI', label: 'Visualizar Gastos de TI', group: 'Tecnologia' },
  { key: 'canManageGastosTI', label: 'Gerenciar Gastos de TI', group: 'Tecnologia' },
  // EVA, o agente de TI (docs/plans/agente-ti): três chaves separadas (D31). O Início e a
  // leitura da fila de sugestões ficam com canManageIT.
  // - Configurar: abas Membros e Configurações (telefones, liga/desliga, Granola, grupo).
  // - Gestor: cobrar a equipe, avisar o grupo e ver a fila do WhatsApp.
  // - Aprovar: aprovar e rejeitar o que a EVA propõe (D28), na tela e pelo WhatsApp.
  { key: 'canConfigureAgenteTI', label: 'Configurar a EVA (membros, WhatsApp, Granola)', group: 'Tecnologia' },
  { key: 'canManageAgenteTI', label: 'Gestor da EVA (cobrar a equipe, avisar o grupo, ver a fila do WhatsApp)', group: 'Tecnologia' },
  { key: 'canApproveAgenteTI', label: 'Aprovar sugestões da EVA', group: 'Tecnologia' },
  { key: 'canManageWhitelist', label: 'Gerenciar Whitelist', group: 'Administração' },
  // ── Análises Clínicas ──────────────────────────────────────────────────────
  { key: 'canViewAnalisesClinicas', label: 'Visualizar Análises Clínicas', group: 'Análises Clínicas' },
  { key: 'canManageAnalisesClinicas', label: 'Gerenciar Postos e Horários', group: 'Análises Clínicas' },
  { key: 'canManageColetas', label: 'Gerenciar Coletas e Análises', group: 'Análises Clínicas' },
  { key: 'canDeleteAgendamentos', label: 'Cancelar Agendamentos', group: 'Análises Clínicas' },
  { key: 'canEditarAgendamentos', label: 'Editar Agendamentos', group: 'Análises Clínicas' },
  { key: 'canEditarColeta', label: 'Editar coleta finalizada', group: 'Análises Clínicas' },
  { key: 'canCorrigirIdentidade', label: 'Corrigir Identidade de Paciente', group: 'Análises Clínicas' },
  { key: 'canViewTemperatura', label: 'Visualizar Temperaturas (só leitura)', group: 'Análises Clínicas' },
  // ── Cotações (granular) ────────────────────────────────────────────────────
  { key: 'canViewQuotations',      label: 'Visualizar Cotações',              group: 'Cotações' },
  { key: 'canCreateQuotations',    label: 'Criar Cotações',                   group: 'Cotações' },
  { key: 'canAdvanceQuotation',    label: 'Avançar Etapa de Cotação',         group: 'Cotações' },
  { key: 'canRevertQuotation',     label: 'Retornar Etapa de Cotação',        group: 'Cotações' },
  { key: 'canSelectWinnerQuotation', label: 'Selecionar Proposta Vencedora',  group: 'Cotações' },
  { key: 'canSubmitForApproval',   label: 'Submeter Cotação para Aprovação',  group: 'Cotações' },
  { key: 'canConvertQuotation',    label: 'Converter Cotação em Pedido',      group: 'Cotações' },
  { key: 'canCancelQuotation',     label: 'Cancelar Cotação',                 group: 'Cotações' },
  // Título, descrição, justificativa, prioridade, centro de custo e prazos, em qualquer status
  // fora cancelada/rejeitada. Separada de canCreateQuotations para decidir por cargo quem corrige
  // cotação já aprovada; o trigger quotation_guard_info_edit confere a mesma chave.
  { key: 'canEditQuotationInfo',   label: 'Editar informações da cotação',    group: 'Cotações' },
  // Excluir, decidir no lugar do gestor do pedido e aprovar sem limite de alçada.
  { key: 'canAdministerQuotations', label: 'Administrar Cotações',            group: 'Cotações' },
  // ── Sistemas Externos (não é um módulo do FlowLab — apenas usa este
  //    ecossistema de autenticação/permissões para controlar acesso) ─────────
  { key: 'canUseWhatsapp', label: 'Usar WhatsApp', group: 'Sistemas Externos' },
  // ── Qualidade ──────────────────────────────────────────────────────────────
  { key: 'canViewQualidade', label: 'Visualizar Qualidade', group: 'Qualidade' },
  { key: 'canManageQualidade', label: 'Gerenciar Qualidade (curadoria e sincronização)', group: 'Qualidade' },
  // Aba EPIs da Qualidade (.scratch/epi-relatorio-mensal/spec.md): independente de
  // canViewQualidade, para o Estoque gerar os relatórios sem ver o resto da Qualidade.
  { key: 'canViewEpiReport', label: 'Ver relatórios de EPI', group: 'Qualidade', description: 'Abrir a aba EPIs da Qualidade e gerar o Relatório mensal de EPI de cada área.' },
  { key: 'canCloseEpiReport', label: 'Fechar relatórios de EPI', group: 'Qualidade', description: 'Fechar, reabrir (com motivo) e anexar o PDF assinado do Relatório mensal de EPI de cada área.' },
  // Assinar a etapa final dos registros de ocorrência pela Diretoria administrativa
  // (.scratch/qualidade-ocorrencias-tratativa/spec.md). Só o Administrador recebe por migração.
  { key: 'canAssinarOcorrenciasDiretoria', label: 'Assinar ocorrências pela Diretoria', group: 'Qualidade', description: 'Ver os registros de ocorrência na etapa final e assinar pela Diretoria administrativa.' },
  // ── Board (Kanban multi-departamento) ──────────────────────────────────────
  // Visualizar o próprio board não é uma permission: é implícito a qualquer
  // cargo com custom_roles.board_id preenchido (ver domain/resolveBoardAccess).
  { key: 'canManageBoard', label: 'Gerenciar Board do Próprio Cargo', group: 'Board' },
  { key: 'canManageAllBoards', label: 'Gerenciar Todos os Boards', group: 'Board' },
  // ── RH ──────────────────────────────────────────────────────────────────────
  // canViewColaboradores é somente leitura da ficha; escrever (cadastro, dados
  // pessoais, vínculo de usuário, gestor) pede canManageColaboradores
  // (openspec/changes/rh-ficha-colaborador).
  { key: 'canViewColaboradores', label: 'Visualizar Colaboradores', group: 'RH' },
  { key: 'canManageColaboradores', label: 'Gerenciar Colaboradores', group: 'RH' },
  // canManageHolerites é separada de canViewColaboradores de propósito (issue 05):
  // RH pode querer restringir quem sobe/gerencia holerite independente de quem só
  // visualiza/edita o cadastro de colaboradores.
  { key: 'canManageHolerites', label: 'Gerenciar Holerites', group: 'RH' },
  // canViewAllHolerites é somente-leitura: vê a lista completa e baixa qualquer
  // holerite, mas não envia nem remove. Quem tem canManageHolerites já enxerga
  // tudo isso (é um superset), então essa chave só importa pra quem NÃO gerencia.
  { key: 'canViewAllHolerites', label: 'Visualizar Todos os Holerites', group: 'RH' },
  // canViewHoleritesEquipe é escopada: só vê/baixa holerites de colaboradores dos
  // departamentos pelos quais o usuário é responsável (departamento_responsaveis).
  // Ser responsável sem a chave não basta. Não é superset nem subconjunto de
  // canViewAllHolerites — são dois escopos independentes.
  { key: 'canViewHoleritesEquipe', label: 'Visualizar Holerites da Equipe (Responsável)', group: 'RH' },
  // Aba Departamentos: criar/renomear/desativar, aprovador de SC, responsáveis e o
  // departamento de cada colaborador. Leitura dos departamentos é aberta a todos.
  { key: 'canManageDepartamentos', label: 'Gerenciar Departamentos', group: 'RH' },
  // ── Atendimento ─────────────────────────────────────────────────────────────
  // Gerador de Orçamento (.scratch/gerador-orcamento/spec.md): tela, busca, carrinho e
  // Orçamento do cliente. Custo e margem ficam numa chave à parte.
  { key: 'canUseGeradorOrcamento', label: 'Usar Gerador de Orçamento', group: 'Atendimento' },
  // Custo na resposta da lista de preços e PDF interno (custo × venda × margem). Sem ela, o
  // servidor nem consulta o custo. Só o Administrador recebe por padrão (não o "atendente").
  { key: 'canViewGeradorOrcamentoCustos', label: 'Ver custos e margem no Gerador de Orçamento', group: 'Atendimento' },
  // Modo Tabela Colaborador do Gerador (.scratch/tabela-colaborador/spec.md): Valor colaborador
  // dos exames para colaboradores do laboratório. Independente de canUseGeradorOrcamento; o
  // custo continua só com canViewGeradorOrcamentoCustos. Só o Administrador recebe por padrão.
  { key: 'canUseTabelaColaborador', label: 'Usar Tabela Colaborador', group: 'Atendimento' },
  // Supervisão da Central de Atendimento (WhatsApp): etiquetas, respostas rápidas e
  // transferir/assumir conversas. Só o Administrador recebe por padrão (20261106120000).
  {
    key: 'canGerirAtendimento',
    label: 'Supervisionar atendimento (Central WhatsApp)',
    description: 'Criar, editar e excluir etiquetas e respostas rápidas; transferir e assumir conversas.',
    group: 'Atendimento',
  },
  // Resetar senha clínica: troca a senha de um usuário do Laudo Web regravando o cadastro
  // da clínica no site do apLIS (20261111160000). Só o Administrador recebe por padrão.
  {
    key: 'canResetarSenhaClinica',
    label: 'Resetar senha de clínica (Laudo Web)',
    description: 'Trocar a senha de um usuário do Laudo Web de uma clínica no apLIS.',
    group: 'Atendimento',
  },
  // ── Situação de Guias ───────────────────────────────────────────────────────
  // openspec/changes/situacao-de-guias: o Faturamento confere as guias físicas que a Admissão
  // envia (e o Flow abre/conclui as tarefas no apLIS); Admissão e Atendimento só consultam.
  { key: 'canConferirGuias', label: 'Conferir guias (Recebimento de guias)', group: 'Situação de Guias', description: 'Bipar e marcar guias como Recebido, Não recebido ou Devolvido; abre e conclui as tarefas no apLIS.' },
  { key: 'canViewSituacaoGuias', label: 'Consultar Situação das guias', group: 'Situação de Guias', description: 'Ver o que foi enviado e o que o Faturamento conferiu, sem alterar nada.' },
  { key: 'canGerenciarGuias', label: 'Configurar Situação de Guias', group: 'Situação de Guias', description: 'Fontes pagadoras que entram na fila, motivos sugeridos e reimportação de um período.' },
  { key: 'canEnviarGuias', label: 'Enviar guias ao Faturamento (bipar o envio)', group: 'Situação de Guias', description: 'Na Situação das guias, bipar as requisições do Atendimento e enviá-las ao Faturamento.' },
  { key: 'canSupervisionarGuias', label: 'Supervisor do Faturamento: desmarcar guia recebida', group: 'Situação de Guias', description: 'Desfazer um Recebido no Recebimento de guias (os demais só marcam).' },
  // ── Controle de Custos ──────────────────────────────────────────────────────
  // Fora das chaves do Faturamento de propósito: custo e margem são sensíveis e poucos
  // veem (20261026150000). Gerenciar implica ver, na tela e na RLS das tabelas custo_*.
  { key: 'canViewControleCustos', label: 'Visualizar Controle de Custos', group: 'Controle de Custos' },
  { key: 'canManageControleCustos', label: 'Gerenciar Controle de Custos', group: 'Controle de Custos' },
  // ── Site institucional (laboratoriolab.com.br) ──────────────────────────────
  // Não é um módulo do FlowLab: o /admin do site usa este ecossistema de autenticação e
  // permissões, como o WhatsApp em "Sistemas Externos". As chaves são conferidas no servidor
  // do site (Edge Function admin-data e /api/conteudo), não por RLS deste banco. Médicos
  // acessam a área do médico pelo próprio cargo, sem depender destas chaves.
  { key: 'canViewSaudePreventiva', label: 'Acessar Saúde Preventiva no site', group: 'Site institucional', description: 'Ver anamneses, lista de espera e pedidos ao patologista no /admin do site, e mudar o status deles.' },
  { key: 'canManageSite', label: 'Publicar conteúdo do site', group: 'Site institucional', description: 'Editar e publicar sedes, especialidades, convênios, contato e responsável técnico no Painel do Site (/admin).' },
];

// ─── Cargo padrão de todo cadastro novo ───────────────────────────────────────
// UUID fixo do cargo de sistema "Solicitante" (seed em 20260409120000_dynamic_roles_system).
// Todo perfil precisa nascer com um custom_role_id: as permissões vêm só do cargo, no front,
// no servidor e no banco (current_user_has_permission). A coluna legada user_profiles.role não
// conta desde 20261015180000_perm_sem_role_legado; um perfil sem cargo não tem permissão nenhuma.
export const SOLICITANTE_ROLE_ID = 'a0000000-0000-0000-0000-000000000003';

// ─── Departamentos ────────────────────────────────────────────────────────────
export const DEPARTMENTS: Department[] = [
  'Transporte',
  'Estoque',
  'Financeiro',
  'Faturamento',
  'Área técnica',
  'RH',
  'Comercial',
  'Marketing',
  'TI',
  'Atendimento',
  'Diretoria',
  'Copa/Limpeza',
  'Qualidade',
  'Biologia Molecular',
  'Equipe Médica',
] as any;

export const getDepartmentLabel = (department: Department): string => {
  return department as any;
};

// ─── Autorização dinâmica ─────────────────────────────────────────────────────
export const hasPermission = (permissions: string[], permission: string): boolean => {
  return permissions.includes(permission);
};

