import React, { useEffect, useState, useRef } from 'react';
import ReactDOM from 'react-dom';
import { X, Send, Check, CheckCheck, MessageSquare } from 'lucide-react';
import { useNotification } from '../hooks/useNotification';
import { lidaPorOutros, useMensagensDaSolicitacao, type MensagemDaSolicitacao } from '../modules/solicitacoes';

interface RequestChatProps {
  requestId: string;
  currentUser: { id: string; name: string };
  onClose: () => void;
}

const RequestChat: React.FC<RequestChatProps> = ({ requestId, currentUser, onClose }) => {
  const { showError } = useNotification();
  const { mensagens, enviar } = useMensagensDaSolicitacao(requestId, currentUser);
  const messages = mensagens.data ?? [];
  const isSending = enviar.isPending;
  const [newMessage, setNewMessage] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const erroAoCarregar = mensagens.isError;
  useEffect(() => {
    if (erroAoCarregar) showError('Erro ao carregar mensagens.');
  }, [erroAoCarregar, showError]);

  // Scroll automático para última mensagem
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensagens.data]);

  // Foco no input ao abrir
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSendMessage = () => {
    if (!newMessage.trim() || isSending) return;

    const messageContent = newMessage.trim();
    setNewMessage('');
    enviar.mutate(messageContent, {
      onError: (error) => {
        console.error('Erro ao enviar mensagem:', error);
        showError('Não foi possível enviar a mensagem.');
        setNewMessage(messageContent);
      },
    });
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Hoje';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Ontem';
    }
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  // Agrupar mensagens por data
  const groupedMessages = messages.reduce((groups, message) => {
    const date = formatDate(message.created_at);
    if (!groups[date]) {
      groups[date] = [];
    }
    groups[date].push(message);
    return groups;
  }, {} as Record<string, MensagemDaSolicitacao[]>);

  const modalContent = (
    <div 
      className="fixed inset-0 z-[9999] overflow-hidden animate-fade-in"
      style={{ 
        position: 'fixed', 
        top: 0, 
        left: 0, 
        right: 0, 
        bottom: 0,
        width: '100vw',
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        onClick={onClose}
      />
      
      {/* Modal Container */}
      <div 
        className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl flex flex-col animate-scale-in overflow-hidden"
        style={{ 
          position: 'relative',
          width: '100%',
          maxWidth: '32rem',
          maxHeight: 'calc(100vh - 32px)',
          height: 'auto',
          minHeight: '300px'
        }}
      >
        {/* Cabeçalho */}
        <div className="flex justify-between items-center px-4 sm:px-5 py-3 sm:py-4 border-b border-gray-100 dark:border-gray-700 bg-gradient-to-r from-blue-500 to-indigo-500 flex-shrink-0">
          <div className="flex items-center min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center mr-2 sm:mr-3 flex-shrink-0">
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold text-white truncate">Chat da Solicitação</h3>
              <p className="text-xs text-blue-100">#{requestId.slice(0, 8)}...</p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="p-1.5 sm:p-2 text-white/80 hover:text-white hover:bg-white/20 rounded-lg sm:rounded-xl transition-all duration-200 flex-shrink-0 ml-2"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Lista de mensagens */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 sm:space-y-4 bg-gradient-to-b from-gray-50 to-white dark:from-gray-900 dark:to-gray-800" style={{ minHeight: '200px', maxHeight: 'calc(100vh - 200px)' }}>
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center px-4">
              <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-blue-500/10 to-indigo-500/10 dark:from-blue-500/20 dark:to-indigo-500/20 rounded-2xl flex items-center justify-center mb-3 sm:mb-4">
                <MessageSquare className="w-7 h-7 sm:w-8 sm:h-8 text-blue-500" />
              </div>
              <h4 className="text-gray-700 dark:text-gray-200 font-medium mb-1 text-sm sm:text-base">Nenhuma mensagem ainda</h4>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">Inicie a conversa enviando uma mensagem</p>
            </div>
          ) : (
            Object.entries(groupedMessages).map(([date, dateMessages]) => (
              <div key={date}>
                {/* Separador de data */}
                <div className="flex items-center justify-center my-3 sm:my-4">
                  <div className="bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs font-medium px-2.5 sm:px-3 py-1 rounded-full">
                    {date}
                  </div>
                </div>
                
                {/* Mensagens do dia */}
                <div className="space-y-2 sm:space-y-3">
                  {dateMessages.map((msg, index) => {
                    const isOwn = msg.author_id === currentUser.id;
                    const showAuthor = !isOwn && (index === 0 || dateMessages[index - 1]?.author_id !== msg.author_id);
                    
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} animate-fade-in-up`}
                        style={{ animationDelay: `${index * 0.03}s` }}
                      >
                        {showAuthor && (
                          <span className="text-xs text-gray-500 dark:text-gray-400 mb-1 ml-2 font-medium">
                            {msg.author_name}
                          </span>
                        )}
                        <div
                          className={`relative max-w-[85%] sm:max-w-[80%] px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl text-xs sm:text-sm shadow-sm ${
                            isOwn
                              ? 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-br-md'
                              : 'bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-100 dark:border-gray-600 rounded-bl-md'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          <div className={`flex items-center justify-end mt-1 space-x-1 ${isOwn ? 'text-blue-100' : 'text-gray-400'}`}>
                            <span className="text-[10px]">{formatTime(msg.created_at)}</span>
                            {isOwn && (
                              lidaPorOutros(msg) ? (
                                <CheckCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-200" />
                              ) : (
                                <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-200/60" />
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Campo de digitação */}
        <div className="border-t border-gray-100 dark:border-gray-700 p-3 sm:p-4 bg-white dark:bg-gray-800 flex-shrink-0">
          <div className="flex items-center gap-2 sm:gap-3">
            <input
              ref={inputRef}
              type="text"
              placeholder="Digite sua mensagem..."
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
              className="flex-1 px-3 sm:px-4 py-2.5 sm:py-3 text-sm border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:outline-none transition-all duration-200 hover:border-gray-300 dark:hover:border-gray-500 bg-gray-50/50 dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400"
            />
            <button
              onClick={handleSendMessage}
              disabled={!newMessage.trim() || isSending}
              className="p-3 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 shadow-md shadow-blue-500/25 hover:shadow-lg hover:shadow-blue-500/30 active:scale-95 flex-shrink-0"
            >
              {isSending ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Send className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalContent, document.body);
};

export default RequestChat;

// Componente de botão de chat com indicador de mensagens não lidas
export const ChatButton: React.FC<{
  /** Não lidas desta Solicitação, de `useNaoLidasPorSolicitacao` na lista. */
  unreadCount: number;
  onClick: () => void;
  className?: string;
}> = ({ unreadCount, onClick, className = '' }) => {

  return (
    <button
      onClick={onClick}
      className={`relative px-4 py-2 bg-gradient-to-r from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-600 text-gray-700 dark:text-gray-200 rounded-xl hover:from-blue-50 hover:to-indigo-50 dark:hover:from-blue-900/30 dark:hover:to-indigo-900/30 hover:text-blue-700 dark:hover:text-blue-300 transition-all duration-200 flex items-center font-medium group ${className}`}
    >
      <div className="relative mr-2">
        <MessageSquare className={`w-4 h-4 transition-all duration-200 ${unreadCount > 0 ? 'text-blue-600 animate-pulse' : 'group-hover:text-blue-600'}`} />
        {unreadCount > 0 && (
          <span className="absolute -top-2 -right-2 min-w-[16px] h-[16px] bg-gradient-to-r from-red-500 to-rose-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center px-0.5 shadow-sm animate-bounce">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </div>
      <span>Chat</span>
      {unreadCount > 0 && (
        <span className="ml-2 px-1.5 py-0.5 bg-gradient-to-r from-red-500 to-rose-500 text-white text-[10px] font-bold rounded-full animate-pulse">
          {unreadCount} {unreadCount === 1 ? 'nova' : 'novas'}
        </span>
      )}
    </button>
  );
};