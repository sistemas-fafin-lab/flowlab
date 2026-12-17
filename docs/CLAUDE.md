# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Flow LAB is a comprehensive enterprise inventory and request management system built with React, TypeScript, Supabase, and Vite. It manages product inventory, stock movements, various request types (purchase, payment, maintenance, IT), quotations, billing, and user permissions in a Brazilian Portuguese interface.

## Common Development Commands

### Development
- `npm run dev` - Start Vite development server
- `npm run dev:vite` - Alternative Vite dev command
- `npm run dev:api` - Start Vercel dev server (only needed to mimic the Vercel runtime; `npm run dev` already serves `/api/*`)
- `npm run build` - Build for production
- `npm run preview` - Preview production build locally
- `npm run lint` - Run ESLint

### Database
- Database migrations are in `supabase/migrations/` with format `YYYYMMDDHHMMSS_description.sql`
- Run migrations via Supabase dashboard or CLI: `supabase db push` (production, the CLI-linked project)
- Test database ("FlowLab - test"): access via transaction pooler, schema state and how to apply migrations there (not `db push`) in `docs/guides/BANCO_DE_TESTE.md`

### Environment Setup
- Copy `.env.example` to `.env` and configure Supabase credentials
- For Vercel deployment, set environment variables in Vercel dashboard
- Required: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- Optional analytics: `UMAMI_BASE_URL`, `UMAMI_USER`, `UMAMI_PASS`, `UMAMI_TIMEZONE`

## High-Level Architecture

### Authentication & Authorization

Permissions come only from the user's custom role (cargo), in the front end, the API and RLS alike:

- Tables: `custom_roles` and `user_profiles` (with `custom_role_id`)
- A cargo's `permissions` array holds keys from `ALL_PERMISSION_KEYS`; the "Administrador" cargo carries the whole catalog
- A user with no cargo has no permissions. The `role` column on `user_profiles` grants nothing — never gate on it
- Permission checking via `hasPermission(permissions: string[], permission: string)` in `src/utils/permissions.ts`; in SQL, `public.current_user_has_permission('<key>')`

**Auth Flow**:
1. `AuthProvider` in `src/contexts/AuthContext.tsx` manages session state (`useAuth()` in `src/hooks/useAuth.ts` re-exports it)
2. On auth change, loads user profile with custom role data from Supabase
3. Routes protected by `<ProtectedRoute>` component in `App.tsx`
4. Permissions checked before accessing protected routes

### Modular Architecture

The application uses a **bounded context** approach with isolated modules:

