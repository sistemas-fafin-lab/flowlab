import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import { ClienteDeDados } from './lib/ClienteDeDados';
import { hasPermission } from './utils/permissions';
// Ficam no pacote principal só o que aparece antes de qualquer tela: login,
// troca de senha obrigatória e a moldura (menu). Cada tela é carregada sob
// demanda, ao abrir a rota; importe aqui só constantes de rota (arquivos
// constants/routes), nunca o index.ts de um módulo, que puxaria as telas dele.
// Login e troca obrigatória de senha só carregam quando aparecem: quem já está logado não baixa.
const Auth = lazy(() => import('./components/Auth'));
const ForcePasswordChange = lazy(() => import('./components/ForcePasswordChange'));
import Layout from './components/Layout';
import { LoadingSpinner } from './components/PageLoadingSkeleton';
import { QUOTATIONS_MANAGER_APPROVALS_PATH } from './modules/quotations/routes';
import { chavesQueAbremTela } from './modules/faturamento/utils/permissoesTelas';
import { GERADOR_ORCAMENTO_PATH } from './modules/gerador-orcamento/constants';
import { RESETAR_SENHA_CLINICA_PATH } from './modules/senha-clinica/constants';
import { RECEBIMENTO_GUIAS_PATH, SITUACAO_GUIAS_PATH } from './modules/guias/constants';

/** O export como componente, com as props dele; never se não for componente. */
type Tela<T> = T extends React.ComponentType<infer P> ? React.ComponentType<P> : never;

/**
 * Tela carregada sob demanda a partir de um export nomeado (o index.ts dos módulos).
 * Mantém as props da tela: prop obrigatória esquecida ou prop que não existe não
 * compila. Limite: uma função comum de um argumento também passa por componente.
 */
function telaSobDemanda<M, K extends keyof M>(
  carregar: () => Promise<M>,
  nome: Tela<M[K]> extends never ? never : K,
) {
  return lazy(async () => ({ default: (await carregar())[nome] as Tela<M[K]> }));
}

// Telas avulsas (export default)
const ResetPassword = lazy(() => import('./components/ResetPassword'));
const Home = lazy(() => import('./components/Home'));
const Dashboard = lazy(() => import('./components/Dashboard'));
const ProductList = lazy(() => import('./components/ProductList'));
const AddProduct = lazy(() => import('./components/AddProduct'));
const MovementHistory = lazy(() => import('./components/MovementHistory'));
const EstoqueDepartamental = lazy(() => import('./components/EstoqueDepartamental'));
const ExpirationMonitor = lazy(() => import('./components/ExpirationMonitor'));
const ProductChangeLog = lazy(() => import('./components/ProductChangeLog'));
const UserManagement = lazy(() => import('./components/UserManagement'));
const SupplierManagement = lazy(() => import('./components/SupplierManagement'));
const RequestPeriodConfig = lazy(() => import('./components/RequestPeriodConfig'));
const RequestHub = lazy(() => import('./components/RequestHub'));
const ITHubDashboard = lazy(() => import('./components/IT/ITHubDashboard'));
const ITProjectDashboard = lazy(() => import('./components/IT/ITProjectDashboard'));
const ITProjectMindMap = lazy(() => import('./pages/IT/ITProjectMindMap'));
const ITRequestManagement = lazy(() => import('./components/IT/ITRequestManagement'));
const ITKanbanBoard = lazy(() => import('./components/IT/ITKanbanBoard'));
const TestKanban = lazy(() => import('./components/IT/TestKanban'));
const CostControlDashboard = lazy(() => import('./pages/CostControlDashboard'));
const NotificationAdminPanel = telaSobDemanda(() => import('./components/NotificationAdminPanel'), 'NotificationAdminPanel');
const MaintenanceRequestManagement = telaSobDemanda(() => import('./components/MaintenanceRequest'), 'MaintenanceRequestManagement');

// Telas dos módulos (export nomeado no index.ts de cada um)
const carregarQuotations = () => import('./modules/quotations');
const QuotationManagementPage = telaSobDemanda(carregarQuotations, 'QuotationManagementPage');
const ManagerApprovalsPage = telaSobDemanda(carregarQuotations, 'ManagerApprovalsPage');

