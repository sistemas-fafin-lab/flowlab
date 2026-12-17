import React, { useState } from 'react';
import ReactDOM from 'react-dom';
import { AlertTriangle, Bold, Building2, Check, ChevronDown, FileText, FileUp, Italic, List, Loader2, Package, Plus, Search, Trash2, X } from 'lucide-react';
import type { Product, Request, RequestItem, Supplier } from '../../../../types';
import type { useInventory } from '../../../../hooks/useInventory';
import { textoFormatadoHtml } from '../../../../utils/textoFormatado';
import { ROTULO_DO_TIPO } from '../../domain/rotulos';
import { avisarEstoqueDaNovaSolicitacao } from '../../services/avisos';
import { validarAnexos } from './compartilhado';
import { mensagemDoErro } from '../../../../utils/mensagemDoErro';

interface Props {
  /** Fechado, não aparece, mas o rascunho continua guardado para quando reabrir. */
  aberto: boolean;
  tipo: Request['type'];
  onFechar: () => void;
  products: Product[];
  suppliers: Supplier[];
  categories: string[];
  /** Saldo de cada produto no almoxarifado (Estoque/Depósito), não o total. */
  centralStock: Record<string, number>;
  userProfile: { name?: string; department?: string } | null | undefined;
  addRequest: ReturnType<typeof useInventory>['addRequest'];
  showSuccess: (title: string, message?: string) => void;
  showError: (title: string, message?: string) => void;
}

const RASCUNHO_VAZIO = {
  items: [] as RequestItem[],
  reason: '',
  priority: 'standard' as 'standard' | 'priority' | 'urgent',
  supplierId: null as string | null,
};

