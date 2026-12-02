import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { lerPlanilhaImportada } from '../../utils/leituraPlanilha';
import { Upload, X, FileSpreadsheet, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { Exam, ResultadoImportacaoExames } from '../../hooks/useCostControl';
import AreaSoltarArquivo from './AreaSoltarArquivo';
import { planejarImportacaoExames, type PlanoImportacaoExames } from './domain/importacaoExames';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

interface ExamImportModalProps {
  open: boolean;
  /** Exames do sistema: a linha com mesmo CODIGO + TUSS atualiza o existente. */
  exams: Exam[];
  onClose: () => void;
  onImport: (plano: PlanoImportacaoExames) => Promise<ResultadoImportacaoExames>;
}

// Mesmas colunas do export (handleExport em ExamsScreen), menos CUSTO TOTAL —
// que é derivado e não faz sentido cobrar do usuário na importação.
const REQUIRED_COLUMNS = ['CODIGO', 'TUSS', 'NOME DO EXAME', 'LOCAL', 'CUSTO DIRETO', 'CUSTO INDIRETO'];

const normalizeHeader = (h: string): string =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

const ExamImportModal: React.FC<ExamImportModalProps> = ({ open, exams, onClose, onImport }) => {
  const [fileName, setFileName] = useState('');
  const [plano, setPlano] = useState<PlanoImportacaoExames | null>(null);
  const [columnError, setColumnError] = useState('');
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<ResultadoImportacaoExames | null>(null);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const reset = () => {
    setFileName('');
    setPlano(null);
    setColumnError('');
    setDone(null);
    setError('');
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFile = (file: File) => {
    reset();
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = evt => {
      try {
        // .xlsx/.xls direto; .csv com o texto decodificado (UTF-8 ou
        // Windows-1252) para não corromper os acentos — ver utils/leituraPlanilha.ts.
        const workbook = lerPlanilhaImportada(evt.target?.result as ArrayBuffer);
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

        if (json.length === 0) {
          setColumnError('A planilha está vazia.');
          return;
        }

        const headerMap = new Map<string, string>();
        Object.keys(json[0]).forEach(k => headerMap.set(normalizeHeader(k), k));

        const missing = REQUIRED_COLUMNS.filter(c => !headerMap.has(c));
        if (missing.length > 0) {
          setColumnError(
            `Colunas obrigatórias ausentes: ${missing.join(', ')}. Baixe o modelo para conferir o formato esperado.`
          );
          return;
        }

        const get = (raw: Record<string, unknown>, col: string) => raw[headerMap.get(col)!];
        setPlano(
          planejarImportacaoExames(
            json.map(raw => ({
              codigo: get(raw, 'CODIGO'),
              tuss: get(raw, 'TUSS'),
              nome: get(raw, 'NOME DO EXAME'),
              local: get(raw, 'LOCAL'),
              custoDireto: get(raw, 'CUSTO DIRETO'),
              custoIndireto: get(raw, 'CUSTO INDIRETO'),
            })),
            exams
          )
        );
      } catch {
        setColumnError('Não foi possível ler o arquivo. Confira se é um .xlsx ou .csv válido.');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  };

  const downloadTemplate = () => {
    const worksheet = XLSX.utils.json_to_sheet([
      {
        CODIGO: 'HMG-001',
        TUSS: '40304361',
        'NOME DO EXAME': 'Hemograma Completo',
        LOCAL: 'Hematologia',
        'CUSTO DIRETO': 5.4,
        'CUSTO INDIRETO': 3.2,
      },
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Exames');
    XLSX.writeFile(workbook, 'modelo_importacao_exames.xlsx');
  };

  const aGravar = plano ? plano.novos.length + plano.atualizados.length : 0;

  const handleImport = async () => {
    if (!plano || aGravar === 0) return;
    setImporting(true);
    setError('');
    try {
      setDone(await onImport(plano));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar exames.');
    } finally {
      setImporting(false);
    }
  };

  const plural = (n: number, singular: string, pluralForm: string) => `${n} ${n === 1 ? singular : pluralForm}`;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/25">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Importar exames</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">Aceita arquivos .xlsx e .csv</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 dark:hover:text-gray-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {done !== null ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-800 dark:text-emerald-300">
                Importação concluída: {plural(done.criados, 'exame criado', 'exames criados')} e{' '}
                {plural(done.atualizados, 'exame atualizado', 'exames atualizados')}.
              </div>
            </div>
          ) : (
            <>
              <AreaSoltarArquivo onArquivo={handleFile} onArquivoInvalido={msg => { reset(); setColumnError(msg); }}>
                <FileSpreadsheet className="w-8 h-8 text-gray-400 mx-auto mb-2" />
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-1">
                  Arraste uma planilha para cá ou selecione um arquivo com as colunas: CODIGO, TUSS, NOME DO EXAME,
                  LOCAL, CUSTO DIRETO, CUSTO INDIRETO.
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                  Exame com mesmo CODIGO e TUSS de um já cadastrado é atualizado; célula vazia mantém o valor atual.
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={onFileInputChange}
                />
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-white bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 transition-all"
                >
                  <Upload className="w-4 h-4" /> Escolher arquivo
                </button>
                {fileName && <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">{fileName}</p>}
              </AreaSoltarArquivo>

              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Download className="w-3.5 h-3.5" /> Baixar modelo de planilha
              </button>

              {columnError && (
                <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="text-sm text-red-800 dark:text-red-300">{columnError}</div>
                </div>
              )}

              {plano && !columnError && (
                <div className="space-y-2">
                  <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/30 p-4 text-sm text-gray-700 dark:text-gray-200">
                    <strong className="text-gray-900 dark:text-gray-100">{plano.novos.length}</strong>{' '}
                    {plano.novos.length === 1 ? 'novo' : 'novos'}
                    {' · '}
                    <strong className="text-gray-900 dark:text-gray-100">{plano.atualizados.length}</strong>{' '}
                    {plano.atualizados.length === 1 ? 'atualizado' : 'atualizados'}
                    {' · '}
                    <strong className="text-gray-900 dark:text-gray-100">{plano.semMudanca.length}</strong> sem mudança
                    {' · '}
                    <span className={plano.ignorados.length > 0 ? 'text-amber-600 dark:text-amber-400' : ''}>
                      <strong>{plano.ignorados.length}</strong> {plano.ignorados.length === 1 ? 'ignorado' : 'ignorados'}
                    </span>
                  </div>
                  {plano.ignorados.length > 0 && (
                    <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1 max-h-24 overflow-y-auto">
                      {plano.ignorados.slice(0, 10).map(r => (
                        <li key={r.row}>Linha {r.row}: {r.motivo}</li>
                      ))}
                      {plano.ignorados.length > 10 && <li>e mais {plano.ignorados.length - 10}…</li>}
                    </ul>
                  )}
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="text-sm text-red-800 dark:text-red-300">{error}</div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700 flex items-center justify-end gap-3 rounded-b-2xl">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/60 active:scale-[.98] transition-all"
          >
            {done !== null ? 'Fechar' : 'Cancelar'}
          </button>
          {done === null && (
            <button
              type="button"
              disabled={aGravar === 0 || importing}
              onClick={handleImport}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 shadow-md shadow-blue-500/25 active:scale-[.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              {importing ? 'Importando…' : `Importar ${plural(aGravar, 'exame', 'exames')}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ExamImportModal;
