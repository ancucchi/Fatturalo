import React, { useEffect, useMemo } from 'react';
import { Download, X } from 'lucide-react';
import type { OutputFormat, ProcessedFileItem } from '../types/fattura';
import { generateInvoiceHtml, generateReportHtml } from '../utils/htmlGenerator';
import type { PreviewMode } from './InvoiceQueueTable';

interface PreviewModalProps {
  item: ProcessedFileItem | null;
  mode: PreviewMode;
  format: OutputFormat;
  onModeChange: (mode: PreviewMode) => void;
  onClose: () => void;
  onDownloadInvoice: (item: ProcessedFileItem, targetFormat: OutputFormat) => void;
  onDownloadReport: (item: ProcessedFileItem, targetFormat: OutputFormat) => void;
}

/**
 * Modale accessibile di anteprima sicura (sandboxed iframe srcDoc)
 * per visualizzare sia la fattura convertita sia il report tecnico XML.
 */
export const PreviewModal: React.FC<PreviewModalProps> = ({
  item,
  mode,
  format,
  onModeChange,
  onClose,
  onDownloadInvoice,
  onDownloadReport,
}) => {
  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  const htmlSrcDoc = useMemo(() => {
    if (!item?.parsed) return '';
    return mode === 'invoice'
      ? generateInvoiceHtml(item.parsed, item.originalName)
      : generateReportHtml(item.parsed, item.originalName);
  }, [item, mode]);

  if (!item || !item.parsed) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="flex h-[90vh] w-full max-w-5xl flex-col border border-black bg-white">
        {/* Intestazione modale */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-300 px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="preview-modal-title" className="truncate text-base font-bold text-black">
              {mode === 'invoice' ? 'Anteprima Fattura' : 'Report Tecnico XML'} — {item.originalName}
            </h2>
            <p className="truncate font-mono text-xs text-neutral-600">{item.relativePath}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch Fattura / Report */}
            <div className="flex items-center border border-neutral-300" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'invoice'}
                onClick={() => onModeChange('invoice')}
                className={`px-3 py-1.5 text-xs font-bold whitespace-nowrap cursor-pointer ${
                  mode === 'invoice' ? 'bg-[#004d00] text-white' : 'bg-white text-black hover:bg-neutral-100'
                }`}
              >
                Fattura
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'report'}
                onClick={() => onModeChange('report')}
                className={`px-3 py-1.5 text-xs font-bold whitespace-nowrap cursor-pointer ${
                  mode === 'report' ? 'bg-[#004d00] text-white' : 'bg-white text-black hover:bg-neutral-100'
                }`}
              >
                Report Tecnico
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                mode === 'invoice'
                  ? onDownloadInvoice(item, format)
                  : onDownloadReport(item, format)
              }
              className="inline-flex min-h-[34px] items-center gap-1.5 border border-[#004d00] bg-[#004d00] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#003800] whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Scarica {mode === 'invoice' ? 'Fattura' : 'Report'} ({format.toUpperCase()})
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi anteprima"
              className="inline-flex min-h-[34px] items-center gap-1 border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-bold text-black hover:border-black cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Chiudi
            </button>
          </div>
        </div>

        {/* Contenuto in iframe con sandbox restrittivo per difesa in profondità anti-XSS */}
        <div className="flex-1 bg-neutral-100 p-3">
          <iframe
            title={`Anteprima ${mode === 'invoice' ? 'fattura' : 'report'} ${item.originalName}`}
            srcDoc={htmlSrcDoc}
            sandbox=""
            className="h-full w-full border border-neutral-300 bg-white"
          />
        </div>
      </div>
    </div>
  );
};
