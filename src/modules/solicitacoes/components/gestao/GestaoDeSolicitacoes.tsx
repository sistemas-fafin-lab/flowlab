import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Download, Plus } from 'lucide-react';
import { useInventory } from '../../../../hooks/useInventory';
import { useAuth } from '../../../../hooks/useAuth';
import { useNotification } from '../../../../hooks/useNotification';
import { useDialog } from '../../../../hooks/useDialog';
import type { Product, Request } from '../../../../types';
import Notification from '../../../../components/Notification';
import ConfirmDialog from '../../../../components/ConfirmDialog';
import RequestChat from '../../../../components/RequestChat';
import SignatureViewModal from '../../../../components/SignatureViewModal';
import StockWithdrawalModal from '../../../../components/StockWithdrawalModal';
import { RequestManagementSkeleton } from '../../../../components/PageLoadingSkeleton';
import {
  REQUESTS_APPROVAL_QUERY_PARAM,
  REQUESTS_STATUS_QUERY_PARAM,
  isAwaitingMyApprovalParam,
  parseRequestStatusParam,
} from '../../../../../api/_lib/requestsRoutes.js';
import { copiarIdentificacaoEpi } from '../../../qualidade/domain/epiRelatorioMensal';
import { useCategoriasDeProduto } from '../../../produtos';
import { requestActions, type RequestViewer } from '../../domain/acoes';
import { motivoParaBarrarBaixa } from '../../domain/baixa';
import { listaParaPlanilha, relatorioCsv } from '../../domain/exportacao';
import {
  filtrarPorStatus,
  filtrarSemStatus,
  mostraFiltroAguardando,
  quantasAguardamMinhaAprovacao,
  SEM_FILTROS,
  type FiltroDeStatus,
  type FiltrosDaLista,
} from '../../domain/filtros';
import { departamentoDoPeriodo, periodoAberto, podeAbrirSolicitacao } from '../../domain/periodo';
import { destinoDaRetirada, locaisDoAlmoxarifado } from '../../domain/retirada';
import { useNaoLidasPorSolicitacao } from '../../hooks/useMensagensDaSolicitacao';
import { usePeriodoDeSolicitacoes } from '../../hooks/usePeriodoDeSolicitacoes';
import { usePrevisaoDeEntrega } from '../../hooks/usePrevisaoDeEntrega';
import { avisarRejeicaoAQuemPediu } from '../../services/avisos';
import {
  gravarRetirada,
  lerAssinaturaDeQuemRetirou,
  lerIdentificacaoEpiDosProdutos,
  lerSituacaoParaBaixa,
  lerSolicitacaoNaConfirmacao,
} from '../../services/baixa';
import CartaoDaSolicitacao from './CartaoDaSolicitacao';
import { ITEMS_PER_PAGE, validarAnexos } from './compartilhado';
import FiltrosDasSolicitacoes from './FiltrosDasSolicitacoes';
import ListaDeSolicitacoes from './ListaDeSolicitacoes';
import NovaSolicitacaoForm from './NovaSolicitacaoForm';
import RejeitarScModal from './RejeitarScModal';
import TipoDeSolicitacaoModal from './TipoDeSolicitacaoModal';
import VisualizadorDeImagem from './VisualizadorDeImagem';

