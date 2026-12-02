import React, { useRef, useState } from 'react';

// Área tracejada dos modais de importação do Controle de Custos: aceita o
// arquivo arrastado e solto, além do botão "Escolher arquivo" que vem como
// children. Só repassa a extensão aceita; o resto vira onArquivoInvalido.

const EXTENSOES_PLANILHA = ['.xlsx', '.xls', '.csv'];

interface AreaSoltarArquivoProps {
  disabled?: boolean;
  onArquivo: (file: File) => void;
  onArquivoInvalido: (mensagem: string) => void;
  children: React.ReactNode;
}

const AreaSoltarArquivo: React.FC<AreaSoltarArquivoProps> = ({
  disabled = false,
  onArquivo,
  onArquivoInvalido,
  children,
}) => {
  const [arrastando, setArrastando] = useState(false);
  // dragenter/dragleave disparam de novo a cada filho da área; o contador
  // evita que o destaque pisque ao passar o mouse por cima do botão/ícone.
  const profundidade = useRef(0);

  const temArquivo = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

  const onDragEnter = (e: React.DragEvent) => {
    if (disabled || !temArquivo(e)) return;
    e.preventDefault();
    profundidade.current += 1;
    setArrastando(true);
  };

  // Sem preventDefault no dragover/drop o navegador abre o arquivo na aba —
  // por isso a área desabilitada também cancela, só que recusando a cópia.
  const onDragOver = (e: React.DragEvent) => {
    if (!temArquivo(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
  };

  const onDragLeave = (e: React.DragEvent) => {
    if (disabled || !temArquivo(e)) return;
    profundidade.current = Math.max(0, profundidade.current - 1);
    if (profundidade.current === 0) setArrastando(false);
  };

  const onDrop = (e: React.DragEvent) => {
    if (!temArquivo(e)) return;
    e.preventDefault();
    if (disabled) return;
    profundidade.current = 0;
    setArrastando(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const nome = file.name.toLowerCase();
    if (!EXTENSOES_PLANILHA.some(ext => nome.endsWith(ext))) {
      onArquivoInvalido('Formato não suportado. Solte um arquivo .xlsx, .xls ou .csv.');
      return;
    }
    onArquivo(file);
  };

  const borda = disabled
    ? 'border-gray-200 dark:border-gray-700 opacity-50'
    : arrastando
      ? 'border-blue-500 bg-blue-50/60 dark:border-blue-400 dark:bg-blue-900/20'
      : 'border-gray-300 dark:border-gray-600';

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${borda}`}
    >
      {children}
    </div>
  );
};

export default AreaSoltarArquivo;