const MessagingProviderSettings = telaSobDemanda(() => import('./modules/messaging'), 'MessagingProviderSettings');
const PagamentosPage = telaSobDemanda(() => import('./modules/pagamentos'), 'PagamentosPage');
const RequestManagement = telaSobDemanda(() => import('./modules/solicitacoes'), 'GestaoDeSolicitacoes');

const carregarFaturamento = () => import('./modules/faturamento');
const FaturasDashboard = telaSobDemanda(carregarFaturamento, 'FaturasDashboard');
const ContasReceberPage = telaSobDemanda(carregarFaturamento, 'ContasReceberPage');
const GlosasRecursos = telaSobDemanda(carregarFaturamento, 'GlosasRecursos');
const IndicadoresFaturamento = telaSobDemanda(carregarFaturamento, 'IndicadoresFaturamento');
const CalendarioEnvios = telaSobDemanda(carregarFaturamento, 'CalendarioEnvios');

const carregarAnalises = () => import('./modules/analises-clinicas');
const AgendamentosPage = telaSobDemanda(carregarAnalises, 'AgendamentosPage');
const PostosPage = telaSobDemanda(carregarAnalises, 'PostosPage');
const PainelColetasPage = telaSobDemanda(carregarAnalises, 'PainelColetasPage');
const TemperaturaEquipamentosPage = telaSobDemanda(carregarAnalises, 'TemperaturaEquipamentosPage');
const CulturasPage = telaSobDemanda(carregarAnalises, 'CulturasPage');
const RecoletasPage = telaSobDemanda(carregarAnalises, 'RecoletasPage');
const LaudosPage = telaSobDemanda(carregarAnalises, 'LaudosPage');
const IndicadoresPage = telaSobDemanda(carregarAnalises, 'IndicadoresPage');
const EnvioApoioPage = telaSobDemanda(carregarAnalises, 'EnvioApoioPage');
const CorrecaoIdentidadePage = telaSobDemanda(carregarAnalises, 'CorrecaoIdentidadePage');

const carregarQualidade = () => import('./modules/qualidade');
const QualidadeProviders = telaSobDemanda(carregarQualidade, 'QualidadeProviders');
const QualidadeDashboardPage = telaSobDemanda(carregarQualidade, 'QualidadeDashboardPage');
const OcorrenciasPage = telaSobDemanda(carregarQualidade, 'OcorrenciasPage');
const MinhasOcorrenciasPage = telaSobDemanda(carregarQualidade, 'MinhasOcorrenciasPage');
const CortesiasPage = telaSobDemanda(carregarQualidade, 'CortesiasPage');
const CortesiasCotasPage = telaSobDemanda(carregarQualidade, 'CortesiasCotasPage');
const IhqPage = telaSobDemanda(carregarQualidade, 'IhqPage');
const CancerPage = telaSobDemanda(carregarQualidade, 'CancerPage');
const QualidadeIndicadoresPage = telaSobDemanda(carregarQualidade, 'IndicadoresPage');
const RiscosDashboardPage = telaSobDemanda(carregarQualidade, 'RiscosDashboardPage');
const RiscosMatrizPage = telaSobDemanda(carregarQualidade, 'RiscosMatrizPage');
const ContingenciasPage = telaSobDemanda(carregarQualidade, 'ContingenciasPage');
const CorrelacaoRiscosOcorrenciasPage = telaSobDemanda(carregarQualidade, 'CorrelacaoRiscosOcorrenciasPage');
const MedidasDisciplinaresPage = telaSobDemanda(carregarQualidade, 'MedidasDisciplinaresPage');
const QualidadeEpisPage = telaSobDemanda(carregarQualidade, 'EpisPage');

const BoardPage = telaSobDemanda(() => import('./modules/board'), 'BoardPage');

const carregarRh = () => import('./modules/rh');
const ColaboradoresPage = telaSobDemanda(carregarRh, 'ColaboradoresPage');
const DepartamentosPage = telaSobDemanda(carregarRh, 'DepartamentosPage');
const HoleritesPage = telaSobDemanda(carregarRh, 'HoleritesPage');
const MeuPerfilPage = telaSobDemanda(carregarRh, 'MeuPerfilPage');