**Modules Structure** (`src/modules/`):
- `quotations/` - Complete quotation workflow with state machine
- `messaging/` - WhatsApp/messaging integration infrastructure  
- `faturamento/` - Billing/invoicing module. Contas a Receber screens that queried the database directly now use react-query (ADR 0002): `useSugestoesFiltrosReceber` (lote/nota autocomplete in `FiltrosReceber` via `queryClient.fetchQuery` on the field's debounce, keys `['faturamento', 'sugestoes-lotes' | 'sugestoes-notas', termo]`, ILIKE escaped by `utils/buscaLike.ts` `padraoContem`) and `useAgingDetalhe` (`['faturamento', 'aging-detalhe', filtros]`, `AgingDetalheModal`); authenticated `/api/faturamento/*` calls go through `chamarApi` (`hooks/useContasReceber.ts`). Pure rules with tests in `utils/filtrosReceber.ts` and `utils/agingDetalhe.ts`. No `.tsx` in the module imports `supabase`
- `rh/` - HR (colaboradores, departamentos, holerites, Meu perfil). Holerite upload (`EnviarHoleritesSection`) uses react-query mutations in `hooks/useEnvioHolerites.ts` (upload + `holerites-preview`, cancel removing `_tmp/<uuid>.pdf`, `holerites-confirmar` invalidating `['rh', 'holerites']`); storage access to the private bucket `colaborador-holerites` lives in `holeritesStorage.ts`. PDF parsing runs server-side (`api/_lib/handlers/rh-holerites-*.ts`). No `.tsx` in the module imports `supabase`
- `analises-clinicas/` - Clinical analysis scheduling, collections, cultures, reports, and lab-apoio queue. Direct database queries from screens (`LaudosPage`, `RecoletasPage`, `CulturasPage`, `ApoioImportarAgendamentoModal`, `PainelColetasPage`, `EnvioApoioPage`) now go through react-query hooks (ADR 0002): shared `useExamesAtivos` (`['analises-clinicas', 'exames', 'ativos']`), `useExamesDoAgendamento` (`['analises-clinicas', 'agendamento-exames', agendamentoId]`) + `useAlternarExameConcluido` (invalidating the exam key and refetching laudos for trigger `trg_ac_exame_concluido_sync`), `useAgendamentosParaNovoLaudo` (`['analises-clinicas', 'agendamentos-para-laudo']`) + `useInvalidarAgendamentosParaNovoLaudo`, `useAgendamentosLabhubRecentes` (`['analises-clinicas', 'agendamentos-labhub', 'recentes']`), and `useAgendamentosApoioResumo` (`['analises-clinicas', 'agendamentos-apoio']`). `useDocumentosAgendamento` intentionally stays uncached (LAB-HUB signed URLs expire in ~15 min). Pure domain rules with unit tests live in `domain/` (`datas.ts`, `exames.ts`, `laudos.ts`, `recoletas.ts`, `culturas.ts`, `apoioImportacao.ts`). No `.tsx` file in the module imports `supabase` (legacy hooks `useLaudos`, `useRecoletas`, `useCulturas`, `usePostos`, etc. stay as-is)
- `qualidade/` - Quality module (Ocorrências, Cortesias, IHQ, Registro de Câncer) — ported from a separate project (flowlab-qualidade); `/api/qualidade/*` dispatcher/handlers and `cancerRegras.ts` are implemented (`api/qualidade/[action].ts`, `api/_lib/qualidade/`), but the LIS-side identification of Cortesias authorizations and IHQ requests relies on documented best-effort heuristics — see the caveats in `api/_lib/qualidade/bdLabQualidade.ts` and `.scratch/qualidade/issues/`
- `gastos-ti/` - IT spend control (Gastos de TI): expenses with recurrence, month-by-month actuals and a FinOps dashboard under `/it/gastos`, gated by its own keys `canViewGastosTI`/`canManageGastosTI` (not `canManageIT`). Plan and decisions in `docs/plans/gastos-ti/PLANO_GASTOS_TI.md`; issues in `.scratch/gastos-ti/issues/`
- `gerador-orcamento/` - Gerador de Orçamento (área Atendimento, `/atendimento/gerador-orcamento`): busca de exames da lista de preços Particular, carrinho e PDF do Orçamento do cliente, gated by `canUseGeradorOrcamento`. Prices come from `GET /api/atendimento/gerador-orcamento-precos` (session JWT); cost is queried and returned only with `canViewGeradorOrcamentoCustos`, which also unlocks the internal PDF (cost × price × margin). "Ler pedido médico": the browser uploads photos/PDFs (≤5, ≤10MB) to the private bucket `atendimento-pedidos-medicos` under `<user id>/`, and `POST /api/atendimento/gerador-orcamento-pedido-medico` reads them with Gemini (prompt versioned in `api/_lib/atendimento/promptPedidoMedico.ts`), matches the exams to the list of the mode sent in the body (`modo`: `particular`, the default, gated by `canUseGeradorOrcamento`; `colaborador`, gated by `canUseTabelaColaborador`, against the Tabela Colaborador list with each matched item's `precoColaborador`) and deletes the files, on success or failure. In the colaborador mode only exams with Valor colaborador go to the cart; "consultar a gestão" ones are listed apart with the reason. Modo **Tabela Colaborador** (`canUseTabelaColaborador`, independent of `canUseGeradorOrcamento`; with both keys the page toggles Particular/Colaborador): `GET /api/atendimento/tabela-colaborador-precos` returns every Controle de Custos exam with cost or Particular price (including uso interno) with the Valor colaborador computed server-side (`precoColaborador` in `domain/tabelaColaborador.ts`, parameters from `custo_tabela_colaborador_parametros` read on each call); no volume discount; cost only with `canViewGeradorOrcamentoCustos`. Spec and issues in `.scratch/gerador-orcamento/` and `.scratch/tabela-colaborador/`
- `solicitacoes/` - Solicitações (SC/SM): the Período de solicitações, the chat, the delivery forecast (`usePrevisaoDeEntrega`) and the stock withdrawal (pure rules + react-query hooks + `services/`). The chat's hooks (`useMensagensDaSolicitacao`, `useNaoLidasPorSolicitacao`) keep the cache current through Supabase Realtime, writing each event with `setQueryData` (the exception recorded in ADR 0002); the list's unread counter is one query and one Realtime channel for the whole list. Open and leave Realtime channels with `assinar` and write events into the cache with `mudarNoCache` (`src/lib/realtimeNoCache.ts`): it leaves with `channel.unsubscribe()`, never `supabase.removeChannel` (that drops every channel in realtime-js 2.11.10, `.scratch/refactor/issues/29`). The checks against a duplicate withdrawal (`lerSituacaoParaBaixa` + the pure `motivoParaBarrarBaixa`, `lerSolicitacaoNaConfirmacao`), the Identificação do EPI copy and the receiver's signature are service functions in `services/baixa.ts` that always read the database, never the cache (ADR 0002). The management screen is `components/gestao/GestaoDeSolicitacoes` (exported by the module index, loaded with `telaSobDemanda`), split into filters, list, card, new-request form and modals (`.scratch/refactor/issues/24`); it does not call the database, and its list and actions come from `useInventory` (react-query, `.scratch/refactor/issues/15`). Its rules are pure functions with tests in `domain/`: list and status filters (`filtros.ts`), who can decide/quote/finalize (`acoes.ts`, formerly `src/utils/requestActions.ts`), `podeAbrirSolicitacao` (`periodo.ts`), withdrawal origin and transfer to the sector (`retirada.ts`), CSV and copy-to-spreadsheet export (`exportacao.ts`) and attachment type/size (`anexos.ts`)
- `produtos/` - Produtos: Categorias de produto (`useCategoriasDeProduto`, key `['produtos', 'categorias']`, plus pure `categoriasDistintas`/`categoriasParaCadastro`) shared by Solicitações, ProductList and AddProduct, and spreadsheet import (`services/importacao.ts` `importarProdutos` + pure `domain/importacaoPlanilha.ts`). `ProductList` and `AddProduct` no longer call the database directly (catalog/stock actions come from `useInventory`)
- `estoque/` - Estoque: keys and pure rules behind `useInventory` (`src/hooks/useInventory.ts`, the hook 13 screens use for products, movements, locations, change logs, requests, suppliers and quotations). Each dataset is its own query (`chavesInventario`: `['estoque', 'produtos' | 'movimentacoes' | 'locais' | 'alteracoes' | 'cotacoes']`, `['solicitacoes', 'lista']`, `['fornecedores', 'lista']`), turned on by the screen's `include` and shared by screens mounted together; module-level empty arrays keep references stable, and `loading` comes only from `isPending`. Writes stay `async` functions with the old signatures and invalidate on success, including other modules' keys (`['produtos', 'categorias']`, `['home', 'contadores']`, `['solicitacoes', 'previsao-de-entrega']`); compound writes read lists with `getQueryData` at write time. Pure rules with tests in `domain/` (`mapeadores.ts` row → domain mappers, `metricas.ts` Dashboard metrics taking `agora`, `reposicao.ts`, `saldos.ts`)
- `pagamentos/` - Pagamentos (Central de Solicitações de pagamento): `usePaymentRequest` reads `['pagamentos', 'solicitacoes']` (`chavesPagamentos`) through react-query (`.scratch/refactor/issues/16`), with pure `mapPaymentRequestRow` (including the legacy `attachment_url`/`attachment_name` fallback) and `montarPatchStatusPagamento` in `domain/pedidos.ts`. `getPedidosCountToday` (`rpc('payment_requests_criados_entre')`, which numbers the day's code) always reads the database, never the cache. `createPedido` returns its result without throwing; the status/authorization/delete writes throw `Error` and invalidate the list
- `manutencao/` - Manutenção: key `chavesManutencao.solicitacoes` (`['manutencao', 'solicitacoes']`) and pure rules with tests (`mapMaintenanceRequestRow`, `mapMaintenanceInventoryItemRow`, `montarPatchStatusManutencao`) behind `useMaintenanceRequest` (`src/hooks/useMaintenanceRequest.ts`, react-query since `.scratch/refactor/issues/16`). Its writes keep returning `{ success, error }` without throwing; registering material for a maintenance also invalidates `['estoque', 'movimentacoes']`, `['estoque', 'produtos']` and `['home', 'contadores']`. The screen stays in `src/components/MaintenanceRequest`
- `home/` - Home: card counters (`useContadoresDaHome`, key `['home', 'contadores', departamento]`) for pending/approved requests and low-stock/expiring products, with pure cutoff dates in `domain/datasDeCorte.ts`; `Home.tsx` no longer calls the database directly
- `menu/` - Menu lateral: `module_categories` read/save hooks (`useCategoriasDoMenu`, `useSalvarCategoriasDoMenu`, key `['menu', 'categorias']`), imported directly by `Layout.tsx` from `hooks/useCategoriasDoMenu.ts` (never through a module index with screens, Phase 1 bundle rule)
- `notificacoes/` - Notificações: the e-mail templates, what the admin panel (`/system/notifications`) reads, and the pure rules of the bell's list, through react-query hooks. The template manager and the panel share one query (`['notificacoes', 'templates']`) that every create/edit/delete invalidates; `templateEscolhido` keeps the panel's chosen template valid when the manager deletes or renames it. The Central de notificações (`src/hooks/useNotificationCenter.ts`) reads `['notificacoes', 'central', userId]` (shared by every mounted `NotificationBell`; `Layout` mounts two at once) and keeps it current through Realtime with `setQueryData` by the pure `inserirNotificacao`/`atualizarNotificacao`/`marcarNotificacaoComoLida`/`marcarTodasComoLidas` in `domain/central.ts`; call it without `userId` when you only need `sendNotification` (no query, no channel). Sending invalidates `['notificacoes', 'ultimas-enviadas']`. The screens (`NotificationAdminPanel`, `TemplateManagerModal`, `NotificationBell`) still live in `src/components`, and the API's e-mail function reads the templates server-side on its own
- `usuarios/` - Usuários: profiles with CPFs (`useUsuarios`, key `['usuarios', 'lista']`, joining `user_profiles` + `usuarios_cpfs` via pure `juntarUsuariosComCpfs` — only for `canManageUsers` screens), on-demand `login_aplis` (`useLoginAplis`, key `['usuarios', id, 'login-aplis']`), account mutations (`deactivate_user`, `reactivate_user`, `soft_delete_user`, `change_user_email`, `definir_login_aplis`), the edit save service (`salvarEdicaoUsuario` + pure `mensagemAposSalvarUsuario`), roles CRUD (`useCargos`/`useCriarCargo`/`useEditarCargo`/`useExcluirCargo`, key `['usuarios', 'cargos']`, plus pure `cargosQuePodeDar`), and approval levels/limits (`useNiveisDeAlcada`/`useSalvarNiveisDeAlcada` on `['usuarios', 'niveis-de-alcada']`, `useAlcadas` on `['usuarios', 'alcadas']` reading `user_approval_limits_with_details` directly, plus pure `calcularLimiteEfetivo` for reuse in Quotations). `UserManagement.tsx` and its form modals (`src/components/usuarios/UsuarioEdicaoModal.tsx`, `CargoFormModal.tsx`) no longer call the database directly
- `ti/` - TI: projects (`useProjetosTI` + CRUD mutations, key `['ti', 'projetos']`), sprints (`useSprintsTI` + CRUD mutations, key `['ti', 'sprints']`), project visions (`useVisaoProjetoTI`/`useSalvarVisaoProjetoTI`, key `['ti', 'visao', projetoId]`, plus pure `montarRegistroVisao`), the project dashboard (`useITProjectDashboard`, key `['ti', 'painel', projetoId]`, RPC `get_it_project_dashboard_metrics` with Realtime invalidation using `channel.unsubscribe()`), tickets (`useChamadosKanbanTI` on `['ti', 'chamados', 'kanban']` with `42703` fallback, `useChamadosListaTI` on `['ti', 'chamados', 'lista', escopo]`, shared `useUsuariosTI` on `['ti', 'usuarios']` derived by pure `derivarUsuariosTI`, `useCpfJaCadastradoTI` on `['ti', 'cpf-cadastrado', digits]`, plus mutations for open, inline Kanban task, optimistic drag/context move & hide with rollback, field/tag/assignee edits, sequential list assignment `useAtribuirChamadoListaTI` with `.select('id')` RLS check, and `useResolverChamadoTI` via `rpc('it_resolver_chamado')` invalidating `['ti', 'chamados']`, `['ti', 'painel']` and comments), response templates (`useModelosResposta`/`useModelosRespostaTI` + CRUD mutations on `['ti', 'modelos-resposta']`), ticket comments (`useComentariosChamadoTI`/`useEnviarComentarioChamadoTI`, key `['ti', 'chamado', chamadoId, 'comentarios']`, shared by `ITTaskDrawer` and `ITRequestManagement`, plus pure `normalizarComentarioChamado` and `textoAvisoComentario`) and ticket attachments (`useAnexosChamadoTI`/`useEnviarAnexoChamadoTI`/`useExcluirAnexoChamadoTI`, key `['ti', 'chamado', chamadoId, 'anexos']`, plus pure `nomeArquivoSeguro`, `caminhoAnexoNoBucket`, `caminhoDoBucketPelaUrl` and `validarAnexosAbertura`). Pure domain rules in `domain/` also cover `calcES`, `somarESColuna`, Kanban filters/project grouping/reorder (`kanban.ts`), ticket hydration/list filters/tags (`chamados.ts`), and the 5-min status email cooldown + notification builder (`notificacaoStatus.ts`, also reused by EVA). None of the legacy TI screens (`ITKanbanBoard`, `ITRequestManagement`, `ITTaskDrawer`, `KanbanPromoteModal`, `ITResolucaoModal`, `ITProjectManager`, `ITProjectMindMap`, `ITProjectDashboard`) call `supabase` directly. EVA keeps its own subsets (`ProjetoTI`/`SprintTI`) for `/it/inicio`
- `eva/` - EVA, the IT agent: the IT home `/it/inicio` (UI from the Claude Design handoff in `docs/flowlab_agent/`, data from `it_requests`/`it_projects`/`it_sprints` through pure rules in `eva/domain/`) and its admin area `/it/eva`. Approving what EVA proposes needs `canApproveAgenteTI`; the home itself uses `canManageIT`. Plan in `docs/plans/agente-ti/PLANO_AGENTE_TI.md`; issues in `.scratch/agente-ti/issues/`
- `guias/` - Situação de Guias (`/faturamento/recebimento-guias` e `/situacao-guias`): configuração pelo react-query (`hooks/useConfigGuias.ts`, ADR 0002) para Fontes excluídas (`useFontesExcluidas`, `useSalvarFonteExcluida`, `useExcluirFonteExcluida` na chave `['guias', 'fontes-excluidas']`) e Motivos sugeridos (`useMotivosSugeridos` em `['guias', 'motivos-sugeridos', 'todos']`, `useMotivosSugeridosAtivos` em `['guias', 'motivos-sugeridos', 'ativos']`, e mutações de inserir/alternar/excluir invalidando o prefixo `['guias', 'motivos-sugeridos']` para atualizar `ConfigGuiasModal` e `MotivoDialog` juntos), com regras puras em `utils/configuracao.ts` (`validarFonteExcluida`, `proximaOrdemMotivo`, `SUGESTOES_PADRAO`/`resolverSugestoesMotivo`, `periodoPadraoImportacao`, `intervaloImportacao`, `formatarResumoImportacao`). Nenhum `.tsx` do módulo importa `supabase` (`hooks/useGuias.ts` e `hooks/api.ts` continuam encapsulando a fila e as rotas da API)
- Each module exports types, hooks, components, and services via `index.ts`. Exception: `App.tsx` and `Layout.tsx` load screens on demand (`React.lazy`), so they import route constants (`constants.ts`/`routes.ts`) and menu hooks from the module's own files, never its `index.ts`, which would pull its screens into the main bundle

**Quotations Module**:
- State machine-based workflow (`workflow/stateMachine.ts`)
- Types domain-specific (`types/index.ts`)
- Custom hooks for business logic (`hooks/`)
- Corporate UI components
- Includes approval workflows, audit trails, PDF generation

**Messaging Module**:
- Service layer with `MessagingService` and `MessageProcessor`
- Provider pattern for WhatsApp integration (WAHA)
- Configuration components for provider settings

### Database Schema

**Core Tables**:
- `products` - Inventory items with categories (general/technical)
- `stock_movements` - All stock transactions with reasons
- `requests` - Purchase/material requests with approval workflow
- `user_profiles` - User data with custom_role_id
- `custom_roles` - Dynamic role definitions with permissions array
- `suppliers` - Supplier management
- `quotations` & `quotation_items` - Quotation workflow
- `payment_requests` - Payment/expense requests
- `maintenance_requests` - Maintenance ticketing system
- `it_requests` - IT service management with Kanban
- `request_periods` - Time-based request window control

**Key Relationships**:
- Users have one-to-one relationship with user_profiles
- user_profiles optionally link to custom_roles
- Products link to suppliers via supplier_id
- Requests link to suppliers and have request items
- Quotations link to requests and have multiple quotation_items from suppliers
- Stock movements can reference requests

### UI/UX Patterns

**Design System** (documented in `docs/DESIGN_SYSTEM_FLOWLAB.md`):
- **Primary Colors**: Blue 500-900, Indigo 500-800 gradients
- **Components**: TailwindCSS with custom classes in `src/index.css`
- **Animations**: Custom keyframes (fade-in, scale-in, shimmer, blob)
- **Responsive**: Mobile-first with breakpoints at sm/md/lg/xl

**Component Patterns**:
- Modal structure: overlay + container with header/body/footer
- Protected routes wrapper for authorization
- Custom hooks for data fetching and state management
- Status badges with color coding
- Glassmorphism effects for cards and modals

**Internationalization**:
- Interface is entirely in Brazilian Portuguese
- Date/time formats configured for Brazilian locale
- Currency formatting in BRL (R$)

### Request Type System

The system handles multiple request types with distinct workflows:

1. **Purchase Requests** (`requests` table, type: 'SC'/'SM')
   - Service (SC) vs Material (SM) categories
   - Approval workflow with status transitions
   - Can include attachments and signatures

2. **Payment Requests** (`payment_requests` table)
   - Types: PAGAMENTO, REEMBOLSO, ADIANTAMENTO
   - Multiple payment methods: PIX, DINHEIRO, BOLETO, CAJU, SOLIDES
   - PDF attachment support
   - Approval workflow with rejection reasons

3. **Maintenance Requests** (`maintenance_requests` table)
   - Priority levels: urgent, priority, common
   - Status workflow: pending → in_progress → completed/cancelled
   - Image attachments for issue documentation
   - Links to inventory items used in maintenance

4. **IT Requests** (`it_requests` table)
   - Kanban board interface for task management
   - Tag system for categorization
   - Assignment and completion workflow

### Storage & File Management

**Supabase Storage**:
- Bucket `request-attachments` for request file uploads
- Bucket `atendimento-pedidos-medicos` (private, temporary) for the Gerador de Orçamento's medical-order reading; files are deleted by the API after each analysis
- Public bucket with RLS policies for authenticated uploads and public reads
- Supports PDF, PNG, JPEG (max 10MB)
- Files referenced via URL in database records

### Analytics Integration

**Umami Analytics** (self-hosted):
- API proxy in `api/umami/[action].ts` (dispatcher: `dashboard` + `inatividade-cron`) for Vercel deployment
- Dev server middleware in `vite.devApi.ts`: one plugin that runs the same `api/` file Vercel would (`api/<area>/<name>.ts`, else `api/<area>/[action].ts`), so a new action needs no dev wiring
- Hook `useUmamiAnalytics` in `src/hooks/useUmamiAnalytics.ts`
- Environment variables for Umami instance configuration

## Key Patterns to Follow

### Permission Checking
```typescript
import { hasPermission } from './utils/permissions';

// In components
if (!hasPermission(userPermissions, 'canManageProducts')) {
  return <AccessDenied />;
}
```

### Data Fetching with Hooks
react-query is the data pattern for the whole app (`docs/adr/0002-react-query-no-app-inteiro.md`). Screens never call the database: they use hooks from the area's module, which read with `useQuery` and write with `useMutation`, invalidating the affected keys on success. New keys start with the area's name (Qualidade's keys stay as they are). There is one client, `src/lib/ClienteDeDados.tsx`, mounted inside the logged-in part of `App.tsx` and recreated when the user changes, so nothing cached survives a logout. Rules that lived in screens become pure functions in the module's `domain/`, with tests.

```typescript
// src/modules/solicitacoes/hooks/usePeriodoDeSolicitacoes.ts (first area on the pattern)
export function usePeriodoDeSolicitacoes(departamento: DepartamentoDoPeriodo, { enabled = true } = {}) {
  return useQuery({
    queryKey: chavesPeriodoDeSolicitacoes.doDepartamento(departamento), // ['solicitacoes', 'periodo', departamento]
    queryFn: () => lerPeriodo(departamento),
    enabled,
  });
}

export function useSalvarPeriodoDeSolicitacoes() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: salvarPeriodo,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chavesPeriodoDeSolicitacoes.todos }), // ['solicitacoes', 'periodo']
  });
}

// In the screen
const { data: periodo = null } = usePeriodoDeSolicitacoes(departamentoDoPeriodo(userProfile?.department));
const aberto = periodoAberto(periodo, new Date().getDate());
```

**Legacy:** hooks that fetch in a `useEffect`. Don't use them in new code; each area moves to react-query in its own issue (`.scratch/refactor/issues/03` to `14`). The home-made cache (`useDataCache` / `DataCacheProvider`) is gone since `.scratch/refactor/issues/16`: every cached read goes through react-query.

### Status Badges
```typescript
// Use consistent status badge patterns
const statusConfig = {
  pending: { label: 'Pendente', className: 'bg-yellow-100 text-yellow-800' },
  approved: { label: 'Aprovado', className: 'bg-green-100 text-green-800' },
  // ... other statuses
};
```

### Modal Structure
```typescript
<div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
  <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
    {/* Header */}
    <div className="px-6 py-5 border-b border-gray-100">...</div>
    {/* Body */}
    <div className="px-6 py-5">...</div>
    {/* Footer */}
    <div className="px-6 py-4 bg-gray-50 rounded-b-2xl">...</div>
  </div>
</div>
```

## Development Notes

### TypeScript Configuration
- Uses ES modules with `"module": "ESNext"`
- Path aliases configured: `types/*`, `utils/*`, `hooks/*`, `components/*`
- Strict mode disabled for easier migration (`"strict": false`)

### Deployment
- Vercel for hosting (configured in `vercel.json`)
- API routes in `api/` directory as Vercel serverless functions
- Supabase for database and auth
- Environment variables must be set in Vercel dashboard for production

### Request Period Control
- Time-based restrictions for request creation
- Configured via `RequestPeriodConfig` component
- Read and saved through `usePeriodoDeSolicitacoes` / `useSalvarPeriodoDeSolicitacoes` (`src/modules/solicitacoes`); which period applies to a department and whether it is open on a day are pure rules in `src/modules/solicitacoes/domain/periodo.ts`
- Checks current day against `start_day` and `end_day` in `request_periods` table (no configuration means open)
- Applied in the request management to block SM creation outside allowed periods (SC and approvers are never blocked). The database enforces the same rule (`.scratch/refactor/issues/28`): trigger `requests_sm_no_periodo` refuses an SM outside the period (functions `solicitacao_periodo_aberto`/`solicitacao_periodo_do_departamento` mirror `periodo.ts`; change both together), a period may wrap the month (25 to 5), only `canConfigureRequestPeriods` writes `request_periods`, and an insert into `requests` gets `requested_by`, `department` and `request_date` from the logged-in profile and today in São Paulo

### Custom Role System
- Users are assigned custom roles via the `UserManagement` component
- Custom roles have a `permissions` array with permission strings
- No cargo means no permissions — there is no fallback

## Important Files

- `src/App.tsx` - Main routing and protected route logic
- `src/contexts/AuthContext.tsx` - Authentication and user profile management (`src/hooks/useAuth.ts` re-exports it)
- `src/utils/permissions.ts` - Permission system and role definitions
- `src/lib/supabase.ts` - Supabase client configuration
- `src/lib/database.types.ts` - TypeScript types from Supabase schema
- `src/types/index.ts` - Application type definitions
- `src/index.css` - Custom Tailwind utilities and animations
- `api/umami/[action].ts` - Analytics API proxy for Vercel
- `vite.config.ts` - Vite configuration; dev `/api/*` middleware lives in `vite.devApi.ts`. `manualChunks` puts the libraries of the initial bundle in their own chunks (`react`, `supabase`, `motion`, `react-query`); add only libraries that are already in the initial bundle, never one used by a single screen. The app stays on Vite, not Next.js (`docs/adr/0003-continuar-no-vite-sem-nextjs.md`)

## Documentation

- `docs/architecture/Resumo-Sistema-Inventario.md` - System overview and features
- `docs/DESIGN_SYSTEM_FLOWLAB.md` - Complete design system documentation
- `docs/plans/CONFIGURAR_STORAGE_REQUESTS.md` - Storage bucket setup guide
- `docs/guides/CONTROLE_PERIODOS_SOLICITACOES.md` - Request period control implementation guide