/** Gestão de Solicitações (SC e SM): lista, filtros, criação, decisão, cotação e baixa no estoque. */
const GestaoDeSolicitacoes: React.FC = () => {
  const { user, userProfile } = useAuth();
  // Iniciar cotação, finalizar, ver todos os setores, aprovar SM e SC sem aprovador vêm do cargo
  // (canApproveRequests); quem não tem segue o período de solicitações e vê o próprio departamento
  // mais as SCs em que é o aprovador. A SC com aprovador é decidida só por ele (requestActions).
  const aprovaSolicitacoes = (userProfile?.permissions ?? []).includes('canApproveRequests');
  const criaSolicitacoes = (userProfile?.permissions ?? []).includes('canAddRequests');
  const viewer: RequestViewer = {
    userId: user?.id ?? null,
    department: userProfile?.department,
    canApproveRequests: aprovaSolicitacoes,
  };
  const {
    requests,
    products,
    suppliers,
    loading,
    addRequest,
    addAttachmentToRequest,
    removeAttachmentFromRequest,
    updateRequestStatus,
    decideRequest,
    addMovement,
    createQuotation,
    locations,
    fetchProductStock,
    fetchStockByLocations,
  } = useInventory({ include: ['requests', 'products', 'suppliers', 'locations'] });

  // Saldo agregado apenas dos locais do almoxarifado central (Estoque/Depósito),
  // por produto — usado para decidir disponibilidade em Solicitações.
  const centralLocationIds = useMemo(() => locaisDoAlmoxarifado(locations), [locations]);
  const [centralStock, setCentralStock] = useState<Record<string, number>>({});

  useEffect(() => {
    if (centralLocationIds.length === 0) return;
    let cancelled = false;
    fetchStockByLocations(centralLocationIds)
      .then(totals => { if (!cancelled) setCentralStock(totals); })
      .catch(() => { if (!cancelled) setCentralStock({}); });
    return () => { cancelled = true; };
  }, [centralLocationIds, fetchStockByLocations, products]);

  // Fase 5 (§4.2): retirada de solicitação vira TRANSFERÊNCIA para o local do setor
  // quando o department tem controla_consumo=true; senão, baixa (out) como hoje.
  const processRetirada = async (
    item: { productId: string; productName: string; quantity: number },
    product: Product,
    request: Request | undefined,
    authorizedBy?: string,
  ) => {
    const base = {
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      date: new Date().toISOString().split('T')[0],
      requestId: request?.id,
      authorizedBy,
      notes: `Solicitação: ${request?.reason ?? ''}`,
      unitPrice: product.unitPrice,
      totalValue: item.quantity * product.unitPrice,
    };

    const destino = destinoDaRetirada(request?.department, locations, await fetchProductStock(item.productId));
    if (destino.tipo === 'transfer') {
      await addMovement({
        ...base,
        type: 'transfer',
        reason: 'internal-transfer',
        fromLocationId: destino.origem,
        toLocationId: destino.destino,
      });
    } else {
      // baixa direta: o total cai na hora.
      await addMovement({ ...base, type: 'out', reason: 'sale', fromLocationId: destino.origem });
    }
  };

  const { notification, showSuccess, showError, showWarning, showInfo, hideNotification } = useNotification();
  const { confirmDialog, showConfirmDialog, hideConfirmDialog, handleConfirmDialogConfirm } = useDialog();
  
  const [showAddRequest, setShowAddRequest] = useState(false);
  const [showTypeSelectionModal, setShowTypeSelectionModal] = useState(false);
  const [selectedRequestType, setSelectedRequestType] = useState<'SC' | 'SM'>('SM');
  const [searchParams] = useSearchParams();
  // Pré-aplica o filtro de status vindo da URL (?status=pending), usado pelos
  // e-mails de notificação; ausente ou inválido → sem filtro, como antes.
  const [filtroDeStatus, setFiltroDeStatus] = useState<FiltroDeStatus>(() => ({
    menu: parseRequestStatusParam(searchParams.get(REQUESTS_STATUS_QUERY_PARAM)) ?? 'all',
    cards: new Set(),
  }));
  // "Aguardando minha aprovação": as solicitações que o usuário pode decidir agora.
  // Vem ligado pelo link do e-mail ao aprovador (?aprovacao=minha).
  const [filtros, setFiltros] = useState<FiltrosDaLista>(() => ({
    ...SEM_FILTROS,
    aguardandoMinhaAprovacao: isAwaitingMyApprovalParam(searchParams.get(REQUESTS_APPROVAL_QUERY_PARAM)),
  }));
  const mudarFiltro = <K extends keyof FiltrosDaLista>(campo: K, valor: FiltrosDaLista[K]) =>
    setFiltros(prev => (prev[campo] === valor ? prev : { ...prev, [campo]: valor }));

  const [chatRequestId, setChatRequestId] = useState<string | null>(null);
  const naoLidasPorSolicitacao = useNaoLidasPorSolicitacao(user?.id);

  // Estado para controlar o modal de baixa de estoque seguro
  const [showWithdrawalModal, setShowWithdrawalModal] = useState<null | Request>(null);
  // Solicitações com "Iniciar Cotação" em andamento. O ref trava já no 2º clique (o state só
  // atualiza no próximo render); o state desabilita o botão na tela.
  const cotacaoEmAndamento = useRef(new Set<string>());
  const [iniciandoCotacao, setIniciandoCotacao] = useState<Set<string>>(new Set());
  
  // Estados para prevenir duplicidade de processamento
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [processedRequestIds, setProcessedRequestIds] = useState<Set<string>>(new Set());

  // Paginação incremental da lista (mesmo padrão do Histórico de Alterações)
  const [displayCount, setDisplayCount] = useState(ITEMS_PER_PAGE);

  const [viewSignature, setViewSignature] = useState<{name: string; signature: string} | null>(null);
  const [loadingSignatureRequestId, setLoadingSignatureRequestId] = useState<string | null>(null);

  // A lista não traz a assinatura (base64 pesado); busca só a desta solicitação.
  const openReceiverSignature = async (request: Request) => {
    setLoadingSignatureRequestId(request.id);
    try {
      const assinatura = await lerAssinaturaDeQuemRetirou(request.id);
      if (!assinatura) {
        showWarning('Assinatura não encontrada para esta solicitação.');
        return;
      }
      setViewSignature({ name: assinatura.nome, signature: assinatura.assinatura });
    } catch (error) {
      console.error('Erro ao carregar assinatura:', error);
      showError('Erro ao carregar a assinatura. Tente novamente.');
    } finally {
      setLoadingSignatureRequestId(null);
    }
  };

  // Previsão de entrega (requestId → YYYY-MM-DD), calculada das cotações aprovadas
  const { data: deliveryForecast = new Map<string, string>() } = usePrevisaoDeEntrega();

  const [imagemAberta, setImagemAberta] = useState<{ url: string; nome: string } | null>(null);

  const { data: categories = [] } = useCategoriasDeProduto();
  // Período de solicitações: só a SM é barrada, e quem aprova não é. Sem
  // configuração (ou se a leitura falhar), está aberto.
  const { data: requestPeriod = null } = usePeriodoDeSolicitacoes(
    departamentoDoPeriodo(userProfile?.department as string | undefined),
    { enabled: !!userProfile && !aprovaSolicitacoes },
  );
  const isPeriodOpen = periodoAberto(requestPeriod, new Date().getDate());

  const handleNewRequestClick = () => {
    setShowTypeSelectionModal(true);
  };

  const handleTypeSelection = (type: 'SC' | 'SM') => {
    setSelectedRequestType(type);
    setShowTypeSelectionModal(false);
    
    // Para SC, sempre permitir. Para SM, verificar período
    if (podeAbrirSolicitacao(type, { periodoAberto: isPeriodOpen, aprovaSolicitacoes })) {
      setShowAddRequest(true);
    } else {
      showInfo(
        'Período fechado',
        `Solicitações de Material só são permitidas entre os dias ${requestPeriod?.start_day} e ${requestPeriod?.end_day} de cada mês.`
      );
    }
  };

  // Filtros de "Filtros e Pesquisa" + acesso do perfil, sem o status. Os cards de
  // status contam sobre esta base, para refletirem os demais filtros sem zerarem
  // uns aos outros.
  const requestsMatchingNonStatusFilters = filtrarSemStatus(requests, filtros, viewer);
  const awaitingMyApprovalCount = quantasAguardamMinhaAprovacao(requests, viewer);
  const showAwaitingMyApprovalFilter = mostraFiltroAguardando(requests, viewer, filtros.aguardandoMinhaAprovacao);
  // Status filter: usa cards clicáveis OU dropdown
  const filteredRequests = filtrarPorStatus(requestsMatchingNonStatusFilters, filtroDeStatus);

  // Reinicia a paginação sempre que os filtros ou a busca mudarem
  useEffect(() => {
    setDisplayCount(ITEMS_PER_PAGE);
  }, [filtros, filtroDeStatus]);

  // Add attachment to an already-created request, from its detail card
  const addAttachmentInputRef = React.useRef<HTMLInputElement>(null);
  const [attachmentTargetRequestId, setAttachmentTargetRequestId] = useState<string | null>(null);
  const [uploadingAttachmentRequestId, setUploadingAttachmentRequestId] = useState<string | null>(null);

  const handleAddAttachmentClick = (requestId: string) => {
    setAttachmentTargetRequestId(requestId);
    addAttachmentInputRef.current?.click();
  };

  const handleAddAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const requestId = attachmentTargetRequestId;

    if (!files.length || !requestId) {
      if (addAttachmentInputRef.current) addAttachmentInputRef.current.value = '';
      return;
    }

    const validFiles = validarAnexos(files, showError);
    if (!validFiles.length) {
      if (addAttachmentInputRef.current) addAttachmentInputRef.current.value = '';
      return;
    }

    setUploadingAttachmentRequestId(requestId);
    try {
      await addAttachmentToRequest(requestId, validFiles);
      showSuccess('Anexo adicionado com sucesso!');
    } catch (error) {
      console.error('Erro ao adicionar anexo:', error);
      showError(error instanceof Error ? error.message : 'Erro ao adicionar anexo. Tente novamente.');
    } finally {
      setUploadingAttachmentRequestId(null);
      setAttachmentTargetRequestId(null);
      if (addAttachmentInputRef.current) addAttachmentInputRef.current.value = '';
    }
  };

  // Remove an attachment from an already-created request, from its detail card
  const [removingAttachmentUrl, setRemovingAttachmentUrl] = useState<string | null>(null);

  const handleRemoveAttachment = (requestId: string, attachmentUrl: string, attachmentName: string) => {
    showConfirmDialog(
      'Remover Anexo',
      `Tem certeza que deseja remover o anexo "${attachmentName}"? Essa ação não pode ser desfeita.`,
      async () => {
        setRemovingAttachmentUrl(attachmentUrl);
        try {
          await removeAttachmentFromRequest(requestId, attachmentUrl);
          showSuccess('Anexo removido com sucesso!');
        } catch (error) {
          console.error('Erro ao remover anexo:', error);
          showError(error instanceof Error ? error.message : 'Erro ao remover anexo. Tente novamente.');
        } finally {
          setRemovingAttachmentUrl(null);
        }
      },
      { type: 'danger', confirmText: 'Remover' }
    );
  };


  // A SC é decidida pela RPC (requests_decidir_sc), que autoriza; a SM segue por UPDATE direto.
  const handleApproveRequest = async (request: Request) => {
    const withoutApprover = requestActions(request, viewer).decidesWithoutApprover;
    showConfirmDialog(
      'Aprovar Solicitação',
      withoutApprover
        ? 'Esta SC está sem aprovador no RH. Você vai aprovar no lugar do aprovador, e isso fica registrado. Confirmar?'
        : 'Tem certeza que deseja aprovar esta solicitação?',
      async () => {
        try {
          if (request.type === 'SC') {
            await decideRequest(request.id, 'approved');
          } else {
            await updateRequestStatus(request.id, 'approved', userProfile?.name);
          }
          showSuccess('Solicitação aprovada com sucesso!');
        } catch (error) {
          console.error('Erro ao aprovar solicitação:', error);
          showError(error instanceof Error ? error.message : 'Erro ao aprovar solicitação. Tente novamente.');
        }
      }
    );
  };

  // Rejeitar SC pede o motivo (obrigatório) num modal próprio; a SM confirma como antes.
  const [rejectingRequest, setRejectingRequest] = useState<Request | null>(null);

  const handleRejectRequest = async (request: Request) => {
    if (request.type === 'SC') {
      setRejectingRequest(request);
      return;
    }
    showConfirmDialog(
      'Rejeitar Solicitação',
      'Tem certeza que deseja rejeitar esta solicitação?',
      async () => {
        try {
          await updateRequestStatus(request.id, 'rejected');
          showSuccess('Solicitação rejeitada.');
        } catch (error) {
          console.error('Erro ao rejeitar solicitação:', error);
          showError('Erro ao rejeitar solicitação. Tente novamente.');
        }
      },
      { type: 'danger', confirmText: 'Rejeitar' }
    );
  };

  const confirmRejectRequest = async (motivo: string) => {
    if (!rejectingRequest) return;
    try {
      await decideRequest(rejectingRequest.id, 'rejected', motivo);
      void avisarRejeicaoAQuemPediu(rejectingRequest.id);
      showSuccess('Solicitação rejeitada.');
      setRejectingRequest(null);
    } catch (error) {
      console.error('Erro ao rejeitar solicitação:', error);
      showError(error instanceof Error ? error.message : 'Erro ao rejeitar solicitação. Tente novamente.');
    }
  };