const carregarGastosTi = () => import('./modules/gastos-ti');
const FinopsDashboardPage = telaSobDemanda(carregarGastosTi, 'FinopsDashboardPage');
const DespesasPage = telaSobDemanda(carregarGastosTi, 'DespesasPage');
const MesAMesPage = telaSobDemanda(carregarGastosTi, 'MesAMesPage');
const OrcamentoPage = telaSobDemanda(carregarGastosTi, 'OrcamentoPage');

const GeradorOrcamentoPage = telaSobDemanda(() => import('./modules/gerador-orcamento'), 'GeradorOrcamentoPage');
const ResetarSenhaClinicaPage = telaSobDemanda(() => import('./modules/senha-clinica'), 'ResetarSenhaClinicaPage');

const carregarGuias = () => import('./modules/guias');
const RecebimentoGuiasPage = telaSobDemanda(carregarGuias, 'RecebimentoGuiasPage');
const SituacaoGuiasPage = telaSobDemanda(carregarGuias, 'SituacaoGuiasPage');

const carregarEva = () => import('./modules/eva');
const EvaHomePage = telaSobDemanda(carregarEva, 'EvaHomePage');
const EvaSugestoesPage = telaSobDemanda(carregarEva, 'EvaSugestoesPage');
const EvaReunioesPage = telaSobDemanda(carregarEva, 'EvaReunioesPage');
const EvaMembrosPage = telaSobDemanda(carregarEva, 'EvaMembrosPage');
const EvaPermissoesPage = telaSobDemanda(carregarEva, 'EvaPermissoesPage');
const EvaConfiguracoesPage = telaSobDemanda(carregarEva, 'EvaConfiguracoesPage');
const EvaRotinasPage = telaSobDemanda(carregarEva, 'EvaRotinasPage');

// Protected Route Component
const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  permission?: string;
  anyOf?: string[];
  permissions: string[];
}> = ({ children, permission, anyOf, permissions }) => {
  const denied =
    (permission && !hasPermission(permissions, permission)) ||
    (anyOf && anyOf.length > 0 && !anyOf.some((p) => hasPermission(permissions, p)));
  if (denied) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <h3 className="text-lg font-medium text-red-800 mb-2">Acesso Negado</h3>
        <p className="text-red-600">Você não tem permissão para acessar esta página.</p>
      </div>
    );
  }
  return <>{children}</>;
};