/** Formulário de nova SC ou SM: produtos, prioridade, justificativa formatada e anexos. */
const NovaSolicitacaoForm: React.FC<Props> = ({
  aberto, tipo, onFechar, products, suppliers, categories, centralStock, userProfile, addRequest, showSuccess, showError,
}) => {
  const [rascunho, setNewRequest] = useState(RASCUNHO_VAZIO);
  const newRequest = { ...rascunho, type: tipo };

  const priorityBtnRef = React.useRef<HTMLButtonElement>(null);
  const [priorityDropdownOpen, setPriorityDropdownOpen] = useState(false);
  const [priorityDropdownRect, setPriorityDropdownRect] = useState<DOMRect | null>(null);
  const categoryModalBtnRef = React.useRef<HTMLButtonElement>(null);
  const [categoryModalDropdownOpen, setCategoryModalDropdownOpen] = useState(false);
  const [categoryModalDropdownRect, setCategoryModalDropdownRect] = useState<DOMRect | null>(null);

  // Previne duplo envio da solicitação durante o upload/insert
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Estados para adicionar produtos
  const [productSearch, setProductSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'general' | 'technical'>('all');
  const [selectedProduct, setSelectedProduct] = useState('');
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  // Attachment state
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentPreviews, setAttachmentPreviews] = useState<(string | null)[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Quantidade disponível no Estoque/Depósito (não o total do produto).
  const getCentralStockQuantity = (productId: string) => centralStock[productId] ?? 0;

  // Filtrar produtos para busca
  const filteredProducts = products.filter(product => {
    const matchesSearch = product.name.toLowerCase().includes(productSearch.toLowerCase()) ||
                         product.code.toLowerCase().includes(productSearch.toLowerCase());
    const matchesCategory = categoryFilter === 'all' || product.category === categoryFilter;
    const hasStock = getCentralStockQuantity(product.id) > 0;
    return matchesSearch && matchesCategory && hasStock;
  });

  // Adiciona produto existente
  const addProductToRequest = () => {
    if (!selectedProduct) return;
    const product = products.find((p) => p.id === selectedProduct);
    if (!product) return;

    const alreadyAdded = newRequest.items.some(
      (item) => item.productId === product.id
    );
    if (alreadyAdded) {
      showError('Produto já adicionado');
      return;
    }

    const newItem: RequestItem = {
      id: Date.now().toString(),
      productId: product.id,
      productName: product.name,
      quantity: selectedQuantity,
      category: product.category || 'não definida',
    };

    setNewRequest((prev) => ({
      ...prev,
      items: [...prev.items, newItem],
    }));

    setSelectedProduct('');
    setSelectedQuantity(1);
    setProductSearch('');
  };
    
  // Adiciona produto não cadastrado
  const handleAddUnregisteredProduct = () => {
    if (!productSearch.trim()) {
      showError('Nome do produto inválido');
      return;
    }

    if (
      newRequest.items.some(
        (item) =>
          item.productName.toLowerCase().trim() ===
          productSearch.toLowerCase().trim()
      )
    ) {
      showError('Produto já adicionado à solicitação');
      return;
    }

    const newItem: RequestItem = {
      id: Date.now().toString(),
      productId: null,
      productName: productSearch.trim(),
      quantity: selectedQuantity,
      category: 'não cadastrado',
    };

    setNewRequest((prev) => ({
      ...prev,
      items: [...prev.items, newItem],
    }));

    setSelectedProduct('');
    setSelectedQuantity(1);
    setProductSearch('');
  };

  const removeProductFromRequest = (itemId: string) => {
    setNewRequest(prev => ({
      ...prev,
      items: prev.items.filter(item => item.id !== itemId)
    }));
  };

  // Handle file attachments (multiple)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const validFiles = validarAnexos(files, showError);

    if (!validFiles.length) return;

    setAttachments(prev => [...prev, ...validFiles]);

    validFiles.forEach(file => {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => {
          setAttachmentPreviews(prev => [...prev, reader.result as string]);
        };
        reader.readAsDataURL(file);
      } else {
        setAttachmentPreviews(prev => [...prev, null]);
      }
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Remove individual attachment
  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
    setAttachmentPreviews(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();

    // Evita duplo envio enquanto a solicitação anterior ainda está sendo processada
    if (isSubmitting) return;

    if (newRequest.items.length === 0) {
      showError('Adicione pelo menos um produto à solicitação');
      return;
    }

    setIsSubmitting(true);
    try {
      const requestDate = new Date().toISOString().split('T')[0];

      const createdRequest = await addRequest({
        type: newRequest.type,
        items: newRequest.items,
        reason: newRequest.reason,
        priority: newRequest.priority,
        requestedBy: userProfile?.name || '',
        requestDate,
        department: userProfile?.department || '',
        supplierId: newRequest.supplierId,
        supplierName: newRequest.supplierId ? suppliers.find(s => s.id === newRequest.supplierId)?.name : undefined,
        status: 'pending'
      }, attachments);

      // Aviso ao estoque por e-mail (melhor esforço — não bloqueia a criação)
      void avisarEstoqueDaNovaSolicitacao(createdRequest?.id);

      setNewRequest(RASCUNHO_VAZIO);
      setAttachments([]);
      setAttachmentPreviews([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      onFechar();
      showSuccess('Solicitação criada com sucesso!');
    } catch (error) {
      console.error('Erro ao criar solicitação:', error);
      showError('Erro ao criar solicitação', mensagemDoErro(error, 'Tente novamente.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const matchedProduct = products.find(
    (p) => p.name.toLowerCase().trim() === productSearch.toLowerCase().trim()
  );

  const applyFormatting = (startTag: string, endTag: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = newRequest.reason;
    const selectedText = text.substring(start, end);

    const newText = text.substring(0, start) + startTag + selectedText + endTag + text.substring(end);

    setNewRequest(prev => ({ ...prev, reason: newText }));

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + startTag.length, end + startTag.length);
    }, 0);
  };

  const insertBulletPoint = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const text = newRequest.reason;
    const beforeCursor = text.substring(0, start);
    const afterCursor = text.substring(start);

    const needsNewline = beforeCursor.length > 0 && !beforeCursor.endsWith('\n');
    const bullet = (needsNewline ? '\n' : '') + '• ';

    const newText = beforeCursor + bullet + afterCursor;
    setNewRequest(prev => ({ ...prev, reason: newText }));

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + bullet.length, start + bullet.length);
    }, 0);
  };

  // textoFormatadoHtml escapa o texto antes de aplicar a formatação (S-09).
  const renderFormattedText = (text: string) => (
    <div dangerouslySetInnerHTML={{ __html: textoFormatadoHtml(text) }} />
  );

  if (!aberto) return null;

  return (
    <>
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden animate-scale-in">
          {/* Header do formulário */}
          <div className={`px-4 sm:px-6 py-4 ${newRequest.type === 'SC' ? 'bg-gradient-to-r from-purple-500 to-violet-500' : 'bg-gradient-to-r from-blue-500 to-indigo-500'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center min-w-0 flex-1">
                <div className="w-8 h-8 sm:w-10 sm:h-10 bg-white/20 rounded-xl flex items-center justify-center mr-2 sm:mr-3 flex-shrink-0">
                  <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-lg font-semibold text-white truncate">
                    Nova {ROTULO_DO_TIPO[newRequest.type]}
                  </h3>
                  <p className="text-xs sm:text-sm text-white/70 hidden sm:block">Preencha os dados abaixo</p>
                </div>
              </div>
              <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                <span className="px-2 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-sm font-medium rounded-full bg-white/20 text-white backdrop-blur-sm">
                  {newRequest.type}
                </span>
                <button
                  type="button"
                  onClick={() => onFechar()}
                  className="p-1.5 sm:p-2 text-white/80 hover:text-white hover:bg-white/20 rounded-xl transition-all duration-200"
                >
                  <X className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            </div>
          </div>
          
          <div className="p-4 sm:p-6">
          
{/* Busca e Adição de Produtos */}
<div className="mb-6">
  <div className="flex items-center mb-4">
    <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-500 rounded-lg flex items-center justify-center mr-3 shadow-md shadow-blue-500/25">
      <Package className="w-4 h-4 text-white" />
    </div>
    <div>
      <h4 className="text-base font-semibold text-gray-800 dark:text-gray-100">Adicionar Produtos</h4>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {newRequest.type === 'SM' 
          ? 'Selecione produtos disponíveis no estoque' 
          : 'Busque produtos cadastrados ou adicione novos'}
      </p>
    </div>
  </div>
  
  <div className="bg-gradient-to-br from-gray-50 to-slate-50 dark:from-gray-700/50 dark:to-slate-700/50 rounded-xl p-3 sm:p-4 border border-gray-100 dark:border-gray-600">
    <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4">
      {/* Campo de busca */}
      <div className="col-span-2 lg:col-span-5">
        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Buscar Produto</label>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Nome ou código..."
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 hover:border-gray-300 dark:hover:border-gray-500 text-sm dark:text-gray-100 dark:placeholder-gray-400"
          />
        </div>
      </div>

      {/* Filtro de categoria */}
      <div className="col-span-2 sm:col-span-1 lg:col-span-3">
        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Categoria</label>
        <button
          ref={categoryModalBtnRef}
          type="button"
          onClick={() => {
            const rect = categoryModalBtnRef.current?.getBoundingClientRect() ?? null;
            setCategoryModalDropdownRect(rect);
            setCategoryModalDropdownOpen(o => !o);
            setPriorityDropdownOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2.5 bg-white dark:bg-gray-700 border rounded-xl transition-all duration-200 text-sm cursor-pointer ${
            categoryModalDropdownOpen
              ? 'border-blue-500 ring-2 ring-blue-500/20'
              : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
          }`}
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-400 flex-shrink-0" />
            <span className="text-gray-700 dark:text-gray-100 truncate">
              {categoryFilter === 'all' ? 'Todas' : categoryFilter === 'general' ? 'Uso Geral' : categoryFilter === 'technical' ? 'Insumos Técnicos' : (categoryFilter as string).replace(/-/g, ' ').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
            </span>
          </span>
          <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform duration-200 ${categoryModalDropdownOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* Quantidade */}
      <div className="col-span-1 lg:col-span-2">
        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Qtd.</label>
        <input
          type="number"
          placeholder="Qtd."
          value={selectedQuantity}
          onChange={(e) => setSelectedQuantity(parseInt(e.target.value) || 1)}
          min="1"
          className="w-full px-3 py-2.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 hover:border-gray-300 dark:hover:border-gray-500 text-sm text-center dark:text-gray-100"
        />
      </div>

      {/* Botão de adicionar */}
      <div className="col-span-1 lg:col-span-2 flex items-end">
        <button
          type="button"
          onClick={() => {
            if (matchedProduct) {
              setSelectedProduct(matchedProduct.id);
              addProductToRequest();
            } else if (newRequest.type === 'SC') {
              handleAddUnregisteredProduct();
            }
          }}
          disabled={!productSearch.trim() || (newRequest.type === 'SM' && !matchedProduct)}
          className={`w-full px-3 sm:px-4 py-2.5 text-white rounded-xl flex items-center justify-center transition-all duration-200 font-medium text-sm shadow-md disabled:opacity-50 disabled:cursor-not-allowed ${
            matchedProduct 
              ? 'bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 shadow-green-500/25 hover:shadow-lg hover:shadow-green-500/30' 
              : newRequest.type === 'SC'
                ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 shadow-amber-500/25 hover:shadow-lg hover:shadow-amber-500/30'
                : 'bg-gray-300 dark:bg-gray-600'
          }`}
        >
          <Plus className="w-4 h-4 sm:mr-1.5" />
          <span className="hidden sm:inline">{matchedProduct ? 'Adicionar' : (newRequest.type === 'SC' ? 'Novo' : 'Buscar')}</span>
        </button>
      </div>
    </div>
    
    {/* Indicador de produto não cadastrado - apenas para SC */}
    {productSearch && !matchedProduct && newRequest.type === 'SC' && (
      <div className="mt-3 flex items-center p-2.5 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 rounded-lg">
        <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400 mr-2 flex-shrink-0" />
        <p className="text-xs text-amber-700 dark:text-amber-300">
          <span className="font-medium">Produto não encontrado.</span> Ao adicionar, será criado como "produto não cadastrado".
        </p>
      </div>
    )}
    
    {/* Indicador de produto obrigatório em estoque - apenas para SM */}
    {productSearch && !matchedProduct && newRequest.type === 'SM' && (
      <div className="mt-3 flex items-center p-2.5 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 rounded-lg">
        <Package className="w-4 h-4 text-blue-500 dark:text-blue-400 mr-2 flex-shrink-0" />
        <p className="text-xs text-blue-700 dark:text-blue-300">
          <span className="font-medium">Produto não encontrado no estoque.</span> Solicitações de Material só permitem itens cadastrados.
        </p>
      </div>
    )}
            {/* Lista de produtos filtrados */}
            {productSearch && filteredProducts.length > 0 && (
              <div className="mt-3 max-h-48 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl shadow-lg">
                <div className="p-2 bg-gray-50 dark:bg-gray-700/50 border-b border-gray-100 dark:border-gray-600 sticky top-0">
                  <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">{filteredProducts.length} produto(s) encontrado(s)</p>
                </div>
                {filteredProducts.map((product) => (
                  <div
                    key={product.id}
                    onClick={() => {
                      setSelectedProduct(product.id);
                      setProductSearch(product.name);
                    }}
                    className={`p-3 cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/30 border-b border-gray-50 dark:border-gray-700 last:border-b-0 transition-colors duration-150 ${
                      selectedProduct === product.id ? 'bg-blue-50 dark:bg-blue-900/30 border-l-2 border-l-blue-500' : ''
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <div className="flex items-center">
                        <div className="w-8 h-8 bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-600 rounded-lg flex items-center justify-center mr-3">
                          <Package className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                        </div>
                        <div>
                          <p className="font-medium text-gray-800 dark:text-gray-100 text-sm">{product.name}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{product.code} • {product.category}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        {(() => {
                          const stockQty = getCentralStockQuantity(product.id);
                          return (
                            <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                              stockQty > 10 ? 'bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-300' :
                              stockQty > 0 ? 'bg-yellow-100 dark:bg-yellow-900/50 text-yellow-700 dark:text-yellow-300' : 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300'
                            }`}>
                              {stockQty} {product.unit}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

          {/* Produtos Adicionados */}
          {newRequest.items.length > 0 && (
            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center">
                  <div className="w-8 h-8 bg-gradient-to-br from-green-500 to-emerald-500 rounded-lg flex items-center justify-center mr-3 shadow-md shadow-green-500/25">
                    <Check className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h4 className="text-base font-semibold text-gray-800 dark:text-gray-100">Produtos Selecionados</h4>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{newRequest.items.length} item(ns) adicionado(s)</p>
                  </div>
                </div>
                <span className="px-3 py-1 bg-blue-100 text-blue-700 text-xs font-semibold rounded-full">
                  {newRequest.items.reduce((acc, item) => acc + item.quantity, 0)} un. total
                </span>
              </div>
              <div className="space-y-2">
                {newRequest.items.map((item, index) => (
                  <div 
                    key={item.id} 
                    className="flex items-center justify-between p-3 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/30 dark:to-indigo-900/30 rounded-xl border border-blue-100 dark:border-blue-800 hover:border-blue-200 dark:hover:border-blue-700 transition-all duration-200 group"
                  >
                    <div className="flex items-center">
                      <div className="w-8 h-8 bg-white dark:bg-gray-700 rounded-lg flex items-center justify-center mr-3 shadow-sm border border-blue-100 dark:border-blue-800">
                        <span className="text-xs font-bold text-blue-600 dark:text-blue-400">{index + 1}</span>
                      </div>
                      <div>
                        <p className="font-medium text-gray-800 dark:text-gray-100 text-sm">{item.productName}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className={`text-xs px-1.5 py-0.5 rounded ${
                            item.category === 'não cadastrado' 
                              ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300' 
                              : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                          }`}>
                            {item.category === 'não cadastrado' ? '⚠ Não cadastrado' : item.category}
                          </span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">•</span>
                          <span className="text-xs font-medium text-blue-600 dark:text-blue-400">{item.quantity} un.</span>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => removeProductFromRequest(item.id)}
                      className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all duration-200 opacity-60 group-hover:opacity-100"
                      title="Remover produto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmitRequest} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Prioridade *</label>
              <button
                ref={priorityBtnRef}
                type="button"
                onClick={() => {
                  const rect = priorityBtnRef.current?.getBoundingClientRect() ?? null;
                  setPriorityDropdownRect(rect);
                  setPriorityDropdownOpen(o => !o);
                  setCategoryModalDropdownOpen(false);
                }}
                className={`w-full flex items-center justify-between px-4 py-2.5 border rounded-xl transition-all duration-200 text-sm cursor-pointer bg-gray-50/50 dark:bg-gray-700 ${
                  priorityDropdownOpen
                    ? 'border-blue-500 ring-2 ring-blue-500/20'
                    : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                }`}
              >
                <span className="flex items-center gap-2">
                  {newRequest.priority === 'standard' && <span className="w-2 h-2 rounded-full bg-gray-400" />}
                  {newRequest.priority === 'priority' && <span className="w-2 h-2 rounded-full bg-orange-400" />}
                  {newRequest.priority === 'urgent' && <span className="w-2 h-2 rounded-full bg-red-500" />}
                  <span className="text-gray-700 dark:text-gray-100">
                    {newRequest.priority === 'standard' ? 'Padrão' : newRequest.priority === 'priority' ? 'Prioritário' : 'Urgente'}
                  </span>
                </span>
                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${priorityDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Departamento *</label>
              <div className="w-full flex items-center gap-2 px-4 py-2.5 border border-gray-200 dark:border-gray-600 bg-gray-100/60 dark:bg-gray-600/60 rounded-xl cursor-not-allowed">
                <Building2 className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                <span className="text-sm text-gray-500 dark:text-gray-300 truncate">{userProfile?.department || '—'}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider mb-2">Solicitante *</label>
              <input
                type="text"
                value={userProfile?.name || ''}
                readOnly
                disabled
                className="w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 bg-gray-100/80 dark:bg-gray-600 rounded-xl text-gray-600 dark:text-gray-300 cursor-not-allowed"
              />
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center mb-3">
                <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-purple-500 rounded-lg flex items-center justify-center mr-3 shadow-md shadow-violet-500/25">
                  <FileText className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h4 className="text-base font-semibold text-gray-800 dark:text-gray-100">Justificativa</h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Descreva o motivo da solicitação</p>
                </div>
              </div>
              <div className="border border-gray-200 dark:border-gray-600 rounded-xl overflow-hidden shadow-sm hover:border-gray-300 dark:hover:border-gray-500 transition-colors duration-200 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 dark:focus-within:ring-blue-900">
                <div className="flex items-center gap-1 px-3 py-2 bg-gradient-to-r from-gray-50 to-slate-50 dark:from-gray-700/50 dark:to-slate-700/50 border-b border-gray-200 dark:border-gray-600">
                  <span className="text-xs text-gray-500 dark:text-gray-400 mr-2 font-medium">Formatação:</span>
                  <button
                    type="button"
                    onClick={() => applyFormatting('**', '**')}
                    className="p-1.5 hover:bg-white dark:hover:bg-gray-600 hover:shadow-sm rounded-lg transition-all duration-200 group"
                    title="Negrito (Ctrl+B)"
                  >
                    <Bold className="w-4 h-4 text-gray-500 group-hover:text-gray-700 dark:group-hover:text-gray-200" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormatting('*', '*')}
                    className="p-1.5 hover:bg-white dark:hover:bg-gray-600 hover:shadow-sm rounded-lg transition-all duration-200 group"
                    title="Itálico (Ctrl+I)"
                  >
                    <Italic className="w-4 h-4 text-gray-500 group-hover:text-gray-700 dark:group-hover:text-gray-200" />
                  </button>
                  <div className="w-px h-4 bg-gray-300 dark:bg-gray-600 mx-1"></div>
                  <button
                    type="button"
                    onClick={insertBulletPoint}
                    className="p-1.5 hover:bg-white dark:hover:bg-gray-600 hover:shadow-sm rounded-lg transition-all duration-200 group"
                    title="Lista com marcadores"
                  >
                    <List className="w-4 h-4 text-gray-500 group-hover:text-gray-700 dark:group-hover:text-gray-200" />
                  </button>
                </div>
                <textarea
                  ref={textareaRef}
                  value={newRequest.reason}
                  onChange={(e) => setNewRequest(prev => ({ ...prev, reason: e.target.value }))}
                  required
                  rows={4}
                  className="w-full px-4 py-3 border-0 focus:ring-0 focus:outline-none resize-none text-sm text-gray-700 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 bg-white dark:bg-gray-800"
                  placeholder="Ex: Necessário para o projeto X, conforme demanda do setor Y...&#10;&#10;• Item 1: descrição&#10;• Item 2: descrição"
                />
                <div className="px-3 py-2 bg-gray-50 dark:bg-gray-700/50 border-t border-gray-100 dark:border-gray-600 flex justify-between items-center">
                  <span className="text-xs text-gray-400 dark:text-gray-500">
                    {newRequest.reason.length} caracteres
                  </span>
                  {newRequest.reason && (
                    <span className="text-xs text-green-600 dark:text-green-400 font-medium flex items-center">
                      <Check className="w-3 h-3 mr-1" />
                      Preenchido
                    </span>
                  )}
                </div>
              </div>
              {newRequest.reason && (
                <div className="mt-3 p-4 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/30 dark:to-indigo-900/30 border border-blue-200 dark:border-blue-800 rounded-xl">
                  <div className="flex items-center mb-2">
                    <span className="text-xs text-blue-600 dark:text-blue-400 font-semibold uppercase tracking-wider">Pré-visualização</span>
                  </div>
                  <div className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">{renderFormattedText(newRequest.reason)}</div>
                </div>
              )}
            </div>

            {/* Anexos (múltiplos) */}
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Anexos (Opcional)
              </label>
              <div className="space-y-3">
                {/* Input oculto - múltiplos arquivos */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={handleFileChange}
                  multiple
                  className="hidden"
                />

                {/* Lista de arquivos já selecionados */}
                {attachments.map((file, idx) => (
                  <div key={idx} className="flex items-center gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-700 rounded-xl">
                    {attachmentPreviews[idx] ? (
                      <img
                        src={attachmentPreviews[idx]!}
                        alt="Preview"
                        className="w-12 h-12 object-cover rounded-lg border border-green-300 dark:border-green-600 flex-shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 bg-green-100 dark:bg-green-900/50 rounded-lg flex items-center justify-center flex-shrink-0">
                        <FileText className="w-6 h-6 text-green-600 dark:text-green-400" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-green-800 dark:text-green-200 truncate">{file.name}</p>
                      <p className="text-xs text-green-600 dark:text-green-400">{(file.size / 1024).toFixed(1)} KB</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(idx)}
                      className="p-2 text-red-500 hover:text-red-700 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg transition-all flex-shrink-0"
                      title="Remover anexo"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                ))}

                {/* Botão de adicionar mais arquivos */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-3 px-4 py-4 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-900/20 transition-all duration-200 group"
                >
                  <div className="w-10 h-10 bg-gray-100 dark:bg-gray-700 group-hover:bg-blue-100 dark:group-hover:bg-blue-900/50 rounded-lg flex items-center justify-center transition-colors">
                    <FileUp className="w-5 h-5 text-gray-400 group-hover:text-blue-500 dark:group-hover:text-blue-400" />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-300 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                      {attachments.length === 0 ? 'Clique para anexar arquivo(s)' : 'Adicionar mais arquivos'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">PDF, PNG ou JPEG (máx. 10MB cada)</p>
                  </div>
                </button>
              </div>
            </div>

            <div className="md:col-span-2 flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-gray-100 dark:border-gray-700">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                <span className="text-red-500">*</span> Campos obrigatórios
              </p>
              <div className="flex space-x-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onFechar()}
                  className="flex-1 sm:flex-none px-5 py-2.5 text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-all duration-200 font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={newRequest.items.length === 0 || !newRequest.reason.trim() || isSubmitting}
                  className="flex-1 sm:flex-none px-6 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 transition-all duration-200 font-medium shadow-md shadow-blue-500/25 hover:shadow-lg hover:shadow-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-md flex items-center justify-center"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Enviando...
                    </>
                  ) : (
                    <>
                      <FileText className="w-4 h-4 mr-2" />
                      Enviar Solicitação
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
          </div>
        </div>

      {/* Priority Dropdown Portal */}
      {priorityDropdownOpen && priorityDropdownRect && ReactDOM.createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setPriorityDropdownOpen(false)} />
          <div
            className="fixed z-[9999] bg-white/95 dark:bg-gray-700/95 backdrop-blur-xl rounded-xl border border-gray-200/80 dark:border-gray-600/80 shadow-2xl overflow-hidden"
            style={{
              top: priorityDropdownRect.bottom + 6,
              left: priorityDropdownRect.left,
              width: priorityDropdownRect.width,
            }}
          >
            {[
              { value: 'standard', label: 'Padrão', dot: 'bg-gray-400', desc: 'Sem urgência' },
              { value: 'priority', label: 'Prioritário', dot: 'bg-orange-400', desc: 'Atenção especial' },
              { value: 'urgent', label: 'Urgente', dot: 'bg-red-500', desc: 'Necessidade imediata' },
            ].map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => { setNewRequest(prev => ({ ...prev, priority: opt.value as any })); setPriorityDropdownOpen(false); }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors text-left ${
                  newRequest.priority === opt.value
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600/50'
                }`}
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${opt.dot}`} />
                <span className="flex-1">{opt.label}</span>
                <span className="text-xs text-gray-400 dark:text-gray-500">{opt.desc}</span>
                {newRequest.priority === opt.value && <Check className="w-3.5 h-3.5 ml-1" />}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}

      {/* Category Modal Dropdown Portal */}
      {categoryModalDropdownOpen && categoryModalDropdownRect && ReactDOM.createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setCategoryModalDropdownOpen(false)} />
          <div
            className="fixed z-[9999] bg-white/95 dark:bg-gray-700/95 backdrop-blur-xl rounded-xl border border-gray-200/80 dark:border-gray-600/80 shadow-2xl overflow-hidden max-h-56 overflow-y-auto"
            style={{
              top: categoryModalDropdownRect.bottom + 6,
              left: categoryModalDropdownRect.left,
              width: categoryModalDropdownRect.width,
            }}
          >
            <button
              type="button"
              onClick={() => { setCategoryFilter('all'); setCategoryModalDropdownOpen(false); }}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                categoryFilter === 'all'
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600/50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-gray-400 flex-shrink-0" />
              Todas
              {categoryFilter === 'all' && <Check className="w-3.5 h-3.5 ml-auto" />}
            </button>
            {categories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => { setCategoryFilter(cat as any); setCategoryModalDropdownOpen(false); }}
                className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                  categoryFilter === cat
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600/50'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-blue-400 flex-shrink-0" />
                {cat === 'general' ? 'Uso Geral' : cat === 'technical' ? 'Insumos Técnicos' : cat.replace(/-/g, ' ').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
                {categoryFilter === cat && <Check className="w-3.5 h-3.5 ml-auto" />}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
};

export default NovaSolicitacaoForm;