const handleCompleteRequest = async (request: Request) => {
  // Verificação 1: Verificar se a solicitação já foi processada nesta sessão
  if (processedRequestIds.has(request.id)) {
    showWarning('Esta solicitação já foi processada nesta sessão.');
    return;
  }
  
  // Verificação 2: Verificar se já existe um processamento em andamento
  if (processingRequestId === request.id) {
    showWarning('Esta solicitação já está sendo processada.');
    return;
  }
  
  // Verificação 3: status, assinatura e movimentações lidos do banco agora (nunca do cache)
  try {
    const barrada = motivoParaBarrarBaixa(await lerSituacaoParaBaixa(request.id));
    if (barrada) {
      showWarning(barrada.mensagem);
      if (barrada.marcarComoProcessada) setProcessedRequestIds(prev => new Set([...prev, request.id]));
      return;
    }
  } catch (err) {
    console.error('Erro ao verificar status da solicitação:', err);
    showError('Erro ao verificar status da solicitação.');
    return;
  }
  
  // Se passou todas as verificações, abrir o modal de confirmação seguro
  setShowWithdrawalModal(request);
};

  const handleStartQuotation = async (request: Request) => {
    if (cotacaoEmAndamento.current.has(request.id)) return;
    cotacaoEmAndamento.current.add(request.id);
    setIniciandoCotacao(new Set(cotacaoEmAndamento.current));
    try {
      // Verificar se há fornecedores ativos
      const activeSuppliers = suppliers.filter(s => s.status === 'active');
      
      if (activeSuppliers.length === 0) {
        showWarning('Nenhum fornecedor ativo encontrado. Cadastre fornecedores antes de criar cotações.');
        return;
      }

      // Deduplicar itens por productId para evitar cotações duplicadas
      // Item sem productId é distinguido pelo nome (senão todos colapsariam no primeiro).
      const chaveItem = (i: { productId?: string | null; productName: string }) => i.productId || i.productName;
      const uniqueItems = request.items.filter((item, index, self) =>
        index === self.findIndex((i) => chaveItem(i) === chaveItem(item))
      );

      console.log(`Criando ${uniqueItems.length} cotação(ões) para requisição ${request.id}`);

      // Criar UMA cotação para cada PRODUTO da requisição
      for (const item of uniqueItems) {
        await createQuotation({
          requestId: request.id,
          productId: item.productId,
          productName: item.productName,
          requestedQuantity: item.quantity
        });
      }

      showSuccess(`${uniqueItems.length} cotação(ões) criada(s)! Vá para a aba de Cotações para solicitar propostas dos fornecedores.`);
    } catch (error) {
      console.error('Erro ao criar cotação:', error);
      showError('Erro ao criar cotação. Tente novamente.');
    } finally {
      cotacaoEmAndamento.current.delete(request.id);
      setIniciandoCotacao(new Set(cotacaoEmAndamento.current));
    }
  };

  const generateReport = () => {
    const csvContent = relatorioCsv(filteredRequests);

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio_solicitacoes_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
    showSuccess('Relatório exportado com sucesso!');
  };

  // Copia a lista filtrada como texto separado por tabulação (uma linha por item),
  // pronto para colar no Excel / Google Sheets.
  const copyFilteredRequests = async () => {
    if (filteredRequests.length === 0) {
      showWarning('Nenhuma solicitação para copiar.');
      return;
    }

    try {
      await navigator.clipboard.writeText(listaParaPlanilha(filteredRequests));
      showSuccess(`${filteredRequests.length} solicitação(ões) copiada(s)! Cole numa planilha.`);
    } catch (error) {
      console.error('Erro ao copiar solicitações:', error);
      showError('Não foi possível copiar. Tente novamente.');
    }
  };

  // Loading state
  if (loading) {
    return <RequestManagementSkeleton />;
  }

  return (
    <div className="space-y-6 overflow-x-hidden">
      {/* Input oculto compartilhado para "Adicionar anexo" em solicitações já existentes */}
      <input
        ref={addAttachmentInputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg"
        onChange={handleAddAttachmentChange}
        multiple
        className="hidden"
      />

      <Notification
        type={notification.type}
        title={notification.title}
        message={notification.message}
        isVisible={notification.isVisible}
        onClose={hideNotification}
      />

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        onConfirm={handleConfirmDialogConfirm}
        onCancel={hideConfirmDialog}
        type={confirmDialog.type}
      />

      {rejectingRequest && (
        <RejeitarScModal
          rejectingRequest={rejectingRequest}
          viewer={viewer}
          onFechar={() => setRejectingRequest(null)}
          onRejeitar={confirmRejectRequest}
        />
      )}

      {imagemAberta && (
        <VisualizadorDeImagem url={imagemAberta.url} nome={imagemAberta.nome} onFechar={() => setImagemAberta(null)} />
      )}

      {/* Header and Add Button */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 sm:gap-0 animate-fade-in-up">
        <div>
          <h2 className="text-2xl font-bold bg-gradient-to-r from-gray-800 to-gray-600 dark:from-gray-100 dark:to-gray-300 bg-clip-text text-transparent">Gerenciamento de Solicitações</h2>
          <p className="text-gray-500 dark:text-gray-400">Controle de requisições para retirada de materiais</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full sm:w-auto">
          <button
            onClick={generateReport}
            className="px-4 py-2.5 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-xl hover:from-green-600 hover:to-emerald-600 transition-all duration-200 flex items-center justify-center font-medium shadow-md shadow-green-500/25 hover:shadow-lg hover:shadow-green-500/30 hover:-translate-y-0.5 text-sm sm:text-base"
          >
            <Download className="w-4 h-4 mr-2" />
            Relatório
          </button>
          <button
            onClick={() => {
              handleNewRequestClick();
            }}
            className="px-6 py-3 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 flex items-center justify-center transition-all duration-200 font-semibold shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/30 hover:-translate-y-0.5 text-base"
          >
            <Plus className="w-5 h-5 mr-2" />
            Nova Solicitação
          </button>
        </div>
      </div>

      <NovaSolicitacaoForm
        aberto={showAddRequest}
        tipo={selectedRequestType}
        onFechar={() => setShowAddRequest(false)}
        products={products}
        suppliers={suppliers}
        categories={categories}
        centralStock={centralStock}
        userProfile={userProfile}
        addRequest={addRequest}
        showSuccess={showSuccess}
        showError={showError}
      />

      {showTypeSelectionModal && (
        <TipoDeSolicitacaoModal
          periodoFechado={!isPeriodOpen && !aprovaSolicitacoes}
          onEscolher={handleTypeSelection}
          onFechar={() => setShowTypeSelectionModal(false)}
        />
      )}

      <FiltrosDasSolicitacoes
        filtros={filtros}
        onMudarFiltro={mudarFiltro}
        filtroDeStatus={filtroDeStatus}
        onFiltroDeStatus={setFiltroDeStatus}
        baseDosCards={requestsMatchingNonStatusFilters}
        total={filteredRequests.length}
        aprovaSolicitacoes={aprovaSolicitacoes}
        showAwaitingMyApprovalFilter={showAwaitingMyApprovalFilter}
        awaitingMyApprovalCount={awaitingMyApprovalCount}
        copyFilteredRequests={copyFilteredRequests}
      />

      <ListaDeSolicitacoes
        filteredRequests={filteredRequests}
        displayCount={displayCount}
        onExibirMais={() => setDisplayCount(prev => prev + ITEMS_PER_PAGE)}
        aprovaSolicitacoes={aprovaSolicitacoes}
        criaSolicitacoes={criaSolicitacoes}
        onNovaSolicitacao={handleNewRequestClick}
        renderCartao={(request, index) => (
          <CartaoDaSolicitacao
            request={request}
            index={index}
            actions={requestActions(request, viewer)}
            previsaoDeEntrega={deliveryForecast.get(request.id)}
            naoLidas={naoLidasPorSolicitacao.get(request.id) ?? 0}
            enviandoAnexo={uploadingAttachmentRequestId === request.id}
            removendoAnexoUrl={removingAttachmentUrl}
            iniciandoCotacao={iniciandoCotacao.has(request.id)}
            carregandoAssinatura={loadingSignatureRequestId === request.id}
            aoAbrirChat={setChatRequestId}
            aoAdicionarAnexo={handleAddAttachmentClick}
            aoRemoverAnexo={handleRemoveAttachment}
            aoAbrirImagem={(url, nome) => setImagemAberta({ url, nome })}
            aoAprovar={handleApproveRequest}
            aoRejeitar={handleRejectRequest}
            aoIniciarCotacao={handleStartQuotation}
            aoFinalizar={handleCompleteRequest}
            aoVerAssinatura={openReceiverSignature}
          />
        )}
      />
    
    {chatRequestId && (
      <RequestChat
        requestId={chatRequestId}
        currentUser={{ id: user?.id || '', name: userProfile?.name || '' }}
        onClose={() => setChatRequestId(null)}
      />
    )}
    
    {/* Modal de Retirada de Estoque Seguro */}
    {showWithdrawalModal && (
      <StockWithdrawalModal
        requestId={showWithdrawalModal.id}
        requestReason={showWithdrawalModal.reason}
        approvedBy={showWithdrawalModal.approvedBy}
        items={showWithdrawalModal.items}
        products={products}
        stockByProductId={centralStock}
        informarIdentificacaoEpi={showWithdrawalModal.type === 'SM'}
        onClose={() => {
          setShowWithdrawalModal(null);
          setProcessingRequestId(null);
        }}
        onConfirm={async (signature, receiverName, itemsToDeduct, onItemProcessed, identificacoesEpi) => {
          // Marcar como em processamento
          setProcessingRequestId(showWithdrawalModal.id);
          
          try {
            // Verificação final: checar status novamente antes de processar
            const currentRequest = await lerSolicitacaoNaConfirmacao(showWithdrawalModal.id).catch(() => null);
            if (!currentRequest || currentRequest.status === 'completed') {
              throw new Error('Esta solicitação já foi processada por outro usuário.');
            }

            // Na SM, cópia da Identificação do EPI desta entrega: a que o estoquista conferiu ou
            // informou na retirada, com o cadastro lido direto (não do cache) para saber o que é EPI
            // e a validade. Uma troca de CA posterior no cadastro não altera esta entrega.
            const itensAtuais = currentRequest.itens;
            const itensComIdentificacao = showWithdrawalModal.type === 'SM'
              ? copiarIdentificacaoEpi(itensAtuais, await lerIdentificacaoEpiDosProdutos(itensAtuais), identificacoesEpi)
              : itensAtuais;
            
            // Primeiro: Salvar assinatura e nome (marcando que está em processo)
            // Só grava se a solicitação ainda estiver numa situação que pode ser finalizada
            const gravou = await gravarRetirada({
              requestId: showWithdrawalModal.id,
              tipo: showWithdrawalModal.type,
              assinatura: signature,
              nomeDeQuemRetirou: receiverName,
              itens: itensComIdentificacao,
            });
            if (!gravou) {
              throw new Error('Erro ao salvar o recebedor e a assinatura. A solicitação não foi finalizada.');
            }
            
            // Processar cada item individualmente com tratamento de erro
            const processedItems: string[] = [];
            const failedItems: { item: string; error: string }[] = [];
            const wdRequest = requests.find(r => r.id === showWithdrawalModal.id);

            for (const item of itemsToDeduct) {
              try {
                // Verificar estoque atual antes de deduzir
                const product = products.find(p => p.id === item.productId);
                if (!product) {
                  onItemProcessed(item.id, false, 'Produto não encontrado');
                  failedItems.push({ item: item.productName, error: 'Produto não encontrado' });
                  continue;
                }

                // Criar movimentação — §4.2: transfer (setor opt-in) ou out (padrão)
                await processRetirada(
                  { productId: item.productId!, productName: item.productName, quantity: item.quantity },
                  product,
                  wdRequest,
                  showWithdrawalModal.approvedBy,
                );

                processedItems.push(item.productName);
                onItemProcessed(item.id, true);
                
                // Pequeno delay entre itens para evitar race conditions
                await new Promise(resolve => setTimeout(resolve, 100));
                
              } catch (itemError) {
                console.error(`Erro ao processar item ${item.productName}:`, itemError);
                onItemProcessed(item.id, false, 'Erro ao processar');
                failedItems.push({ item: item.productName, error: 'Falha na movimentação' });
              }
            }
            
            // Atualizar status da solicitação para concluído
            await updateRequestStatus(showWithdrawalModal.id, 'completed');
            
            // Marcar como processado nesta sessão
            setProcessedRequestIds(prev => new Set([...prev, showWithdrawalModal.id]));
            
            // Mostrar resultado
            if (failedItems.length === 0) {
              showSuccess(`Retirada finalizada com sucesso! ${processedItems.length} item(s) baixado(s).`);
            } else {
              showWarning(`Retirada parcial: ${processedItems.length} item(s) baixado(s), ${failedItems.length} com erro.`);
            }
            
          } catch (error: any) {
            console.error('Erro ao processar retirada:', error);
            showError(error.message || 'Erro ao finalizar solicitação. Tente novamente.');
            throw error; // Re-throw para o modal tratar
          } finally {
            setProcessingRequestId(null);
          }
        }}
      />
    )}
    {viewSignature && ReactDOM.createPortal(
      <SignatureViewModal
        receiverName={viewSignature.name}
        signature={viewSignature.signature}
        onClose={() => setViewSignature(null)}
      />,
      document.body
    )}
    </div>
    );
    };

export default GestaoDeSolicitacoes;