// Componente interno que gerencia as rotas autenticadas
const AuthenticatedApp: React.FC = () => {
  const { user, userProfile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <Auth />
      </Suspense>
    );
  }

  // Conta criada por admin ainda usando a senha temporária do e-mail: nada do
  // sistema é montado antes da troca. A própria troca limpa a flag e derruba
  // esta tela (ver ForcePasswordChange).
  if (user.user_metadata?.must_change_password === true) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <ForcePasswordChange />
      </Suspense>
    );
  }

  const userPermissions = userProfile?.permissions || [];

  return (
    <ClienteDeDados usuarioId={user.id}>
      <Layout>
        <Suspense fallback={<LoadingSpinner />}>
        <Routes>
          {/* Página inicial */}
          <Route path="/" element={<Home />} />

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute permission="canViewDashboard" permissions={userPermissions}>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/products"
          element={
            <ProtectedRoute permission="canViewProducts" permissions={userPermissions}>
              <ProductList />
            </ProtectedRoute>
          }
        />
        <Route
          path="/add-product"
          element={
            <ProtectedRoute permission="canAddProducts" permissions={userPermissions}>
              <AddProduct />
            </ProtectedRoute>
          }
        />
        <Route
          path="/movements"
          element={
            <ProtectedRoute permission="canViewMovements" permissions={userPermissions}>
              <MovementHistory />
            </ProtectedRoute>
          }
        />
        <Route
          path="/estoque-departamental"
          element={
            <ProtectedRoute permission="canViewStockDepart" permissions={userPermissions}>
              <EstoqueDepartamental />
            </ProtectedRoute>
          }
        />
        <Route
          path="/requests"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <RequestHub />
            </ProtectedRoute>
          }
        />
        <Route
          path="/requests/purchases"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <RequestManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/requests/payments"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <PagamentosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/requests/maintenance"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <MaintenanceRequestManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/expiration"
          element={
            <ProtectedRoute permission="canViewExpiration" permissions={userPermissions}>
              <ExpirationMonitor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/changelog"
          element={
            <ProtectedRoute permission="canViewChangelog" permissions={userPermissions}>
              <ProductChangeLog />
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute permission="canManageUsers" permissions={userPermissions}>
              <UserManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/suppliers"
          element={
            <ProtectedRoute permission="canManageSuppliers" permissions={userPermissions}>
              <SupplierManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/quotations"
          element={
            <ProtectedRoute permission="canManageQuotations" permissions={userPermissions}>
              <QuotationManagementPage />
            </ProtectedRoute>
          }
        />
        {/* Aprovação do gestor do pedido: só login, sem canManageQuotations */}
        <Route path={QUOTATIONS_MANAGER_APPROVALS_PATH} element={<ManagerApprovalsPage />} />
        <Route
          path="/request-periods"
          element={
            <ProtectedRoute permission="canConfigureRequestPeriods" permissions={userPermissions}>
              <RequestPeriodConfig />
            </ProtectedRoute>
          }
        />
        <Route
          path="/messaging-settings"
          element={
            <ProtectedRoute permission="canManageUsers" permissions={userPermissions}>
              <MessagingProviderSettings />
            </ProtectedRoute>
          }
        />
        <Route
          path="/system/notifications"
          element={
            <ProtectedRoute permission="canManageUsers" permissions={userPermissions}>
              <NotificationAdminPanel />
            </ProtectedRoute>
          }
        />
        {/* Cost Control */}
        <Route
          path="/cost-control"
          element={
            <ProtectedRoute anyOf={['canViewControleCustos', 'canManageControleCustos']} permissions={userPermissions}>
              <CostControlDashboard />
            </ProtectedRoute>
          }
        />

        {/* Faturamento Routes — canViewBilling ou a chave da tela (ADR 0001) */}
        <Route
          path="/faturamento/faturas"
          element={
            <ProtectedRoute anyOf={chavesQueAbremTela('faturas')} permissions={userPermissions}>
              <FaturasDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/faturamento/recebimentos"
          element={
            <ProtectedRoute anyOf={chavesQueAbremTela('contasReceber')} permissions={userPermissions}>
              <ContasReceberPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/faturamento/glosas"
          element={
            <ProtectedRoute anyOf={chavesQueAbremTela('glosas')} permissions={userPermissions}>
              <GlosasRecursos />
            </ProtectedRoute>
          }
        />
        <Route
          path="/faturamento/indicadores"
          element={
            <ProtectedRoute anyOf={chavesQueAbremTela('indicadores')} permissions={userPermissions}>
              <IndicadoresFaturamento />
            </ProtectedRoute>
          }
        />
        <Route
          path="/faturamento/calendario"
          element={
            <ProtectedRoute anyOf={chavesQueAbremTela('calendarioEnvios')} permissions={userPermissions}>
              <CalendarioEnvios />
            </ProtectedRoute>
          }
        />
        {/* Situação de Guias (openspec/changes/situacao-de-guias) */}
        <Route
          path={RECEBIMENTO_GUIAS_PATH}
          element={
            <ProtectedRoute permission="canConferirGuias" permissions={userPermissions}>
              <RecebimentoGuiasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={SITUACAO_GUIAS_PATH}
          element={
            <ProtectedRoute anyOf={['canViewSituacaoGuias', 'canConferirGuias', 'canGerenciarGuias', 'canEnviarGuias']} permissions={userPermissions}>
              <SituacaoGuiasPage />
            </ProtectedRoute>
          }
        />
        {/* Análises Clínicas — Agendamento */}
        <Route
          path="/analises-clinicas/agendamentos"
          element={
            <ProtectedRoute permission="canViewAnalisesClinicas" permissions={userPermissions}>
              <AgendamentosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/postos"
          element={
            <ProtectedRoute permission="canManageAnalisesClinicas" permissions={userPermissions}>
              <PostosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/coletas"
          element={
            <ProtectedRoute permission="canManageColetas" permissions={userPermissions}>
              <PainelColetasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/temperatura"
          element={
            <ProtectedRoute anyOf={['canViewTemperatura', 'canManageColetas']} permissions={userPermissions}>
              <TemperaturaEquipamentosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/culturas"
          element={
            <ProtectedRoute permission="canManageColetas" permissions={userPermissions}>
              <CulturasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/recoletas"
          element={
            <ProtectedRoute permission="canManageColetas" permissions={userPermissions}>
              <RecoletasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/laudos"
          element={
            <ProtectedRoute permission="canManageColetas" permissions={userPermissions}>
              <LaudosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/envio-alvaro"
          element={
            <ProtectedRoute permission="canManageColetas" permissions={userPermissions}>
              <EnvioApoioPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/correcao-identidade"
          element={
            <ProtectedRoute permission="canCorrigirIdentidade" permissions={userPermissions}>
              <CorrecaoIdentidadePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analises-clinicas/indicadores"
          element={
            <ProtectedRoute permission="canViewAnalisesClinicas" permissions={userPermissions}>
              <IndicadoresPage />
            </ProtectedRoute>
          }
        />
        {/* Minhas ocorrências: só login; quem vê o quê decide o banco (RLS e qa_oc_*) */}
        <Route
          path="/minhas-ocorrencias"
          element={
            <QualidadeProviders>
              <MinhasOcorrenciasPage />
            </QualidadeProviders>
          }
        />
        {/* Qualidade Routes */}
        <Route
          path="/qualidade"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <QualidadeDashboardPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/ocorrencias"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <OcorrenciasPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/cortesias"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <CortesiasPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/cortesias/cotas"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <CortesiasCotasPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/ihq"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <IhqPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/cancer"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <CancerPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/indicadores"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <QualidadeIndicadoresPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/riscos"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <RiscosDashboardPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/riscos/matriz"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <RiscosMatrizPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route path="/qualidade/riscos/mapa" element={<Navigate to="/qualidade/riscos/matriz" replace />} />
        <Route
          path="/qualidade/riscos/contingencias"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <ContingenciasPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/riscos/medidas"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <MedidasDisciplinaresPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        <Route
          path="/qualidade/riscos/correlacao"
          element={
            <ProtectedRoute anyOf={['canViewQualidade', 'canManageQualidade']} permissions={userPermissions}>
              <QualidadeProviders>
                <CorrelacaoRiscosOcorrenciasPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        {/* Aba EPIs: só com "Ver relatórios de EPI", independente de canViewQualidade. */}
        <Route
          path="/qualidade/epis"
          element={
            <ProtectedRoute permission="canViewEpiReport" permissions={userPermissions}>
              <QualidadeProviders>
                <QualidadeEpisPage />
              </QualidadeProviders>
            </ProtectedRoute>
          }
        />
        {/* Board (Kanban multi-departamento) — gate de acesso é interno ao
            componente (depende de custom_roles.board_id, não só de uma
            permission string), por isso não usa <ProtectedRoute>. */}
        <Route path="/board" element={<BoardPage />} />
        {/* RH Routes */}
        <Route
          path="/rh/colaboradores"
          element={
            <ProtectedRoute permission="canViewColaboradores" permissions={userPermissions}>
              <ColaboradoresPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/rh/departamentos"
          element={
            <ProtectedRoute permission="canManageDepartamentos" permissions={userPermissions}>
              <DepartamentosPage />
            </ProtectedRoute>
          }
        />
        {/* Gestão/consulta de holerites; o autoatendimento do colaborador fica
            em /meu-perfil (rh-meu-perfil). */}
        <Route
          path="/rh/holerites"
          element={
            <ProtectedRoute anyOf={['canManageHolerites', 'canViewAllHolerites', 'canViewHoleritesEquipe']} permissions={userPermissions}>
              <HoleritesPage />
            </ProtectedRoute>
          }
        />
        {/* Meu perfil: qualquer usuário autenticado (o conteúdo é o próprio colaborador). */}
        <Route path="/meu-perfil" element={<MeuPerfilPage />} />
        {/* Atendimento. Gerador: modo Particular (canUseGeradorOrcamento) e/ou Tabela Colaborador (canUseTabelaColaborador). */}
        <Route
          path={GERADOR_ORCAMENTO_PATH}
          element={
            <ProtectedRoute anyOf={['canUseGeradorOrcamento', 'canUseTabelaColaborador']} permissions={userPermissions}>
              <GeradorOrcamentoPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={RESETAR_SENHA_CLINICA_PATH}
          element={
            <ProtectedRoute permission="canResetarSenhaClinica" permissions={userPermissions}>
              <ResetarSenhaClinicaPage />
            </ProtectedRoute>
          }
        />
        {/* IT Module Routes */}
        {/* EVA, o agente de TI (docs/plans/agente-ti). O Início é da equipe de TI.
            Sugestões e Reuniões abrem para a equipe, quem aprova e quem configura; Membros,
            Permissões e Configurações, só para quem configura (canConfigureAgenteTI, D31, D33). */}
        <Route
          path="/it/inicio"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <EvaHomePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva"
          element={
            <ProtectedRoute anyOf={['canManageIT', 'canApproveAgenteTI', 'canConfigureAgenteTI']} permissions={userPermissions}>
              <EvaSugestoesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva/reunioes"
          element={
            <ProtectedRoute anyOf={['canManageIT', 'canApproveAgenteTI', 'canConfigureAgenteTI']} permissions={userPermissions}>
              <EvaReunioesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva/rotinas"
          element={
            <ProtectedRoute anyOf={['canManageAgenteTI', 'canConfigureAgenteTI']} permissions={userPermissions}>
              <EvaRotinasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva/membros"
          element={
            <ProtectedRoute permission="canConfigureAgenteTI" permissions={userPermissions}>
              <EvaMembrosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva/permissoes"
          element={
            <ProtectedRoute permission="canConfigureAgenteTI" permissions={userPermissions}>
              <EvaPermissoesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/eva/configuracoes"
          element={
            <ProtectedRoute permission="canConfigureAgenteTI" permissions={userPermissions}>
              <EvaConfiguracoesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/dashboard"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <ITHubDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/projects"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <ITProjectDashboard projectId={null} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/projects/:projectId"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <ITProjectDashboardWithParams />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/mindmap"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <ITProjectMindMap />
            </ProtectedRoute>
          }
        />
        <Route
          path="/requests/it"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <ITRequestManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/kanban"
          element={
            <ProtectedRoute permission="canManageIT" permissions={userPermissions}>
              <ITKanbanBoard />
            </ProtectedRoute>
          }
        />
        {/* Gastos de TI — chaves próprias, independentes de canManageIT
            (docs/plans/gastos-ti). Quem só gerencia também enxerga, por isso anyOf. */}
        <Route
          path="/it/gastos"
          element={
            <ProtectedRoute anyOf={['canViewGastosTI', 'canManageGastosTI']} permissions={userPermissions}>
              <FinopsDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/gastos/despesas"
          element={
            <ProtectedRoute anyOf={['canViewGastosTI', 'canManageGastosTI']} permissions={userPermissions}>
              <DespesasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/gastos/mes-a-mes"
          element={
            <ProtectedRoute anyOf={['canViewGastosTI', 'canManageGastosTI']} permissions={userPermissions}>
              <MesAMesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/it/gastos/orcamento"
          element={
            <ProtectedRoute anyOf={['canViewGastosTI', 'canManageGastosTI']} permissions={userPermissions}>
              <OrcamentoPage />
            </ProtectedRoute>
          }
        />
        {/* Legacy route - redirects to new hub */}
        <Route
          path="/payment-requests"
          element={
            <ProtectedRoute permission="canViewRequests" permissions={userPermissions}>
              <PagamentosPage />
            </ProtectedRoute>
          }
        />
      </Routes>
        </Suspense>
    </Layout>
    </ClienteDeDados>
  );
};

// Wrapper para ler projectId da URL
const ITProjectDashboardWithParams: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  return <ITProjectDashboard projectId={projectId ?? null} />;
};

function App() {
  return (
    <Router future={{
      v7_startTransition: true,
      v7_relativeSplatPath: true,
    }}>
      <Suspense fallback={<LoadingSpinner />}>
      <Routes>
        {/* Rota pública para redefinição de senha - deve ficar FORA da verificação de autenticação */}
        <Route path="/reset-password" element={<ResetPassword />} />

        {/* Rota de teste - sem Layout */}
        <Route path="/test-kanban" element={<TestKanban />} />

        {/* Todas as outras rotas passam pelo componente de autenticação */}
        <Route path="/*" element={<AuthenticatedApp />} />
      </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
